import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { AdminController } from './admin.controller';
import { AmenitiesService } from './amenities.service';
import { AdminService } from './admin.service';
import { PrismaService } from '../prisma/prisma.service';
import { ROLES_KEY } from '../auth/roles.decorator';

describe('AdminController', () => {
  let controller: AdminController;
  let amenitiesService: {
    findAdminBookings: jest.Mock;
    markBookingAsNoShow: jest.Mock;
  };
  let adminService: { createAmenity: jest.Mock };

  beforeEach(async () => {
    amenitiesService = {
      findAdminBookings: jest.fn().mockResolvedValue([]),
      markBookingAsNoShow: jest
        .fn()
        .mockResolvedValue({ penaltyApplied: true }),
    };
    adminService = {
      createAmenity: jest.fn().mockResolvedValue({ id: 'a1', name: 'Squash' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminController],
      providers: [
        Reflector,
        { provide: AmenitiesService, useValue: amenitiesService },
        { provide: AdminService, useValue: adminService },
        { provide: PrismaService, useValue: {} },
      ],
    }).compile();

    controller = module.get<AdminController>(AdminController);
  });

  it('grants BOOKING_ADMIN + SUPER_ADMIN access to No-Show and restricts Amenity CRUD to SUPER_ADMIN', () => {
    const reflector = new Reflector();
    const noShowRoles = reflector.get<UserRole[]>(
      ROLES_KEY,
      AdminController.prototype.markBookingAsNoShow,
    );
    const createAmenityRoles = reflector.get<UserRole[]>(
      ROLES_KEY,
      AdminController.prototype.createAmenity,
    );

    expect(noShowRoles).toEqual([UserRole.BOOKING_ADMIN, UserRole.SUPER_ADMIN]);
    expect(createAmenityRoles).toEqual([UserRole.SUPER_ADMIN]);
  });

  it('delegates markBookingAsNoShow with authenticated admin ID', async () => {
    await controller.markBookingAsNoShow('bk-1', {
      user: { sub: 'admin-1', role: UserRole.BOOKING_ADMIN },
    });
    expect(amenitiesService.markBookingAsNoShow).toHaveBeenCalledWith(
      'bk-1',
      'admin-1',
    );
  });
});
