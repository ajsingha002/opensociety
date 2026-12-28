import { BadRequestException, ConflictException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AdminService } from './admin.service';
import { PrismaService } from '../prisma/prisma.service';

describe('AdminService', () => {
  let service: AdminService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      amenity: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      amenityConfig: { upsert: jest.fn() },
      amenityQuota: {
        create: jest.fn(),
        findFirst: jest.fn(),
        delete: jest.fn(),
      },
      amenityBlockage: {
        create: jest.fn(),
        findFirst: jest.fn(),
        delete: jest.fn(),
      },
      booking: { count: jest.fn() },
      amenityUser: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
    };
    service = new AdminService(prisma as unknown as PrismaService);
  });

  it('rejects creating an amenity when operationalStart >= operationalEnd', async () => {
    await expect(
      service.createAmenity({
        name: 'Squash Court',
        config: { operationalStart: '21:00', operationalEnd: '07:00' },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws 409 Conflict when deleting an amenity with upcoming bookings unless force=true', async () => {
    prisma.amenity.findUnique.mockResolvedValue({
      id: 'a1',
      name: 'Badminton',
    });
    prisma.booking.count.mockResolvedValue(3);

    await expect(service.deleteAmenity('a1', false)).rejects.toThrow(
      ConflictException,
    );

    prisma.amenity.delete.mockResolvedValue({ id: 'a1' });
    const res = await service.deleteAmenity('a1', true);
    expect(res).toEqual({
      deleted: true,
      id: 'a1',
      removedUpcomingBookings: 3,
    });
  });

  it('prevents demoting the last remaining SUPER_ADMIN', async () => {
    prisma.amenityUser.findUnique.mockResolvedValue({
      id: 'u1',
      role: UserRole.SUPER_ADMIN,
    });
    prisma.amenityUser.count.mockResolvedValue(1);

    await expect(
      service.updateUserRole('u1', UserRole.BOOKING_ADMIN),
    ).rejects.toThrow(/last Super Admin/);
  });

  it('rejects blockages that specify both dayOfWeek and specificDate', async () => {
    prisma.amenity.findUnique.mockResolvedValue({ id: 'a1' });
    await expect(
      service.addBlockage('a1', {
        dayOfWeek: 0,
        specificDate: '2026-04-20T00:00:00.000Z',
        startTime: '13:00',
        endTime: '15:00',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
