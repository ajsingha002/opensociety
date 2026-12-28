import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { RolesGuard } from './roles.guard';
import { PrismaService } from '../prisma/prisma.service';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: jest.Mocked<Reflector>;
  let prisma: { amenityUser: { findUnique: jest.Mock } };

  const makeContext = (user?: {
    sub?: string;
    role?: UserRole;
  }): ExecutionContext =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    } as unknown as jest.Mocked<Reflector>;
    prisma = {
      amenityUser: { findUnique: jest.fn() },
    };
    guard = new RolesGuard(reflector, prisma as unknown as PrismaService);
  });

  it('allows routes without @Roles metadata', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    await expect(guard.canActivate(makeContext())).resolves.toBe(true);
  });

  it('rejects unauthenticated requests', async () => {
    reflector.getAllAndOverride.mockReturnValue([UserRole.BOOKING_ADMIN]);
    await expect(guard.canActivate(makeContext(undefined))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('enforces live DB role instead of trusting stale JWT claim', async () => {
    reflector.getAllAndOverride.mockReturnValue([UserRole.SUPER_ADMIN]);
    prisma.amenityUser.findUnique.mockResolvedValue({
      role: UserRole.BOOKING_ADMIN,
    });

    // Stale JWT claims SUPER_ADMIN, DB says BOOKING_ADMIN -> must deny
    await expect(
      guard.canActivate(makeContext({ sub: 'u1', role: UserRole.SUPER_ADMIN })),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows BOOKING_ADMIN on booking management routes and denies RESIDENT', async () => {
    reflector.getAllAndOverride.mockReturnValue([
      UserRole.BOOKING_ADMIN,
      UserRole.SUPER_ADMIN,
    ]);

    prisma.amenityUser.findUnique.mockResolvedValueOnce({
      role: UserRole.BOOKING_ADMIN,
    });
    await expect(guard.canActivate(makeContext({ sub: 'u1' }))).resolves.toBe(
      true,
    );

    prisma.amenityUser.findUnique.mockResolvedValueOnce({
      role: UserRole.RESIDENT,
    });
    await expect(guard.canActivate(makeContext({ sub: 'u2' }))).rejects.toThrow(
      ForbiddenException,
    );
  });
});
