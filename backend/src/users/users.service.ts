import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { AccountStatus, AmenityUser, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { MailService } from '../mail/mail.service';
import { CreateUserDto } from './dto/create-user.dto';
import { LoginDto } from './dto/login-user.dto';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/password-reset.dto';

export type SafeUser = Omit<AmenityUser, 'password'>;

export const PASSWORD_RESET_EXPIRY_MINUTES = 30;

export const SAFE_USER_SELECT = {
  id: true,
  username: true,
  firstName: true,
  middleName: true,
  lastName: true,
  dob: true,
  residenceStatus: true,
  wing: true,
  flatNumber: true,
  email: true,
  phoneNumber: true,
  role: true,
  accountStatus: true,
  approvedBy: true,
  approvedAt: true,
  statusReason: true,
  blockedUntil: true,
  createdAt: true,
  updatedAt: true,
} as const;

export function hashResetToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private authService: AuthService,
    private mailService: MailService,
  ) {}

  private sanitizeUser(user: AmenityUser): SafeUser {
    const { password: _password, ...safe } = user;
    void _password;
    return safe;
  }

  async register(
    dto: CreateUserDto,
  ): Promise<{ user: SafeUser; message: string }> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const normalizedUsername = dto.username.trim();
    const normalizedPhone = dto.phoneNumber.trim();

    const existingUser = await this.prisma.amenityUser.findFirst({
      where: {
        OR: [
          { email: normalizedEmail },
          { username: normalizedUsername },
          { phoneNumber: normalizedPhone },
        ],
      },
    });

    if (existingUser) {
      if (existingUser.username === normalizedUsername) {
        throw new BadRequestException(
          'An account with this username already exists',
        );
      }
      if (existingUser.email === normalizedEmail) {
        throw new BadRequestException(
          'An account with this email already exists',
        );
      }
      if (existingUser.phoneNumber === normalizedPhone) {
        throw new BadRequestException(
          'An account with this phone number already exists',
        );
      }
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    try {
      const created = await this.prisma.amenityUser.create({
        data: {
          username: normalizedUsername,
          firstName: dto.firstName.trim(),
          middleName: dto.middleName?.trim() || null,
          lastName: dto.lastName.trim(),
          dob: new Date(dto.dob),
          residenceStatus: dto.residenceStatus,
          wing: dto.wing,
          flatNumber: Number(dto.flatNumber),
          email: normalizedEmail,
          phoneNumber: normalizedPhone,
          password: hashedPassword,
          role: UserRole.RESIDENT,
          accountStatus: AccountStatus.PENDING_APPROVAL,
        },
      });

      await this.mailService.sendRegistrationPending(
        created.email,
        created.firstName,
        created.username,
      );

      return {
        user: this.sanitizeUser(created),
        message:
          'Registration submitted. Your account is pending approval by society management.',
      };
    } catch (error: any) {
      if (error?.code === 'P2002') {
        const field =
          error.meta?.cause?.constraint?.fields?.[0]?.replace(/"/g, '') ||
          error.meta?.target?.[0];
        const fieldMessages: Record<string, string> = {
          phoneNumber: 'An account with this phone number already exists',
          email: 'An account with this email already exists',
          username: 'An account with this username already exists',
        };
        throw new BadRequestException(
          fieldMessages[field] ??
            'An account with these details already exists',
        );
      }
      throw error;
    }
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.amenityUser.findFirst({
      where: { username: dto.username.trim() },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid username or password');
    }

    const isPasswordValid = await bcrypt.compare(dto.password, user.password);

    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid username or password');
    }

    if (user.accountStatus === AccountStatus.PENDING_APPROVAL) {
      throw new ForbiddenException(
        'Your account is pending approval by society management. You will be notified by email once approved.',
      );
    }

    if (user.accountStatus === AccountStatus.DEACTIVATED) {
      throw new ForbiddenException(
        'Your account has been deactivated. Please contact society management.',
      );
    }

    if (user.accountStatus === AccountStatus.REJECTED) {
      throw new ForbiddenException(
        'Your registration request was not approved. Please contact society management.',
      );
    }

    const tokenData = await this.authService.generateToken(user);

    return {
      ...tokenData,
      user: this.sanitizeUser(user),
    };
  }

  async requestPasswordReset(
    dto: ForgotPasswordDto,
    now = new Date(),
  ): Promise<{ message: string }> {
    const genericMessage =
      'If an active account matches that email, a password reset link has been sent.';
    const email = dto.email.trim().toLowerCase();

    const user = await this.prisma.amenityUser.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        firstName: true,
        accountStatus: true,
      },
    });

    if (!user || user.accountStatus !== AccountStatus.ACTIVE) {
      return { message: genericMessage };
    }

    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = new Date(
      now.getTime() + PASSWORD_RESET_EXPIRY_MINUTES * 60_000,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });

      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });
    });

    await this.mailService.sendPasswordReset(
      user.email,
      user.firstName,
      rawToken,
      PASSWORD_RESET_EXPIRY_MINUTES,
    );

    return { message: genericMessage };
  }

  async validateResetToken(
    rawToken: string,
    now = new Date(),
  ): Promise<{ valid: boolean }> {
    const trimmed = rawToken?.trim();
    if (!trimmed) {
      return { valid: false };
    }

    const tokenHash = hashResetToken(trimmed);
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: {
        user: { select: { accountStatus: true } },
      },
    });

    const valid = Boolean(
      record &&
      record.usedAt === null &&
      record.expiresAt > now &&
      record.user.accountStatus === AccountStatus.ACTIVE,
    );
    return { valid };
  }

  async resetPassword(
    dto: ResetPasswordDto,
    now = new Date(),
  ): Promise<{ message: string }> {
    const tokenHash = hashResetToken(dto.token.trim());

    const updatedUser = await this.prisma.$transaction(async (tx) => {
      const record = await tx.passwordResetToken.findUnique({
        where: { tokenHash },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              accountStatus: true,
            },
          },
        },
      });

      if (
        !record ||
        record.usedAt !== null ||
        record.expiresAt <= now ||
        record.user.accountStatus !== AccountStatus.ACTIVE
      ) {
        throw new BadRequestException(
          'This password reset link is invalid or has expired.',
        );
      }

      const hashedPassword = await bcrypt.hash(dto.newPassword, 10);

      await tx.amenityUser.update({
        where: { id: record.userId },
        data: { password: hashedPassword },
      });

      await tx.passwordResetToken.updateMany({
        where: { userId: record.userId, usedAt: null },
        data: { usedAt: now },
      });

      return record.user;
    });

    await this.mailService.sendPasswordChanged(
      updatedUser.email,
      updatedUser.firstName,
    );

    return {
      message:
        'Your password has been reset. You can now sign in with your new password.',
    };
  }

  async getProfile(userId: string): Promise<SafeUser> {
    const user = await this.prisma.amenityUser.findUnique({
      where: { id: userId },
      select: SAFE_USER_SELECT,
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async updateProfile(
    userId: string,
    dto: Partial<CreateUserDto>,
  ): Promise<SafeUser> {
    const user = await this.prisma.amenityUser.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new BadRequestException('User not found');
    }

    const updateData: Partial<AmenityUser> = {};
    if (dto.firstName !== undefined)
      updateData.firstName = dto.firstName.trim();
    if (dto.middleName !== undefined)
      updateData.middleName = dto.middleName?.trim() || null;
    if (dto.lastName !== undefined) updateData.lastName = dto.lastName.trim();
    if (dto.email !== undefined)
      updateData.email = dto.email.trim().toLowerCase();
    if (dto.phoneNumber !== undefined)
      updateData.phoneNumber = dto.phoneNumber.trim();
    if (dto.residenceStatus !== undefined)
      updateData.residenceStatus = dto.residenceStatus;
    if (dto.wing !== undefined) updateData.wing = dto.wing;
    if (dto.flatNumber !== undefined)
      updateData.flatNumber = Number(dto.flatNumber);
    if (dto.dob !== undefined) updateData.dob = new Date(dto.dob);
    if (dto.password) {
      updateData.password = await bcrypt.hash(dto.password, 10);
    }

    const updated = await this.prisma.amenityUser.update({
      where: { id: userId },
      data: updateData,
    });
    return this.sanitizeUser(updated);
  }

  async findOne(id: string): Promise<SafeUser | null> {
    return this.prisma.amenityUser.findUnique({
      where: { id },
      select: SAFE_USER_SELECT,
    });
  }
}
