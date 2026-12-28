import { BadRequestException, ForbiddenException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AccountStatus, ResidenceStatus, UserRole, Wing } from '@prisma/client';
import { UsersService, hashResetToken } from './users.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { MailService } from '../mail/mail.service';

describe('UsersService', () => {
  let service: UsersService;
  let tx: any;
  let prisma: any;
  let authService: { generateToken: jest.Mock };
  let mailService: {
    sendRegistrationPending: jest.Mock;
    sendPasswordReset: jest.Mock;
    sendPasswordChanged: jest.Mock;
  };

  beforeEach(() => {
    tx = {
      amenityUser: { update: jest.fn() },
      passwordResetToken: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        create: jest.fn(),
      },
    };
    prisma = {
      amenityUser: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      passwordResetToken: tx.passwordResetToken,
      $transaction: jest.fn((cb: (client: any) => Promise<any>) => cb(tx)),
    };
    authService = {
      generateToken: jest.fn().mockResolvedValue({ access_token: 'jwt-token' }),
    };
    mailService = {
      sendRegistrationPending: jest.fn().mockResolvedValue(true),
      sendPasswordReset: jest.fn().mockResolvedValue(true),
      sendPasswordChanged: jest.fn().mockResolvedValue(true),
    };
    service = new UsersService(
      prisma as unknown as PrismaService,
      authService as unknown as AuthService,
      mailService as unknown as MailService,
    );
  });

  it('registers users as PENDING_APPROVAL, strips password, and emails confirmation', async () => {
    prisma.amenityUser.findFirst.mockResolvedValue(null);
    prisma.amenityUser.create.mockImplementation(({ data }) =>
      Promise.resolve({
        id: 'u1',
        ...data,
        approvedBy: null,
        approvedAt: null,
        statusReason: null,
        blockedUntil: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );

    const result = await service.register({
      username: 'resident1',
      firstName: 'Asha',
      lastName: 'Rao',
      dob: '1994-05-01',
      residenceStatus: ResidenceStatus.RESIDING_OWNER,
      wing: Wing.A,
      flatNumber: 402,
      email: 'ASHA@example.com',
      phoneNumber: '9876543210',
      password: 'Password123',
    });

    expect(result.user.role).toBe(UserRole.RESIDENT);
    expect(result.user.accountStatus).toBe(AccountStatus.PENDING_APPROVAL);
    expect(result.user.email).toBe('asha@example.com');
    expect('password' in result.user).toBe(false);
    expect(mailService.sendRegistrationPending).toHaveBeenCalledWith(
      'asha@example.com',
      'Asha',
      'resident1',
    );
  });

  it('blocks login for PENDING_APPROVAL and DEACTIVATED accounts', async () => {
    const hash = await bcrypt.hash('Password123', 4);
    prisma.amenityUser.findFirst.mockResolvedValueOnce({
      id: 'u1',
      username: 'pending_user',
      password: hash,
      accountStatus: AccountStatus.PENDING_APPROVAL,
    });
    await expect(
      service.login({ username: 'pending_user', password: 'Password123' }),
    ).rejects.toThrow(ForbiddenException);

    prisma.amenityUser.findFirst.mockResolvedValueOnce({
      id: 'u2',
      username: 'inactive_user',
      password: hash,
      accountStatus: AccountStatus.DEACTIVATED,
    });
    await expect(
      service.login({ username: 'inactive_user', password: 'Password123' }),
    ).rejects.toThrow(/deactivated/i);
  });

  it('stores only a SHA-256 token hash on forgot-password and returns generic response for unknown emails', async () => {
    prisma.amenityUser.findUnique.mockResolvedValueOnce(null);
    const unknownRes = await service.requestPasswordReset({
      email: 'nobody@example.com',
    });
    expect(unknownRes.message).toContain('If an active account matches');
    expect(mailService.sendPasswordReset).not.toHaveBeenCalled();

    prisma.amenityUser.findUnique.mockResolvedValueOnce({
      id: 'u1',
      email: 'asha@example.com',
      firstName: 'Asha',
      accountStatus: AccountStatus.ACTIVE,
    });
    await service.requestPasswordReset({ email: 'ASHA@example.com' });

    expect(tx.passwordResetToken.create).toHaveBeenCalledTimes(1);
    expect(mailService.sendPasswordReset).toHaveBeenCalledTimes(1);
    const rawToken = mailService.sendPasswordReset.mock.calls[0][2] as string;
    const storedHash = tx.passwordResetToken.create.mock.calls[0][0].data
      .tokenHash as string;
    expect(storedHash).toBe(hashResetToken(rawToken));
    expect(storedHash).not.toBe(rawToken);
  });

  it('resets password for a valid token, marks token used, and rejects expired tokens', async () => {
    const now = new Date('2026-04-20T10:00:00.000Z');
    tx.passwordResetToken.findUnique.mockResolvedValueOnce({
      id: 'tok-1',
      userId: 'u1',
      usedAt: null,
      expiresAt: new Date(now.getTime() + 10 * 60_000),
      user: {
        id: 'u1',
        email: 'asha@example.com',
        firstName: 'Asha',
        accountStatus: AccountStatus.ACTIVE,
      },
    });

    await service.resetPassword(
      { token: 'valid-token', newPassword: 'NewPassword99' },
      now,
    );
    expect(tx.amenityUser.update).toHaveBeenCalledTimes(1);
    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledTimes(1);
    expect(mailService.sendPasswordChanged).toHaveBeenCalledWith(
      'asha@example.com',
      'Asha',
    );

    // Expired token rejected
    tx.passwordResetToken.findUnique.mockResolvedValueOnce({
      id: 'tok-2',
      userId: 'u1',
      usedAt: null,
      expiresAt: new Date(now.getTime() - 1000),
      user: {
        id: 'u1',
        email: 'asha@example.com',
        firstName: 'Asha',
        accountStatus: AccountStatus.ACTIVE,
      },
    });
    await expect(
      service.resetPassword(
        { token: 'expired-token', newPassword: 'NewPassword99' },
        now,
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
