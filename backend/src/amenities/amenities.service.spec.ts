import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AccountStatus, BookingStatus, Wing } from '@prisma/client';
import { AmenitiesService } from './amenities.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { buildSocietyDateTime } from '../common/time.utils';

function createTxMock() {
  return {
    $executeRaw: jest.fn().mockResolvedValue(1),
    amenityUser: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    amenity: {
      findUnique: jest.fn(),
    },
    booking: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
}

describe('AmenitiesService', () => {
  let service: AmenitiesService;
  let tx: ReturnType<typeof createTxMock>;
  let prisma: any;
  let mailService: {
    sendBookingConfirmed: jest.Mock;
    sendBookingWaitlisted: jest.Mock;
    sendWaitlistPromoted: jest.Mock;
    sendBookingCancelled: jest.Mock;
  };

  const baseConfig = {
    slotDuration: 60,
    operationalStart: '06:00',
    operationalEnd: '22:00',
    openWindowDays: 7,
    openWindowTime: '00:00',
    penaltyHours: 2,
    penaltyDays: 2,
    weekendPenaltyDays: 7,
  };

  beforeEach(() => {
    process.env.SOCIETY_TIMEZONE = 'Asia/Kolkata';
    tx = createTxMock();
    prisma = {
      ...tx,
      $transaction: jest.fn((cb: (client: any) => Promise<any>) => cb(tx)),
    };
    mailService = {
      sendBookingConfirmed: jest.fn().mockResolvedValue(true),
      sendBookingWaitlisted: jest.fn().mockResolvedValue(true),
      sendWaitlistPromoted: jest.fn().mockResolvedValue(true),
      sendBookingCancelled: jest.fn().mockResolvedValue(true),
    };
    service = new AmenitiesService(
      prisma as unknown as PrismaService,
      mailService as unknown as MailService,
    );
  });

  describe('createBooking bug mitigations & email triggers', () => {
    const now = buildSocietyDateTime('2026-04-20', '10:00', 'Asia/Kolkata');

    it('blocks daily recurring maintenance slots (dayOfWeek=null, specificDate=null) including partial overlap', async () => {
      tx.amenityUser.findUnique.mockResolvedValue({
        id: 'u1',
        email: 'u1@example.com',
        firstName: 'Asha',
        wing: Wing.A,
        flatNumber: 402,
        accountStatus: AccountStatus.ACTIVE,
        blockedUntil: null,
      });
      tx.amenity.findUnique.mockResolvedValue({
        id: 'pool-1',
        name: 'Swimming Pool',
        capacity: 4,
        config: baseConfig,
        quotas: [],
        blockages: [
          {
            id: 'b1',
            dayOfWeek: null,
            specificDate: null,
            startTime: '13:00',
            endTime: '15:00',
            reason: 'Daily Cleaning',
          },
        ],
      });

      const requestedStart = buildSocietyDateTime(
        '2026-04-20',
        '12:30',
        'Asia/Kolkata',
      );
      await expect(
        service.createBooking('u1', 'pool-1', requestedStart, now),
      ).rejects.toThrow(/Daily Cleaning/);
    });

    it('enforces flat quotas scoped by both wing AND flatNumber', async () => {
      tx.amenityUser.findUnique.mockResolvedValue({
        id: 'u1',
        email: 'u1@example.com',
        firstName: 'Asha',
        wing: Wing.B,
        flatNumber: 402,
        accountStatus: AccountStatus.ACTIVE,
        blockedUntil: null,
      });
      tx.amenity.findUnique.mockResolvedValue({
        id: 'court-1',
        name: 'Badminton Court',
        capacity: 1,
        config: baseConfig,
        quotas: [{ id: 'q1', limit: 1, period: 'DAY' }],
        blockages: [],
      });
      tx.booking.findFirst.mockResolvedValue(null);
      tx.booking.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);

      const requestedStart = buildSocietyDateTime(
        '2026-04-20',
        '18:00',
        'Asia/Kolkata',
      );
      await expect(
        service.createBooking('u1', 'court-1', requestedStart, now),
      ).rejects.toThrow(/Wing B-402/);

      expect(tx.booking.count).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: expect.objectContaining({
            wing: Wing.B,
            flatNumber: 402,
          }),
        }),
      );
    });

    it('respects capacity > 1 and sends Booking Confirmed email, and sends Waitlisted email when full', async () => {
      tx.amenityUser.findUnique.mockResolvedValue({
        id: 'u2',
        email: 'rohan@example.com',
        firstName: 'Rohan',
        wing: Wing.A,
        flatNumber: 105,
        accountStatus: AccountStatus.ACTIVE,
        blockedUntil: null,
      });
      tx.amenity.findUnique.mockResolvedValue({
        id: 'gym-1',
        name: 'Gymnasium',
        location: 'Clubhouse Level 2',
        capacity: 2,
        config: baseConfig,
        quotas: [],
        blockages: [],
      });
      tx.booking.findFirst.mockResolvedValue(null);
      tx.booking.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
      tx.booking.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: 'bk-1', ...data }),
      );
      tx.booking.deleteMany.mockResolvedValue({ count: 0 });

      const requestedStart = buildSocietyDateTime(
        '2026-04-20',
        '18:00',
        'Asia/Kolkata',
      );
      const created = await service.createBooking(
        'u2',
        'gym-1',
        requestedStart,
        now,
      );

      expect(created.status).toBe(BookingStatus.CONFIRMED);
      expect(mailService.sendBookingConfirmed).toHaveBeenCalledWith(
        'rohan@example.com',
        expect.objectContaining({
          amenityName: 'Gymnasium',
          firstName: 'Rohan',
        }),
      );

      // Now slot is full (confirmedOverlapCount == capacity == 2) -> PENDING + Waitlisted email
      tx.booking.count.mockResolvedValueOnce(0).mockResolvedValueOnce(2);
      const waitlisted = await service.createBooking(
        'u2',
        'gym-1',
        requestedStart,
        now,
      );
      expect(waitlisted.status).toBe(BookingStatus.PENDING);
      expect(mailService.sendBookingWaitlisted).toHaveBeenCalledWith(
        'rohan@example.com',
        expect.objectContaining({
          amenityName: 'Gymnasium',
          firstName: 'Rohan',
        }),
      );
    });
  });

  describe('cancelBooking ownership, waitlist promotion & emails', () => {
    it('forbids a resident from cancelling another resident booking', async () => {
      const startTime = buildSocietyDateTime(
        '2026-04-20',
        '18:00',
        'Asia/Kolkata',
      );
      const now = buildSocietyDateTime('2026-04-20', '15:00', 'Asia/Kolkata');
      tx.booking.findUnique.mockResolvedValue({
        id: 'bk-1',
        userId: 'owner-user',
        amenityId: 'court-1',
        wing: Wing.A,
        flatNumber: 402,
        startTime,
        endTime: buildSocietyDateTime('2026-04-20', '19:00', 'Asia/Kolkata'),
        status: BookingStatus.CONFIRMED,
        wasPromoted: false,
        user: {
          id: 'owner-user',
          email: 'owner@example.com',
          firstName: 'Owner',
          blockedUntil: null,
        },
        amenity: { name: 'Badminton Court', config: baseConfig, quotas: [] },
      });

      await expect(
        service.cancelBooking('bk-1', 'attacker-user', { now }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('skips deactivated/blocked waitlist users, promotes eligible user, and emails both cancelled & promoted users', async () => {
      const startTime = buildSocietyDateTime(
        '2026-04-20',
        '18:00',
        'Asia/Kolkata',
      );
      const endTime = buildSocietyDateTime(
        '2026-04-20',
        '19:00',
        'Asia/Kolkata',
      );
      const now = buildSocietyDateTime('2026-04-20', '17:30', 'Asia/Kolkata');

      tx.booking.findUnique.mockResolvedValue({
        id: 'bk-1',
        userId: 'u1',
        amenityId: 'court-1',
        wing: Wing.A,
        flatNumber: 402,
        startTime,
        endTime,
        status: BookingStatus.CONFIRMED,
        wasPromoted: true,
        user: {
          id: 'u1',
          email: 'u1@example.com',
          firstName: 'Asha',
          blockedUntil: null,
        },
        amenity: {
          name: 'Badminton Court',
          location: 'Level 1',
          config: baseConfig,
          quotas: [],
        },
      });
      tx.booking.update
        .mockResolvedValueOnce({ id: 'bk-1', status: BookingStatus.CANCELLED })
        .mockResolvedValueOnce({
          id: 'bk-wait-2',
          status: BookingStatus.CONFIRMED,
          wasPromoted: true,
        });
      tx.booking.findMany.mockResolvedValue([
        {
          id: 'bk-wait-deactivated',
          userId: 'inactive-user',
          amenityId: 'court-1',
          wing: Wing.B,
          flatNumber: 101,
          startTime,
          endTime,
          user: {
            blockedUntil: null,
            accountStatus: AccountStatus.DEACTIVATED,
            email: 'inactive@example.com',
            firstName: 'Inactive',
          },
        },
        {
          id: 'bk-wait-2',
          userId: 'eligible-user',
          amenityId: 'court-1',
          wing: Wing.D,
          flatNumber: 303,
          startTime,
          endTime,
          user: {
            blockedUntil: null,
            accountStatus: AccountStatus.ACTIVE,
            email: 'priya@example.com',
            firstName: 'Priya',
          },
        },
      ]);
      tx.booking.findFirst.mockResolvedValue(null);
      tx.booking.deleteMany.mockResolvedValue({ count: 0 });

      await service.cancelBooking('bk-1', 'u1', { now });

      expect(tx.amenityUser.update).not.toHaveBeenCalled();
      expect(tx.booking.update).toHaveBeenNthCalledWith(2, {
        where: { id: 'bk-wait-2' },
        data: { status: BookingStatus.CONFIRMED, wasPromoted: true },
      });
      expect(mailService.sendBookingCancelled).toHaveBeenCalledWith(
        'u1@example.com',
        expect.objectContaining({
          amenityName: 'Badminton Court',
          firstName: 'Asha',
        }),
      );
      expect(mailService.sendWaitlistPromoted).toHaveBeenCalledWith(
        'priya@example.com',
        expect.objectContaining({
          amenityName: 'Badminton Court',
          firstName: 'Priya',
        }),
      );
    });
  });

  describe('markBookingAsNoShow (10m – 24h window, penalty waiver & slot unblocked)', () => {
    const startTime = buildSocietyDateTime(
      '2026-04-20',
      '18:00',
      'Asia/Kolkata',
    );
    const endTime = buildSocietyDateTime('2026-04-20', '19:00', 'Asia/Kolkata');

    const makeBooking = (overrides: Record<string, any> = {}) => ({
      id: 'bk-1',
      userId: 'u1',
      amenityId: 'court-1',
      startTime,
      endTime,
      wing: Wing.A,
      flatNumber: 402,
      status: BookingStatus.CONFIRMED,
      wasPromoted: false,
      user: { id: 'u1', blockedUntil: null },
      amenity: { id: 'court-1', config: baseConfig },
      ...overrides,
    });

    it('rejects marking No-Show before 10 minutes and after 24 hours', async () => {
      tx.booking.findUnique.mockResolvedValue(makeBooking());
      await expect(
        service.markBookingAsNoShow(
          'bk-1',
          'admin-1',
          new Date(startTime.getTime() + 9 * 60_000),
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.markBookingAsNoShow(
          'bk-1',
          'admin-1',
          new Date(startTime.getTime() + 24 * 3_600_000 + 60_000),
        ),
      ).rejects.toThrow(/24-hour window/);
    });

    it('applies default penalty for normal bookings and waives penalty for promoted bookings', async () => {
      tx.booking.findUnique.mockResolvedValueOnce(makeBooking());
      tx.amenityUser.update.mockResolvedValue({});
      tx.booking.update.mockResolvedValue({
        id: 'bk-1',
        status: BookingStatus.NO_SHOW,
      });

      const tenMinLater = new Date(startTime.getTime() + 10 * 60_000);
      const normalRes = await service.markBookingAsNoShow(
        'bk-1',
        'admin-1',
        tenMinLater,
      );
      expect(normalRes.penaltyApplied).toBe(true);
      expect(tx.booking.findMany).not.toHaveBeenCalled();

      tx.amenityUser.update.mockClear();
      tx.booking.findUnique.mockResolvedValueOnce(
        makeBooking({ wasPromoted: true }),
      );
      const promotedRes = await service.markBookingAsNoShow(
        'bk-1',
        'admin-1',
        tenMinLater,
      );
      expect(promotedRes.penaltyApplied).toBe(false);
      expect(tx.amenityUser.update).not.toHaveBeenCalled();
    });
  });
});
