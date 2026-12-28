import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AccountStatus, BookingStatus, Prisma, Wing } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { BookingEmailContext } from '../mail/mail.templates';
import {
  addDaysToDateKey,
  buildSocietyDateTime,
  getSocietyDateKey,
  getSocietyDayOfWeek,
  getSocietyDayRange,
  getSocietyMonthRange,
  getSocietyTimeHHMM,
  getSocietyTimezone,
  getSocietyWeekRange,
  hhmmToMinutes,
} from '../common/time.utils';
import { AdminBookingsQueryDto } from './dto/amenity.dto';

export const NO_SHOW_MIN_MINUTES = 10;
export const NO_SHOW_MAX_HOURS = 24;
const MAX_DAILY_ACTIVE_REQUESTS = 4;

export interface BookedSlotSummary {
  startTime: string;
  endTime: string;
  bookedCount: number;
  capacity: number;
  isFull: boolean;
  userBookingStatus: 'CONFIRMED' | 'PENDING' | null;
}

export type NoShowWindowState = 'TOO_EARLY' | 'ELIGIBLE' | 'EXPIRED';

@Injectable()
export class AmenitiesService {
  constructor(
    private prisma: PrismaService,
    private mailService: MailService,
  ) {}

  async findAll() {
    return this.prisma.amenity.findMany({
      include: { config: true, quotas: true, blockages: true },
      orderBy: { name: 'asc' },
    });
  }

  async findOne(id: string) {
    const amenity = await this.prisma.amenity.findUnique({
      where: { id },
      include: { config: true, quotas: true, blockages: true },
    });
    if (!amenity) throw new NotFoundException('Amenity not found');
    return amenity;
  }

  async findUserBookings(userId: string) {
    return this.prisma.booking.findMany({
      where: { userId },
      include: {
        amenity: { include: { config: true } },
        markedAsNoShowByUser: {
          select: { id: true, firstName: true, lastName: true, username: true },
        },
      },
      orderBy: { startTime: 'desc' },
    });
  }

  async getBookedSlots(
    amenityId: string,
    dateKey: string,
    userId?: string,
  ): Promise<BookedSlotSummary[]> {
    const amenity = await this.prisma.amenity.findUnique({
      where: { id: amenityId },
      select: { id: true, capacity: true },
    });
    if (!amenity) throw new NotFoundException('Amenity not found');

    const tz = getSocietyTimezone();
    const { start, end } = getSocietyDayRange(dateKey, tz);

    const bookings = await this.prisma.booking.findMany({
      where: {
        amenityId,
        startTime: { gte: start, lte: end },
        OR: [
          { status: BookingStatus.CONFIRMED },
          ...(userId ? [{ userId, status: BookingStatus.PENDING }] : []),
        ],
      },
      select: {
        startTime: true,
        endTime: true,
        status: true,
        userId: true,
      },
    });

    const slotMap = new Map<string, BookedSlotSummary>();
    for (const b of bookings) {
      const startIso = b.startTime.toISOString();
      const endIso = b.endTime.toISOString();
      const key = `${startIso}|${endIso}`;
      const existing = slotMap.get(key) ?? {
        startTime: startIso,
        endTime: endIso,
        bookedCount: 0,
        capacity: amenity.capacity,
        isFull: false,
        userBookingStatus: null,
      };

      if (b.status === BookingStatus.CONFIRMED) {
        existing.bookedCount += 1;
      }
      if (userId && b.userId === userId) {
        if (b.status === BookingStatus.CONFIRMED) {
          existing.userBookingStatus = 'CONFIRMED';
        } else if (
          b.status === BookingStatus.PENDING &&
          existing.userBookingStatus !== 'CONFIRMED'
        ) {
          existing.userBookingStatus = 'PENDING';
        }
      }
      existing.isFull = existing.bookedCount >= amenity.capacity;
      slotMap.set(key, existing);
    }

    return Array.from(slotMap.values()).sort(
      (a, b) =>
        new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
    );
  }

  private getQuotaDateRange(
    period: string,
    referenceDate: Date,
    tz: string,
  ): { start: Date; end: Date } {
    if (period === 'WEEK') return getSocietyWeekRange(referenceDate, tz);
    if (period === 'MONTH') return getSocietyMonthRange(referenceDate, tz);
    const { start, end } = getSocietyDayRange(referenceDate, tz);
    return { start, end };
  }

