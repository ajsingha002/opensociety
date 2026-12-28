import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BookingStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SAFE_USER_SELECT } from '../users/users.service';
import { hhmmToMinutes } from '../common/time.utils';
import {
  AdminUsersQueryDto,
  CreateAmenityBlockageDto,
  CreateAmenityDto,
  CreateAmenityQuotaDto,
  UpdateAmenityConfigDto,
  UpdateAmenityDto,
} from './dto/amenity.dto';

@Injectable()
export class AdminService {
  constructor(private prisma: PrismaService) {}

  private validateTimeRange(
    startTime: string,
    endTime: string,
    label: string,
  ): void {
    const startMin = hhmmToMinutes(startTime);
    const rawEndMin = hhmmToMinutes(endTime);
    const endMin = rawEndMin === 0 && startMin > 0 ? 1440 : rawEndMin;
    if (startMin >= endMin) {
      throw new BadRequestException(
        `${label} start time must be earlier than end time.`,
      );
    }
  }

  private validateBlockage(dto: CreateAmenityBlockageDto): void {
    if (
      dto.dayOfWeek !== undefined &&
      dto.dayOfWeek !== null &&
      dto.specificDate !== undefined &&
      dto.specificDate !== null
    ) {
      throw new BadRequestException(
        'Provide either dayOfWeek (weekly), specificDate (one-off), or neither (daily) — not both.',
      );
    }
    this.validateTimeRange(dto.startTime, dto.endTime, 'Blockage');
  }

