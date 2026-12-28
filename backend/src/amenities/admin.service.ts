import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AccountStatus, BookingStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { SAFE_USER_SELECT } from '../users/users.service';
import { hhmmToMinutes } from '../common/time.utils';
import {
  AdminUsersQueryDto,
  CreateAmenityBlockageDto,
  CreateAmenityDto,
  CreateAmenityQuotaDto,
  UpdateAmenityConfigDto,
  UpdateAmenityDto,
  UpdateUserStatusDto,
} from './dto/amenity.dto';

@Injectable()
export class AdminService {
  constructor(
    private prisma: PrismaService,
    private mailService: MailService,
  ) {}

  private validateTimeRange(
    startTime: string,
    endTime: string,
    label: string,
  ): void {
    const startMin = hhmmToMinutes(startTime);
    const rawEndMin = hhmmToMinutes(endTime);
    const endMin = rawEndMin === 0 && startMin > 0 ? 1440 : rawEndMin;
    if (startMin >= endMin) {
      throw new BadRequestException(
        `${label} start time must be earlier than end time.`,
      );
    }
  }

  private validateBlockage(dto: CreateAmenityBlockageDto): void {
    if (
      dto.dayOfWeek !== undefined &&
      dto.dayOfWeek !== null &&
      dto.specificDate !== undefined &&
      dto.specificDate !== null
    ) {
      throw new BadRequestException(
        'Provide either dayOfWeek (weekly), specificDate (one-off), or neither (daily) — not both.',
      );
    }
    this.validateTimeRange(dto.startTime, dto.endTime, 'Blockage');
  }