  private computePenaltyBlockedUntil(
    now: Date,
    slotStart: Date,
    config: { penaltyDays: number; weekendPenaltyDays: number },
    existingBlockedUntil: Date | null,
    tz: string,
  ): { blockedUntil: Date | null; penaltyDays: number } {
    const dow = getSocietyDayOfWeek(slotStart, tz);
    const isWeekend = dow === 0 || dow === 6;
    const penaltyDays = isWeekend
      ? config.weekendPenaltyDays
      : config.penaltyDays;

    if (penaltyDays <= 0) {
      return { blockedUntil: existingBlockedUntil, penaltyDays: 0 };
    }

    const candidate = new Date(
      now.getTime() + penaltyDays * 24 * 60 * 60 * 1000,
    );
    const blockedUntil =
      existingBlockedUntil && existingBlockedUntil > candidate
        ? existingBlockedUntil
        : candidate;

    return { blockedUntil, penaltyDays };
  }

  private async acquireSlotLock(
    tx: Prisma.TransactionClient,
    amenityId: string,
    dateKey: string,
  ): Promise<void> {
    if (typeof tx.$executeRaw === 'function') {
      const lockKey = `${amenityId}:${dateKey}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    }
  }

  async createBooking(
    userId: string,
    amenityId: string,
    requestedStart: Date,
    now = new Date(),
  ) {
    if (Number.isNaN(requestedStart.getTime())) {
      throw new BadRequestException('Invalid booking start time.');
    }

    if (requestedStart.getTime() < now.getTime() - 60_000) {
      throw new BadRequestException('Cannot book a slot in the past.');
    }

    const tz = getSocietyTimezone();
    const {
      start: dayStart,
      end: dayEnd,
      dateKey,
    } = getSocietyDayRange(requestedStart, tz);

    const txResult = await this.prisma.$transaction(async (tx) => {
      await this.acquireSlotLock(tx, amenityId, dateKey);

      const user = await tx.amenityUser.findUnique({ where: { id: userId } });
      if (!user) throw new NotFoundException('User not found');

      if (user.accountStatus && user.accountStatus !== AccountStatus.ACTIVE) {
        throw new ForbiddenException(
          'Only active approved accounts can create bookings.',
        );
      }

      if (user.blockedUntil && user.blockedUntil > now) {
        throw new ForbiddenException(
          `Booking privileges suspended until ${user.blockedUntil.toDateString()}.`,
        );
      }

      const amenity = await tx.amenity.findUnique({
        where: { id: amenityId },
        include: { config: true, blockages: true, quotas: true },
      });

      if (!amenity || !amenity.config) {
        throw new BadRequestException('Amenity or configuration missing.');
      }

      const { config, quotas, blockages } = amenity;
      const requestedEnd = new Date(
        requestedStart.getTime() + config.slotDuration * 60_000,
      );

      // Operational hours check in society timezone
      const reqStartMin = hhmmToMinutes(getSocietyTimeHHMM(requestedStart, tz));
      const rawEndMin = hhmmToMinutes(getSocietyTimeHHMM(requestedEnd, tz));
      const reqEndMin = rawEndMin === 0 && reqStartMin > 0 ? 1440 : rawEndMin;
      const opStartMin = hhmmToMinutes(config.operationalStart);
      const rawOpEndMin = hhmmToMinutes(config.operationalEnd);
      const opEndMin = rawOpEndMin === 0 && opStartMin > 0 ? 1440 : rawOpEndMin;

      if (reqStartMin < opStartMin || reqEndMin > opEndMin) {
        throw new BadRequestException(
          `Slot is outside operational hours (${config.operationalStart}–${config.operationalEnd}).`,
        );
      }

      // Advance booking window validation in society timezone
      const windowDateKey = addDaysToDateKey(dateKey, -config.openWindowDays);
      const windowOpen = buildSocietyDateTime(
        windowDateKey,
        config.openWindowTime,
        tz,
      );
      if (now < windowOpen) {
        throw new BadRequestException(
          `Booking window opens ${config.openWindowDays} day(s) prior at ${config.openWindowTime}.`,
        );
      }

      // Maintenance blockage check
      const reqDayOfWeek = getSocietyDayOfWeek(requestedStart, tz);
      const matchingBlockage = blockages.find((b) => {
        const isDaily = b.dayOfWeek === null && b.specificDate === null;
        const isDayMatch = b.dayOfWeek !== null && b.dayOfWeek === reqDayOfWeek;
        const isDateMatch =
          b.specificDate !== null &&
          getSocietyDateKey(b.specificDate, tz) === dateKey;

        if (!(isDaily || isDayMatch || isDateMatch)) {
          return false;
        }
        const blockStartMin = hhmmToMinutes(b.startTime);
        const rawBlockEndMin = hhmmToMinutes(b.endTime);
        const blockEndMin =
          rawBlockEndMin === 0 && blockStartMin > 0 ? 1440 : rawBlockEndMin;
        return reqStartMin < blockEndMin && reqEndMin > blockStartMin;
      });
      if (matchingBlockage) {
        throw new BadRequestException(
          matchingBlockage.reason
            ? `Slot blocked for maintenance: ${matchingBlockage.reason}.`
            : 'Slot blocked for maintenance.',
        );
      }

      // Self-collision check
      const existingSelfCollision = await tx.booking.findFirst({
        where: {
          userId,
          amenityId,
          status: { in: [BookingStatus.CONFIRMED, BookingStatus.PENDING] },
          AND: [
            { startTime: { lt: requestedEnd } },
            { endTime: { gt: requestedStart } },
          ],
        },
      });
      if (existingSelfCollision) {
        throw new BadRequestException(
          'You already have an active request for this slot.',
        );
      }

      // Max 1 CONFIRMED booking per amenity per day
      const hasConfirmedToday = await tx.booking.findFirst({
        where: {
          userId,
          amenityId,
          status: BookingStatus.CONFIRMED,
          startTime: { gte: dayStart, lte: dayEnd },
        },
      });
      if (hasConfirmedToday) {
        throw new BadRequestException(
          'You already have a confirmed booking for this day.',
        );
      }

      // Max 4 total active requests per amenity per day
      const dailyRequestCount = await tx.booking.count({
        where: {
          userId,
          amenityId,
          status: { in: [BookingStatus.CONFIRMED, BookingStatus.PENDING] },
          startTime: { gte: dayStart, lte: dayEnd },
        },
      });
      if (dailyRequestCount >= MAX_DAILY_ACTIVE_REQUESTS) {
        throw new BadRequestException(
          `Daily limit reached (Max ${MAX_DAILY_ACTIVE_REQUESTS} active requests).`,
        );
      }

      // Wing + Flat-scoped quota enforcement
      for (const quota of quotas) {
        const { start: rangeStart, end: rangeEnd } = this.getQuotaDateRange(
          quota.period,
          requestedStart,
          tz,
        );
        const count = await tx.booking.count({
          where: {
            wing: user.wing,
            flatNumber: user.flatNumber,
            amenityId,
            status: BookingStatus.CONFIRMED,
            startTime: { gte: rangeStart, lte: rangeEnd },
          },
        });
        if (count >= quota.limit) {
          throw new BadRequestException(
            `Flat quota exceeded (${quota.limit} per ${quota.period} for Wing ${user.wing}-${user.flatNumber}).`,
          );
        }
      }

      // Capacity-aware collision check
      const confirmedOverlapCount = await tx.booking.count({
        where: {
          amenityId,
          status: BookingStatus.CONFIRMED,
          AND: [
            { startTime: { lt: requestedEnd } },
            { endTime: { gt: requestedStart } },
          ],
        },
      });

      const status =
        confirmedOverlapCount >= amenity.capacity
          ? BookingStatus.PENDING
          : BookingStatus.CONFIRMED;

      const newBooking = await tx.booking.create({
        data: {
          userId,
          amenityId,
          startTime: requestedStart,
          endTime: requestedEnd,
          wing: user.wing,
          flatNumber: user.flatNumber,
          status,
          wasPromoted: false,
        },
      });

      // Cleanup other PENDING requests for this user+amenity+day if newly CONFIRMED
      if (newBooking.status === BookingStatus.CONFIRMED) {
        await tx.booking.deleteMany({
          where: {
            userId,
            amenityId,
            status: BookingStatus.PENDING,
            id: { not: newBooking.id },
            startTime: { gte: dayStart, lte: dayEnd },
          },
        });
      }

      const emailPayload: { to: string; ctx: BookingEmailContext } | null =
        user.email
          ? {
              to: user.email,
              ctx: {
                firstName: user.firstName || 'Resident',
                amenityName: amenity.name,
                location: amenity.location,
                startTime: requestedStart,
                endTime: requestedEnd,
                wing: user.wing,
                flatNumber: user.flatNumber,
                penaltyHours: config.penaltyHours,
                penaltyDays: config.penaltyDays,
                weekendPenaltyDays: config.weekendPenaltyDays,
              },
            }
          : null;

      return { newBooking, emailPayload };
    });

    if (txResult.emailPayload) {
      if (txResult.newBooking.status === BookingStatus.CONFIRMED) {
        await this.mailService.sendBookingConfirmed(
          txResult.emailPayload.to,
          txResult.emailPayload.ctx,
        );
      } else if (txResult.newBooking.status === BookingStatus.PENDING) {
        await this.mailService.sendBookingWaitlisted(
          txResult.emailPayload.to,
          txResult.emailPayload.ctx,
        );
      }
    }

    return txResult.newBooking;
  }

  private async isWaitlistCandidateEligible(
    tx: Prisma.TransactionClient,
    candidate: {
      userId: string;
      wing: Wing;
      flatNumber: number;
      amenityId: string;
      startTime: Date;
      user: {
        blockedUntil: Date | null;
        accountStatus?: AccountStatus;
      };
    },
    quotas: { limit: number; period: string }[],
    dayStart: Date,
    dayEnd: Date,
    now: Date,
    tz: string,
  ): Promise<boolean> {
    if (
      candidate.user.accountStatus &&
      candidate.user.accountStatus !== AccountStatus.ACTIVE
    ) {
      return false;
    }

    if (candidate.user.blockedUntil && candidate.user.blockedUntil > now) {
      return false;
    }

    const alreadyConfirmedToday = await tx.booking.findFirst({
      where: {
        userId: candidate.userId,
        amenityId: candidate.amenityId,
        status: BookingStatus.CONFIRMED,
        startTime: { gte: dayStart, lte: dayEnd },
      },
    });
    if (alreadyConfirmedToday) {
      return false;
    }

    for (const quota of quotas) {
      const { start: rangeStart, end: rangeEnd } = this.getQuotaDateRange(
        quota.period,
        candidate.startTime,
        tz,
      );
      const count = await tx.booking.count({
        where: {
          wing: candidate.wing,
          flatNumber: candidate.flatNumber,
          amenityId: candidate.amenityId,
          status: BookingStatus.CONFIRMED,
          startTime: { gte: rangeStart, lte: rangeEnd },
        },
      });
      if (count >= quota.limit) {
        return false;
      }
    }

    return true;
  }

  async cancelBooking(
    bookingId: string,
    requesterId: string,
    options: { asAdmin?: boolean; now?: Date } = {},
  ) {
    const now = options.now ?? new Date();
    const tz = getSocietyTimezone();

    const txResult = await this.prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          user: true,
          amenity: { include: { config: true, quotas: true } },
        },
      });

      if (!booking) throw new NotFoundException('Booking not found.');

      const {
        start: dayStart,
        end: dayEnd,
        dateKey,
      } = getSocietyDayRange(booking.startTime, tz);
      await this.acquireSlotLock(tx, booking.amenityId, dateKey);

      if (!options.asAdmin && booking.userId !== requesterId) {
        throw new ForbiddenException('You can only cancel your own bookings.');
      }

      if (
        booking.status === BookingStatus.CANCELLED ||
        booking.status === BookingStatus.NO_SHOW
      ) {
        throw new BadRequestException(
          `Booking is already ${booking.status.toLowerCase()}.`,
        );
      }

      if (booking.startTime <= now) {
        throw new BadRequestException(
          'Cannot cancel a booking that has already started.',
        );
      }

      const hoursDiff =
        (booking.startTime.getTime() - now.getTime()) / (1000 * 60 * 60);

      // Late-cancellation penalty (waived for admin cancels and waitlist-promoted bookings)
      if (
        !options.asAdmin &&
        !booking.wasPromoted &&
        booking.amenity.config &&
        hoursDiff < booking.amenity.config.penaltyHours &&
        booking.status === BookingStatus.CONFIRMED
      ) {
        const { blockedUntil } = this.computePenaltyBlockedUntil(
          now,
          booking.startTime,
          booking.amenity.config,
          booking.user.blockedUntil,
          tz,
        );
        if (blockedUntil) {
          await tx.amenityUser.update({
            where: { id: booking.userId },
            data: { blockedUntil },
          });
        }
      }

      const updated = await tx.booking.update({
        where: { id: bookingId },
        data: { status: BookingStatus.CANCELLED },
      });

      const cancelledEmail: { to: string; ctx: BookingEmailContext } | null =
        booking.user.email
          ? {
              to: booking.user.email,
              ctx: {
                firstName: booking.user.firstName || 'Resident',
                amenityName: booking.amenity.name,
                location: booking.amenity.location,
                startTime: booking.startTime,
                endTime: booking.endTime,
                wing: booking.wing,
                flatNumber: booking.flatNumber,
              },
            }
          : null;

      let promotedEmail: { to: string; ctx: BookingEmailContext } | null = null;

      // FIFO waitlist promotion with eligibility & quota re-validation
      if (booking.status === BookingStatus.CONFIRMED) {
        const candidates = await tx.booking.findMany({
          where: {
            amenityId: booking.amenityId,
            status: BookingStatus.PENDING,
            startTime: booking.startTime,
            endTime: booking.endTime,
          },
          include: {
            user: {
              select: {
                blockedUntil: true,
                accountStatus: true,
                email: true,
                firstName: true,
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        });

        for (const candidate of candidates) {
          const eligible = await this.isWaitlistCandidateEligible(
            tx,
            candidate,
            booking.amenity.quotas,
            dayStart,
            dayEnd,
            now,
            tz,
          );

          if (!eligible) continue;

          await tx.booking.update({
            where: { id: candidate.id },
            data: { status: BookingStatus.CONFIRMED, wasPromoted: true },
          });

          await tx.booking.deleteMany({
            where: {
              userId: candidate.userId,
              amenityId: booking.amenityId,
              status: BookingStatus.PENDING,
              id: { not: candidate.id },
              startTime: { gte: dayStart, lte: dayEnd },
            },
          });

          if (candidate.user.email) {
            promotedEmail = {
              to: candidate.user.email,
              ctx: {
                firstName: candidate.user.firstName || 'Resident',
                amenityName: booking.amenity.name,
                location: booking.amenity.location,
                startTime: candidate.startTime,
                endTime: candidate.endTime ?? booking.endTime,
                wing: candidate.wing,
                flatNumber: candidate.flatNumber,
              },
            };
          }

          break;
        }
      }

      return { updated, cancelledEmail, promotedEmail };
    });

    if (txResult.cancelledEmail) {
      await this.mailService.sendBookingCancelled(
        txResult.cancelledEmail.to,
        txResult.cancelledEmail.ctx,
      );
    }

    if (txResult.promotedEmail) {
      await this.mailService.sendWaitlistPromoted(
        txResult.promotedEmail.to,
        txResult.promotedEmail.ctx,
      );
    }

    return txResult.updated;
  }

  async markBookingAsNoShow(
    bookingId: string,
    adminUserId: string,
    now = new Date(),
  ) {
    const tz = getSocietyTimezone();

    return this.prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: {
          user: true,
          amenity: { include: { config: true } },
        },
      });

      if (!booking) {
        throw new NotFoundException('Booking not found.');
      }

      const { dateKey } = getSocietyDayRange(booking.startTime, tz);
      await this.acquireSlotLock(tx, booking.amenityId, dateKey);

      if (booking.status !== BookingStatus.CONFIRMED) {
        throw new BadRequestException(
          `Only confirmed bookings can be marked as No-Show (current status: ${booking.status}).`,
        );
      }

      const eligibleAt = new Date(
        booking.startTime.getTime() + NO_SHOW_MIN_MINUTES * 60_000,
      );
      const expiresAt = new Date(
        booking.startTime.getTime() + NO_SHOW_MAX_HOURS * 3_600_000,
      );

      if (now < eligibleAt) {
        throw new BadRequestException(
          `Bookings can only be marked as No-Show at least ${NO_SHOW_MIN_MINUTES} minutes after commencement.`,
        );
      }

      if (now > expiresAt) {
        throw new BadRequestException(
          `The ${NO_SHOW_MAX_HOURS}-hour window to mark this booking as No-Show has expired.`,
        );
      }

      let penaltyApplied = false;
      let penaltyDays = 0;
      let blockedUntil: Date | null = booking.user.blockedUntil;
      let penaltyWaivedReason: string | null = null;

      if (booking.wasPromoted) {
        penaltyWaivedReason =
          'Penalty waived: booking was auto-confirmed from the waitlist after a cancellation.';
      } else if (booking.amenity.config) {
        const result = this.computePenaltyBlockedUntil(
          now,
          booking.startTime,
          booking.amenity.config,
          booking.user.blockedUntil,
          tz,
        );
        penaltyDays = result.penaltyDays;
        blockedUntil = result.blockedUntil;

        if (penaltyDays > 0 && blockedUntil) {
          await tx.amenityUser.update({
            where: { id: booking.userId },
            data: { blockedUntil },
          });
          penaltyApplied = true;
        }
      }

      const updatedBooking = await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: BookingStatus.NO_SHOW,
          markedAsNoShowBy: adminUserId,
          noShowMarkedAt: now,
        },
        include: {
          amenity: { include: { config: true } },
          user: {
            select: {
              id: true,
              username: true,
              firstName: true,
              lastName: true,
              wing: true,
              flatNumber: true,
              phoneNumber: true,
              blockedUntil: true,
            },
          },
          markedAsNoShowByUser: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
        },
      });

      return {
        booking: updatedBooking,
        penaltyApplied,
        penaltyDays,
        blockedUntil,
        penaltyWaivedReason,
      };
    });
  }

  async findAdminBookings(query: AdminBookingsQueryDto, now = new Date()) {
    const tz = getSocietyTimezone();
    const targetDateKey = query.date || getSocietyDateKey(now, tz);
    const { start, end } = getSocietyDayRange(targetDateKey, tz);

    const where: Prisma.BookingWhereInput = {
      startTime: { gte: start, lte: end },
      ...(query.amenityId ? { amenityId: query.amenityId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const rawBookings = await this.prisma.booking.findMany({
      where,
      include: {
        amenity: {
          select: {
            id: true,
            name: true,
            location: true,
            config: {
              select: {
                penaltyDays: true,
                weekendPenaltyDays: true,
              },
            },
          },
        },
        user: {
          select: {
            id: true,
            username: true,
            firstName: true,
            lastName: true,
            wing: true,
            flatNumber: true,
            phoneNumber: true,
            blockedUntil: true,
          },
        },
        markedAsNoShowByUser: {
          select: { id: true, firstName: true, lastName: true, username: true },
        },
      },
      orderBy: [{ startTime: 'asc' }, { createdAt: 'asc' }],
    });

    const term = query.search?.trim().toLowerCase();
    const filtered = term
      ? rawBookings.filter((b) => {
          const fullName =
            `${b.user.firstName} ${b.user.lastName}`.toLowerCase();
          const wingFlat = `${b.wing}-${b.flatNumber}`.toLowerCase();
          const wingFlatSpace = `${b.wing} ${b.flatNumber}`.toLowerCase();
          return (
            fullName.includes(term) ||
            b.user.username.toLowerCase().includes(term) ||
            b.user.phoneNumber.toLowerCase().includes(term) ||
            wingFlat.includes(term) ||
            wingFlatSpace.includes(term) ||
            String(b.flatNumber).includes(term) ||
            b.amenity.name.toLowerCase().includes(term)
          );
        })
      : rawBookings;

    return filtered.map((b) => {
      const eligibleAt = new Date(
        b.startTime.getTime() + NO_SHOW_MIN_MINUTES * 60_000,
      );
      const expiresAt = new Date(
        b.startTime.getTime() + NO_SHOW_MAX_HOURS * 3_600_000,
      );
      let noShowWindowState: NoShowWindowState = 'ELIGIBLE';
      if (now < eligibleAt) {
        noShowWindowState = 'TOO_EARLY';
      } else if (now > expiresAt) {
        noShowWindowState = 'EXPIRED';
      }

      const dow = getSocietyDayOfWeek(b.startTime, tz);
      const isWeekend = dow === 0 || dow === 6;
      const applicablePenaltyDays =
        b.wasPromoted || !b.amenity.config
          ? 0
          : isWeekend
            ? b.amenity.config.weekendPenaltyDays
            : b.amenity.config.penaltyDays;

      return {
        ...b,
        noShowEligibleAt: eligibleAt.toISOString(),
        noShowExpiresAt: expiresAt.toISOString(),
        noShowWindowState,
        canMarkNoShow:
          b.status === BookingStatus.CONFIRMED &&
          noShowWindowState === 'ELIGIBLE',
        applicablePenaltyDays,
      };
    });
  }
}