  async getAllAmenities() {
    const now = new Date();
    const amenities = await this.prisma.amenity.findMany({
      include: {
        config: true,
        quotas: true,
        blockages: true,
        _count: {
          select: {
            bookings: {
              where: {
                status: {
                  in: [BookingStatus.CONFIRMED, BookingStatus.PENDING],
                },
                startTime: { gte: now },
              },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return amenities.map(({ _count, ...amenity }) => ({
      ...amenity,
      upcomingBookingsCount: _count.bookings,
    }));
  }

  async createAmenity(dto: CreateAmenityDto) {
    const operationalStart = dto.config?.operationalStart ?? '07:00';
    const operationalEnd = dto.config?.operationalEnd ?? '21:00';
    this.validateTimeRange(operationalStart, operationalEnd, 'Operational');

    for (const blockage of dto.blockages ?? []) {
      this.validateBlockage(blockage);
    }

    try {
      return await this.prisma.amenity.create({
        data: {
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          location: dto.location?.trim() || null,
          capacity: dto.capacity ?? 1,
          config: {
            create: {
              slotDuration: dto.config?.slotDuration ?? 30,
              operationalStart,
              operationalEnd,
              openWindowDays: dto.config?.openWindowDays ?? 1,
              openWindowTime: dto.config?.openWindowTime ?? '19:00',
              penaltyHours: dto.config?.penaltyHours ?? 1,
              penaltyDays: dto.config?.penaltyDays ?? 2,
              weekendPenaltyDays: dto.config?.weekendPenaltyDays ?? 14,
            },
          },
          quotas: {
            create: (dto.quotas ?? []).map((q) => ({
              limit: q.limit,
              period: q.period,
            })),
          },
          blockages: {
            create: (dto.blockages ?? []).map((b) => ({
              dayOfWeek: b.dayOfWeek ?? null,
              specificDate: b.specificDate ? new Date(b.specificDate) : null,
              startTime: b.startTime,
              endTime: b.endTime,
              reason: b.reason?.trim() || null,
            })),
          },
        },
        include: { config: true, quotas: true, blockages: true },
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        throw new BadRequestException(
          'An amenity with this name already exists.',
        );
      }
      throw error;
    }
  }

  async updateAmenity(id: string, dto: UpdateAmenityDto) {
    const existing = await this.prisma.amenity.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Amenity not found.');

    try {
      return await this.prisma.amenity.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description?.trim() || null }
            : {}),
          ...(dto.location !== undefined
            ? { location: dto.location?.trim() || null }
            : {}),
          ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
        },
        include: { config: true, quotas: true, blockages: true },
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        throw new BadRequestException(
          'An amenity with this name already exists.',
        );
      }
      throw error;
    }
  }

  async deleteAmenity(id: string, force = false) {
    const existing = await this.prisma.amenity.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Amenity not found.');

    const upcomingCount = await this.prisma.booking.count({
      where: {
        amenityId: id,
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.PENDING] },
        startTime: { gte: new Date() },
      },
    });

    if (upcomingCount > 0 && !force) {
      throw new ConflictException({
        message: `This amenity has ${upcomingCount} upcoming booking(s). Confirm force deletion to remove it and its bookings.`,
        upcomingBookingsCount: upcomingCount,
      });
    }

    await this.prisma.amenity.delete({ where: { id } });
    return { deleted: true, id, removedUpcomingBookings: upcomingCount };
  }

  async updateConfig(amenityId: string, dto: UpdateAmenityConfigDto) {
    const amenity = await this.prisma.amenity.findUnique({
      where: { id: amenityId },
      include: { config: true },
    });
    if (!amenity) throw new NotFoundException('Amenity not found.');

    const nextStart =
      dto.operationalStart ?? amenity.config?.operationalStart ?? '07:00';
    const nextEnd =
      dto.operationalEnd ?? amenity.config?.operationalEnd ?? '21:00';
    this.validateTimeRange(nextStart, nextEnd, 'Operational');

    return this.prisma.amenityConfig.upsert({
      where: { amenityId },
      update: dto,
      create: {
        amenityId,
        slotDuration: dto.slotDuration ?? 30,
        operationalStart: nextStart,
        operationalEnd: nextEnd,
        openWindowDays: dto.openWindowDays ?? 1,
        openWindowTime: dto.openWindowTime ?? '19:00',
        penaltyHours: dto.penaltyHours ?? 1,
        penaltyDays: dto.penaltyDays ?? 2,
        weekendPenaltyDays: dto.weekendPenaltyDays ?? 14,
      },
    });
  }

  async addQuota(amenityId: string, dto: CreateAmenityQuotaDto) {
    const amenity = await this.prisma.amenity.findUnique({
      where: { id: amenityId },
    });
    if (!amenity) throw new NotFoundException('Amenity not found.');

    return this.prisma.amenityQuota.create({
      data: { amenityId, limit: dto.limit, period: dto.period },
    });
  }

  async removeQuota(amenityId: string, quotaId: string) {
    const quota = await this.prisma.amenityQuota.findFirst({
      where: { id: quotaId, amenityId },
    });
    if (!quota) throw new NotFoundException('Quota rule not found.');
    await this.prisma.amenityQuota.delete({ where: { id: quotaId } });
    return { deleted: true, id: quotaId };
  }

  async addBlockage(amenityId: string, dto: CreateAmenityBlockageDto) {
    const amenity = await this.prisma.amenity.findUnique({
      where: { id: amenityId },
    });
    if (!amenity) throw new NotFoundException('Amenity not found.');

    this.validateBlockage(dto);

    return this.prisma.amenityBlockage.create({
      data: {
        amenityId,
        dayOfWeek: dto.dayOfWeek ?? null,
        specificDate: dto.specificDate ? new Date(dto.specificDate) : null,
        startTime: dto.startTime,
        endTime: dto.endTime,
        reason: dto.reason?.trim() || null,
      },
    });
  }

  async removeBlockage(amenityId: string, blockageId: string) {
    const blockage = await this.prisma.amenityBlockage.findFirst({
      where: { id: blockageId, amenityId },
    });
    if (!blockage)
      throw new NotFoundException('Maintenance blockage not found.');
    await this.prisma.amenityBlockage.delete({ where: { id: blockageId } });
    return { deleted: true, id: blockageId };
  }

  async listUsers(query: AdminUsersQueryDto) {
    const users = await this.prisma.amenityUser.findMany({
      where: query.role ? { role: query.role } : undefined,
      select: SAFE_USER_SELECT,
      orderBy: [{ role: 'desc' }, { wing: 'asc' }, { flatNumber: 'asc' }],
    });

    const term = query.search?.trim().toLowerCase();
    if (!term) return users;

    return users.filter((u) => {
      const fullName = `${u.firstName} ${u.lastName}`.toLowerCase();
      const wingFlat = `${u.wing}-${u.flatNumber}`.toLowerCase();
      return (
        fullName.includes(term) ||
        u.username.toLowerCase().includes(term) ||
        u.email.toLowerCase().includes(term) ||
        u.phoneNumber.toLowerCase().includes(term) ||
        wingFlat.includes(term) ||
        String(u.flatNumber).includes(term)
      );
    });
  }

  async updateUserRole(targetUserId: string, newRole: UserRole) {
    const target = await this.prisma.amenityUser.findUnique({
      where: { id: targetUserId },
    });
    if (!target) throw new NotFoundException('User not found.');

    if (
      target.role === UserRole.SUPER_ADMIN &&
      newRole !== UserRole.SUPER_ADMIN
    ) {
      const superAdminCount = await this.prisma.amenityUser.count({
        where: { role: UserRole.SUPER_ADMIN },
      });
      if (superAdminCount <= 1) {
        throw new BadRequestException(
          'Cannot demote the last Super Admin. Promote another Super Admin first.',
        );
      }
    }

    return this.prisma.amenityUser.update({
      where: { id: targetUserId },
      data: { role: newRole },
      select: SAFE_USER_SELECT,
    });
  }

  async unblockUser(targetUserId: string) {
    const target = await this.prisma.amenityUser.findUnique({
      where: { id: targetUserId },
    });
    if (!target) throw new NotFoundException('User not found.');

    return this.prisma.amenityUser.update({
      where: { id: targetUserId },
      data: { blockedUntil: null },
      select: SAFE_USER_SELECT,
    });
  }
}