  async getAllAmenities() {
    const now = new Date();
    const amenities = await this.prisma.amenity.findMany({
      include: {
        config: true,
        quotas: true,
        blockages: true,
        _count: {
          select: {
            bookings: {
              where: {
                status: {
                  in: [BookingStatus.CONFIRMED, BookingStatus.PENDING],
                },
                startTime: { gte: now },
              },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return amenities.map(({ _count, ...amenity }) => ({
      ...amenity,
      upcomingBookingsCount: _count.bookings,
    }));
  }

  async createAmenity(dto: CreateAmenityDto) {
    const operationalStart = dto.config?.operationalStart ?? '07:00';
    const operationalEnd = dto.config?.operationalEnd ?? '21:00';
    this.validateTimeRange(operationalStart, operationalEnd, 'Operational');

    for (const blockage of dto.blockages ?? []) {
      this.validateBlockage(blockage);
    }

    try {
      return await this.prisma.amenity.create({
        data: {
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          location: dto.location?.trim() || null,
          capacity: dto.capacity ?? 1,
          config: {
            create: {
              slotDuration: dto.config?.slotDuration ?? 30,
              operationalStart,
              operationalEnd,
              openWindowDays: dto.config?.openWindowDays ?? 1,
              openWindowTime: dto.config?.openWindowTime ?? '19:00',
              penaltyHours: dto.config?.penaltyHours ?? 1,
              penaltyDays: dto.config?.penaltyDays ?? 2,
              weekendPenaltyDays: dto.config?.weekendPenaltyDays ?? 14,
            },
          },
          quotas: {
            create: (dto.quotas ?? []).map((q) => ({
              limit: q.limit,
              period: q.period,
            })),
          },
          blockages: {
            create: (dto.blockages ?? []).map((b) => ({
              dayOfWeek: b.dayOfWeek ?? null,
              specificDate: b.specificDate ? new Date(b.specificDate) : null,
              startTime: b.startTime,
              endTime: b.endTime,
              reason: b.reason?.trim() || null,
            })),
          },
        },
        include: { config: true, quotas: true, blockages: true },
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        throw new BadRequestException(
          'An amenity with this name already exists.',
        );
      }
      throw error;
    }
  }

  async updateAmenity(id: string, dto: UpdateAmenityDto) {
    const existing = await this.prisma.amenity.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Amenity not found.');

    try {
      return await this.prisma.amenity.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description?.trim() || null }
            : {}),
          ...(dto.location !== undefined
            ? { location: dto.location?.trim() || null }
            : {}),
          ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
        },
        include: { config: true, quotas: true, blockages: true },
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        throw new BadRequestException(
          'An amenity with this name already exists.',
        );
      }
      throw error;
    }
  }

  async deleteAmenity(id: string, force = false) {
    const existing = await this.prisma.amenity.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Amenity not found.');

    const upcomingCount = await this.prisma.booking.count({
      where: {
        amenityId: id,
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.PENDING] },
        startTime: { gte: new Date() },
      },
    });

    if (upcomingCount > 0 && !force) {
      throw new ConflictException({
        message: `This amenity has ${upcomingCount} upcoming booking(s). Confirm force deletion to remove it and its bookings.`,
        upcomingBookingsCount: upcomingCount,
      });
    }

    await this.prisma.amenity.delete({ where: { id } });
    return { deleted: true, id, removedUpcomingBookings: upcomingCount };
  }

  async updateConfig(amenityId: string, dto: UpdateAmenityConfigDto) {
    const amenity = await this.prisma.amenity.findUnique({
      where: { id: amenityId },
      include: { config: true },
    });
    if (!amenity) throw new NotFoundException('Amenity not found.');

    const nextStart =
      dto.operationalStart ?? amenity.config?.operationalStart ?? '07:00';
    const nextEnd =
      dto.operationalEnd ?? amenity.config?.operationalEnd ?? '21:00';
    this.validateTimeRange(nextStart, nextEnd, 'Operational');

    return this.prisma.amenityConfig.upsert({
      where: { amenityId },
      update: dto,
      create: {
        amenityId,
        slotDuration: dto.slotDuration ?? 30,
        operationalStart: nextStart,
        operationalEnd: nextEnd,
        openWindowDays: dto.openWindowDays ?? 1,
        openWindowTime: dto.openWindowTime ?? '19:00',
        penaltyHours: dto.penaltyHours ?? 1,
        penaltyDays: dto.penaltyDays ?? 2,
        weekendPenaltyDays: dto.weekendPenaltyDays ?? 14,
      },
    });
  }

  async addQuota(amenityId: string, dto: CreateAmenityQuotaDto) {
    const amenity = await this.prisma.amenity.findUnique({
      where: { id: amenityId },
    });
    if (!amenity) throw new NotFoundException('Amenity not found.');

    return this.prisma.amenityQuota.create({
      data: { amenityId, limit: dto.limit, period: dto.period },
    });
  }

  async removeQuota(amenityId: string, quotaId: string) {
    const quota = await this.prisma.amenityQuota.findFirst({
      where: { id: quotaId, amenityId },
    });
    if (!quota) throw new NotFoundException('Quota rule not found.');
    await this.prisma.amenityQuota.delete({ where: { id: quotaId } });
    return { deleted: true, id: quotaId };
  }

  async addBlockage(amenityId: string, dto: CreateAmenityBlockageDto) {
    const amenity = await this.prisma.amenity.findUnique({
      where: { id: amenityId },
    });
    if (!amenity) throw new NotFoundException('Amenity not found.');

    this.validateBlockage(dto);

    return this.prisma.amenityBlockage.create({
      data: {
        amenityId,
        dayOfWeek: dto.dayOfWeek ?? null,
        specificDate: dto.specificDate ? new Date(dto.specificDate) : null,
        startTime: dto.startTime,
        endTime: dto.endTime,
        reason: dto.reason?.trim() || null,
      },
    });
  }

  async removeBlockage(amenityId: string, blockageId: string) {
    const blockage = await this.prisma.amenityBlockage.findFirst({
      where: { id: blockageId, amenityId },
    });
    if (!blockage)
      throw new NotFoundException('Maintenance blockage not found.');
    await this.prisma.amenityBlockage.delete({ where: { id: blockageId } });
    return { deleted: true, id: blockageId };
  }

  async listUsers(query: AdminUsersQueryDto) {
    const users = await this.prisma.amenityUser.findMany({
      where: {
        ...(query.role ? { role: query.role } : {}),
        ...(query.status ? { accountStatus: query.status } : {}),
      },
      select: {
        ...SAFE_USER_SELECT,
        _count: {
          select: {
            bookings: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    const noShowGroups =
      typeof this.prisma.booking?.groupBy === 'function'
        ? await this.prisma.booking.groupBy({
            by: ['userId'],
            where: { status: BookingStatus.NO_SHOW },
            _count: { _all: true },
          })
        : [];
    const noShowMap = new Map(
      noShowGroups.map((g) => [g.userId, g._count._all]),
    );

    const enriched = users.map(({ _count, ...u }) => ({
      ...u,
      totalBookings: _count?.bookings ?? 0,
      noShowCount: noShowMap.get(u.id) ?? 0,
    }));

    const term = query.search?.trim().toLowerCase();
    const filtered = term
      ? enriched.filter((u) => {
          const fullName = [u.firstName, u.middleName, u.lastName]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          const wingFlat = `${u.wing}-${u.flatNumber}`.toLowerCase();
          const wingFlatSpace = `${u.wing} ${u.flatNumber}`.toLowerCase();
          return (
            fullName.includes(term) ||
            u.username.toLowerCase().includes(term) ||
            u.email.toLowerCase().includes(term) ||
            u.phoneNumber.toLowerCase().includes(term) ||
            wingFlat.includes(term) ||
            wingFlatSpace.includes(term) ||
            String(u.flatNumber).includes(term) ||
            u.residenceStatus.toLowerCase().includes(term)
          );
        })
      : enriched;

    // Sort pending approvals first, then active, then others
    const statusOrder: Record<AccountStatus, number> = {
      [AccountStatus.PENDING_APPROVAL]: 0,
      [AccountStatus.ACTIVE]: 1,
      [AccountStatus.DEACTIVATED]: 2,
      [AccountStatus.REJECTED]: 3,
    };

    return filtered.sort(
      (a, b) => statusOrder[a.accountStatus] - statusOrder[b.accountStatus],
    );
  }

  async getUserDetails(userId: string) {
    const user = await this.prisma.amenityUser.findUnique({
      where: { id: userId },
      select: {
        ...SAFE_USER_SELECT,
        bookings: {
          take: 10,
          orderBy: { startTime: 'desc' },
          include: {
            amenity: { select: { id: true, name: true } },
          },
        },
        _count: {
          select: { bookings: true },
        },
      },
    });
    if (!user) throw new NotFoundException('User not found.');

    const noShowCount = await this.prisma.booking.count({
      where: { userId, status: BookingStatus.NO_SHOW },
    });

    const { _count, bookings, ...safe } = user;
    return {
      ...safe,
      totalBookings: _count.bookings,
      noShowCount,
      recentBookings: bookings,
    };
  }

  async updateUserStatus(
    targetUserId: string,
    dto: UpdateUserStatusDto,
    actor: { sub: string; role: UserRole },
  ) {
    const target = await this.prisma.amenityUser.findUnique({
      where: { id: targetUserId },
    });
    if (!target) throw new NotFoundException('User not found.');

    if (target.id === actor.sub && dto.status !== AccountStatus.ACTIVE) {
      throw new BadRequestException(
        'You cannot deactivate or reject your own account.',
      );
    }

    if (
      actor.role === UserRole.BOOKING_ADMIN &&
      target.role !== UserRole.RESIDENT
    ) {
      throw new ForbiddenException(
        'Booking Admins can only approve, activate, or deactivate resident accounts.',
      );
    }

    if (
      target.role === UserRole.SUPER_ADMIN &&
      dto.status !== AccountStatus.ACTIVE
    ) {
      const activeSuperAdmins = await this.prisma.amenityUser.count({
        where: {
          role: UserRole.SUPER_ADMIN,
          accountStatus: AccountStatus.ACTIVE,
        },
      });
      if (activeSuperAdmins <= 1) {
        throw new BadRequestException(
          'Cannot deactivate the last active Super Admin. Promote another Super Admin first.',
        );
      }
    }

    const reason =
      dto.status === AccountStatus.ACTIVE ? null : dto.reason?.trim() || null;

    const updated = await this.prisma.amenityUser.update({
      where: { id: targetUserId },
      data: {
        accountStatus: dto.status,
        approvedBy: actor.sub,
        approvedAt: new Date(),
        statusReason: reason,
      },
      select: SAFE_USER_SELECT,
    });

    await this.mailService.sendAccountStatusChanged(
      updated.email,
      updated.firstName,
      updated.accountStatus,
      updated.statusReason,
    );

    return updated;
  }

  async updateUserRole(targetUserId: string, newRole: UserRole) {
    const target = await this.prisma.amenityUser.findUnique({
      where: { id: targetUserId },
    });
    if (!target) throw new NotFoundException('User not found.');

    if (
      target.role === UserRole.SUPER_ADMIN &&
      newRole !== UserRole.SUPER_ADMIN
    ) {
      const superAdminCount = await this.prisma.amenityUser.count({
        where: {
          role: UserRole.SUPER_ADMIN,
          accountStatus: AccountStatus.ACTIVE,
        },
      });
      if (superAdminCount <= 1) {
        throw new BadRequestException(
          'Cannot demote the last Super Admin. Promote another Super Admin first.',
        );
      }
    }

    return this.prisma.amenityUser.update({
      where: { id: targetUserId },
      data: { role: newRole },
      select: SAFE_USER_SELECT,
    });
  }

  async unblockUser(targetUserId: string) {
    const target = await this.prisma.amenityUser.findUnique({
      where: { id: targetUserId },
    });
    if (!target) throw new NotFoundException('User not found.');

    return this.prisma.amenityUser.update({
      where: { id: targetUserId },
      data: { blockedUntil: null },
      select: SAFE_USER_SELECT,
    });
  }
}
