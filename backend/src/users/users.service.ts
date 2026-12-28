import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { LoginDto } from './dto/login-user.dto';
import * as bcrypt from 'bcryptjs';
import { AuthService } from '../auth/auth.service';
import { AmenityUser, UserRole } from '@prisma/client';

export type SafeUser = Omit<AmenityUser, 'password'>;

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
  blockedUntil: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private authService: AuthService,
  ) {}

  private sanitizeUser(user: AmenityUser): SafeUser {
    const { password: _password, ...safe } = user;
    void _password;
    return safe;
  }

  async register(dto: CreateUserDto): Promise<SafeUser> {
    const existingUser = await this.prisma.amenityUser.findFirst({
      where: {
        OR: [
          { email: dto.email },
          { username: dto.username },
          { phoneNumber: dto.phoneNumber },
        ],
      },
    });

    if (existingUser) {
      if (existingUser.username === dto.username) {
        throw new BadRequestException(
          'An account with this username already exists',
        );
      }
      if (existingUser.email === dto.email) {
        throw new BadRequestException(
          'An account with this email already exists',
        );
      }
      if (existingUser.phoneNumber === dto.phoneNumber) {
        throw new BadRequestException(
          'An account with this phone number already exists',
        );
      }
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    try {
      const created = await this.prisma.amenityUser.create({
        data: {
          username: dto.username.trim(),
          firstName: dto.firstName.trim(),
          middleName: dto.middleName?.trim() || null,
          lastName: dto.lastName.trim(),
          dob: new Date(dto.dob),
          residenceStatus: dto.residenceStatus,
          wing: dto.wing,
          flatNumber: Number(dto.flatNumber),
          email: dto.email.trim().toLowerCase(),
          phoneNumber: dto.phoneNumber.trim(),
          password: hashedPassword,
          role: UserRole.RESIDENT,
        },
      });
      return this.sanitizeUser(created);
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

    const tokenData = await this.authService.generateToken(user);

    return {
      ...tokenData,
      user: this.sanitizeUser(user),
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
