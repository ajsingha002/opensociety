import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { AccountStatus, UserRole } from '@prisma/client';
import { AdminService } from './admin.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';

describe('AdminService', () => {
  let service: AdminService;
  let prisma: any;
  let mailService: { sendAccountStatusChanged: jest.Mock };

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
      booking: { count: jest.fn(), groupBy: jest.fn().mockResolvedValue([]) },
      amenityUser: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
    };
    mailService = {
      sendAccountStatusChanged: jest.fn().mockResolvedValue(true),
    };
    service = new AdminService(
      prisma as unknown as PrismaService,
      mailService as unknown as MailService,
    );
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

  it('allows BOOKING_ADMIN to approve/deactivate RESIDENT accounts and sends email', async () => {
    prisma.amenityUser.findUnique.mockResolvedValue({
      id: 'res-1',
      role: UserRole.RESIDENT,
      accountStatus: AccountStatus.PENDING_APPROVAL,
    });
    prisma.amenityUser.update.mockResolvedValue({
      id: 'res-1',
      email: 'kavya@example.com',
      firstName: 'Kavya',
      role: UserRole.RESIDENT,
      accountStatus: AccountStatus.ACTIVE,
      statusReason: null,
    });

    const updated = await service.updateUserStatus(
      'res-1',
      { status: AccountStatus.ACTIVE },
      { sub: 'booking-admin-1', role: UserRole.BOOKING_ADMIN },
    );

    expect(updated.accountStatus).toBe(AccountStatus.ACTIVE);
    expect(mailService.sendAccountStatusChanged).toHaveBeenCalledWith(
      'kavya@example.com',
      'Kavya',
      AccountStatus.ACTIVE,
      null,
    );
  });

  it('forbids BOOKING_ADMIN from deactivating SUPER_ADMIN or other admin accounts', async () => {
    prisma.amenityUser.findUnique.mockResolvedValue({
      id: 'super-1',
      role: UserRole.SUPER_ADMIN,
      accountStatus: AccountStatus.ACTIVE,
    });

    await expect(
      service.updateUserStatus(
        'super-1',
        { status: AccountStatus.DEACTIVATED },
        { sub: 'booking-admin-1', role: UserRole.BOOKING_ADMIN },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents self-deactivation and deactivating the last active SUPER_ADMIN', async () => {
    prisma.amenityUser.findUnique.mockResolvedValueOnce({
      id: 'super-1',
      role: UserRole.SUPER_ADMIN,
      accountStatus: AccountStatus.ACTIVE,
    });
    await expect(
      service.updateUserStatus(
        'super-1',
        { status: AccountStatus.DEACTIVATED },
        { sub: 'super-1', role: UserRole.SUPER_ADMIN },
      ),
    ).rejects.toThrow(/own account/i);

    prisma.amenityUser.findUnique.mockResolvedValueOnce({
      id: 'super-2',
      role: UserRole.SUPER_ADMIN,
      accountStatus: AccountStatus.ACTIVE,
    });
    prisma.amenityUser.count.mockResolvedValueOnce(1);
    await expect(
      service.updateUserStatus(
        'super-2',
        { status: AccountStatus.DEACTIVATED },
        { sub: 'super-1', role: UserRole.SUPER_ADMIN },
      ),
    ).rejects.toThrow(/last active Super Admin/i);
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
