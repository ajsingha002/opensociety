import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { BookingStatus, Wing } from '@prisma/client';
import { AmenitiesService } from './amenities.service';
import { PrismaService } from '../prisma/prisma.service';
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
    service = new AmenitiesService(prisma as unknown as PrismaService);
  });

  describe('createBooking bug mitigations', () => {
    const now = buildSocietyDateTime('2026-04-20', '10:00', 'Asia/Kolkata');

    it('blocks daily recurring maintenance slots (dayOfWeek=null, specificDate=null) including partial overlap', async () => {
      tx.amenityUser.findUnique.mockResolvedValue({
        id: 'u1',
        wing: Wing.A,
        flatNumber: 402,
        blockedUntil: null,
      });
      tx.amenity.findUnique.mockResolvedValue({
        id: 'pool-1',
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

      // Slot 12:30-13:30 overlaps 13:00-15:00 daily blockage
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
        wing: Wing.B,
        flatNumber: 402,
        blockedUntil: null,
      });
      tx.amenity.findUnique.mockResolvedValue({
        id: 'court-1',
        capacity: 1,
        config: baseConfig,
        quotas: [{ id: 'q1', limit: 1, period: 'DAY' }],
        blockages: [],
      });
      tx.booking.findFirst.mockResolvedValue(null);
      tx.booking.count
        .mockResolvedValueOnce(0) // daily active requests
        .mockResolvedValueOnce(1); // flat quota count for Wing B-402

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

    it('respects amenity capacity > 1 before waitlisting', async () => {
      tx.amenityUser.findUnique.mockResolvedValue({
        id: 'u2',
        wing: Wing.A,
        flatNumber: 105,
        blockedUntil: null,
      });
      tx.amenity.findUnique.mockResolvedValue({
        id: 'gym-1',
        capacity: 2,
        config: baseConfig,
        quotas: [],
        blockages: [],
      });
      tx.booking.findFirst.mockResolvedValue(null);
      tx.booking.count
        .mockResolvedValueOnce(0) // daily requests
        .mockResolvedValueOnce(1); // 1 confirmed out of capacity 2 -> still CONFIRMED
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
      expect(created.wing).toBe(Wing.A);
      expect(created.wasPromoted).toBe(false);
    });
  });

  describe('cancelBooking ownership, penalty & waitlist promotion', () => {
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
        startTime,
        endTime: buildSocietyDateTime('2026-04-20', '19:00', 'Asia/Kolkata'),
        status: BookingStatus.CONFIRMED,
        wasPromoted: false,
        user: { id: 'owner-user', blockedUntil: null },
        amenity: { config: baseConfig, quotas: [] },
      });

      await expect(
        service.cancelBooking('bk-1', 'attacker-user', { now }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('waives late-cancel penalty for promoted bookings and promotes eligible waitlist candidate with wasPromoted=true', async () => {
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
      const now = buildSocietyDateTime('2026-04-20', '17:30', 'Asia/Kolkata'); // inside 2h penalty window

      tx.booking.findUnique.mockResolvedValue({
        id: 'bk-1',
        userId: 'u1',
        amenityId: 'court-1',
        startTime,
        endTime,
        status: BookingStatus.CONFIRMED,
        wasPromoted: true, // promoted from waitlist -> penalty waived!
        user: { id: 'u1', blockedUntil: null },
        amenity: { config: baseConfig, quotas: [] },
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
          id: 'bk-wait-1',
          userId: 'blocked-user',
          amenityId: 'court-1',
          wing: Wing.C,
          flatNumber: 201,
          startTime,
          user: {
            blockedUntil: buildSocietyDateTime(
              '2026-04-25',
              '00:00',
              'Asia/Kolkata',
            ),
          },
        },
        {
          id: 'bk-wait-2',
          userId: 'eligible-user',
          amenityId: 'court-1',
          wing: Wing.D,
          flatNumber: 303,
          startTime,
          user: { blockedUntil: null },
        },
      ]);
      tx.booking.findFirst.mockResolvedValue(null); // eligible-user has no confirmed booking today
      tx.booking.deleteMany.mockResolvedValue({ count: 0 });

      await service.cancelBooking('bk-1', 'u1', { now });

      expect(tx.amenityUser.update).not.toHaveBeenCalled();
      expect(tx.booking.update).toHaveBeenNthCalledWith(2, {
        where: { id: 'bk-wait-2' },
        data: { status: BookingStatus.CONFIRMED, wasPromoted: true },
      });
    });
  });

  describe('markBookingAsNoShow (10m – 24h window, penalty waiver & slot unblocked)', () => {
    const startTime = buildSocietyDateTime(
      '2026-04-20',
      '18:00',
      'Asia/Kolkata',
    ); // Monday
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

    it('rejects marking No-Show before 10 minutes after commencement', async () => {
      tx.booking.findUnique.mockResolvedValue(makeBooking());
      const nineMinLater = new Date(startTime.getTime() + 9 * 60_000);

      await expect(
        service.markBookingAsNoShow('bk-1', 'admin-1', nineMinLater),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects marking No-Show after the 24-hour window expires', async () => {
      tx.booking.findUnique.mockResolvedValue(makeBooking());
      const after24h = new Date(startTime.getTime() + 24 * 3_600_000 + 60_000);

      await expect(
        service.markBookingAsNoShow('bk-1', 'admin-1', after24h),
      ).rejects.toThrow(/24-hour window/);
    });

    it('marks NO_SHOW at 10+ mins, applies default penalty, leaves slot unblocked without promoting waitlist', async () => {
      tx.booking.findUnique.mockResolvedValue(makeBooking());
      tx.amenityUser.update.mockResolvedValue({});
      tx.booking.update.mockResolvedValue({
        id: 'bk-1',
        status: BookingStatus.NO_SHOW,
      });

      const tenMinLater = new Date(startTime.getTime() + 10 * 60_000);
      const res = await service.markBookingAsNoShow(
        'bk-1',
        'admin-1',
        tenMinLater,
      );

      expect(res.penaltyApplied).toBe(true);
      expect(res.penaltyDays).toBe(2); // Monday weekday penalty
      expect(tx.amenityUser.update).toHaveBeenCalledTimes(1);
      expect(tx.booking.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'bk-1' },
          data: expect.objectContaining({
            status: BookingStatus.NO_SHOW,
            markedAsNoShowBy: 'admin-1',
            noShowMarkedAt: tenMinLater,
          }),
        }),
      );
      // Confirm waitlist was NEVER queried or promoted (slot stays unblocked)
      expect(tx.booking.findMany).not.toHaveBeenCalled();
    });

    it('waives suspension penalty when booking was auto-confirmed from waitlist (wasPromoted=true)', async () => {
      tx.booking.findUnique.mockResolvedValue(
        makeBooking({ wasPromoted: true }),
      );
      tx.booking.update.mockResolvedValue({
        id: 'bk-1',
        status: BookingStatus.NO_SHOW,
      });

      const twentyMinLater = new Date(startTime.getTime() + 20 * 60_000);
      const res = await service.markBookingAsNoShow(
        'bk-1',
        'admin-1',
        twentyMinLater,
      );

      expect(res.penaltyApplied).toBe(false);
      expect(res.penaltyWaivedReason).toContain('waitlist');
      expect(tx.amenityUser.update).not.toHaveBeenCalled();
      expect(tx.booking.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: BookingStatus.NO_SHOW,
            markedAsNoShowBy: 'admin-1',
          }),
        }),
      );
    });
  });
});
