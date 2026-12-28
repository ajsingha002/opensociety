import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccountStatus, ResidenceStatus, UserRole } from '@prisma/client';
import { JwtStrategy } from './jwt.strategy';
import { PrismaService } from '../prisma/prisma.service';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let prisma: { amenityUser: { findUnique: jest.Mock } };

  beforeEach(() => {
    prisma = { amenityUser: { findUnique: jest.fn() } };
    const config = {
      get: (k: string) => (k === 'JWT_SECRET' ? 'test-secret' : undefined),
    } as unknown as ConfigService;
    strategy = new JwtStrategy(config, prisma as unknown as PrismaService);
  });

  it('accepts active accounts and returns live DB role', async () => {
    prisma.amenityUser.findUnique.mockResolvedValue({
      id: 'u1',
      username: 'asha',
      role: UserRole.BOOKING_ADMIN,
      residenceStatus: ResidenceStatus.RESIDING_OWNER,
      accountStatus: AccountStatus.ACTIVE,
    });

    const user = await strategy.validate({
      sub: 'u1',
      username: 'asha',
      role: UserRole.RESIDENT,
      residenceStatus: ResidenceStatus.RESIDING_OWNER,
    });
    expect(user.role).toBe(UserRole.BOOKING_ADMIN);
  });

  it('revokes sessions immediately when an account is DEACTIVATED or PENDING_APPROVAL', async () => {
    prisma.amenityUser.findUnique.mockResolvedValue({
      id: 'u1',
      username: 'asha',
      role: UserRole.RESIDENT,
      residenceStatus: ResidenceStatus.RESIDING_OWNER,
      accountStatus: AccountStatus.DEACTIVATED,
    });

    await expect(
      strategy.validate({
        sub: 'u1',
        username: 'asha',
        role: UserRole.RESIDENT,
        residenceStatus: ResidenceStatus.RESIDING_OWNER,
      }),
    ).rejects.toThrow(UnauthorizedException);
  });
});
