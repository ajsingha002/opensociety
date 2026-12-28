import {
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AccountStatus, BookingStatus, UserRole } from '@prisma/client';

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class BookSlotDto {
  @IsISO8601()
  startTime: string;
}

export class BookedSlotsQueryDto {
  @Matches(DATE_KEY_REGEX, { message: 'date must be in YYYY-MM-DD format' })
  date: string;
}

export class UpdateAmenityConfigDto {
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(240)
  @Type(() => Number)
  slotDuration?: number;

  @IsOptional()
  @Matches(HHMM_REGEX, { message: 'operationalStart must be in HH:mm format' })
  operationalStart?: string;

  @IsOptional()
  @Matches(HHMM_REGEX, { message: 'operationalEnd must be in HH:mm format' })
  operationalEnd?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  @Type(() => Number)
  openWindowDays?: number;

  @IsOptional()
  @Matches(HHMM_REGEX, { message: 'openWindowTime must be in HH:mm format' })
  openWindowTime?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(72)
  @Type(() => Number)
  penaltyHours?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  @Type(() => Number)
  penaltyDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  @Type(() => Number)
  weekendPenaltyDays?: number;
}

export class CreateAmenityQuotaDto {
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit: number;

  @IsIn(['DAY', 'WEEK', 'MONTH'])
  period: 'DAY' | 'WEEK' | 'MONTH';
}

export class CreateAmenityBlockageDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  @Type(() => Number)
  dayOfWeek?: number | null;

  @IsOptional()
  @IsISO8601()
  specificDate?: string | null;

  @Matches(HHMM_REGEX, { message: 'startTime must be in HH:mm format' })
  startTime: string;

  @Matches(HHMM_REGEX, { message: 'endTime must be in HH:mm format' })
  endTime: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class CreateAmenityDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  @Type(() => Number)
  capacity?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateAmenityConfigDto)
  config?: UpdateAmenityConfigDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateAmenityQuotaDto)
  quotas?: CreateAmenityQuotaDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateAmenityBlockageDto)
  blockages?: CreateAmenityBlockageDto[];
}

export class UpdateAmenityDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  @Type(() => Number)
  capacity?: number;
}

export class AdminBookingsQueryDto {
  @IsOptional()
  @Matches(DATE_KEY_REGEX, { message: 'date must be in YYYY-MM-DD format' })
  date?: string;

  @IsOptional()
  @IsString()
  amenityId?: string;

  @IsOptional()
  @IsEnum(BookingStatus)
  status?: BookingStatus;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class AdminUsersQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @IsOptional()
  @IsEnum(AccountStatus)
  status?: AccountStatus;
}

export class UpdateUserRoleDto {
  @IsEnum(UserRole)
  role: UserRole;
}

export class UpdateUserStatusDto {
  @IsIn([
    AccountStatus.ACTIVE,
    AccountStatus.DEACTIVATED,
    AccountStatus.REJECTED,
  ])
  status: AccountStatus;

  @IsOptional()
  @IsString()
  @MaxLength(250)
  reason?: string;
}
