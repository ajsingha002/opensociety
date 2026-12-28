import {
  Controller,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Get,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { AmenitiesService } from './amenities.service';
import { AdminService } from './admin.service';
import {
  AdminBookingsQueryDto,
  AdminUsersQueryDto,
  CreateAmenityBlockageDto,
  CreateAmenityDto,
  CreateAmenityQuotaDto,
  UpdateAmenityConfigDto,
  UpdateAmenityDto,
  UpdateUserRoleDto,
  UpdateUserStatusDto,
} from './dto/amenity.dto';

interface AuthenticatedRequest {
  user: { sub: string; role: UserRole };
}

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminController {
  constructor(
    private amenitiesService: AmenitiesService,
    private adminService: AdminService,
  ) {}

  // ---- Tier 1: Booking & No-Show Management (BOOKING_ADMIN + SUPER_ADMIN) ----

  @Roles(UserRole.BOOKING_ADMIN, UserRole.SUPER_ADMIN)
  @Get('bookings')
  getBookings(@Query() query: AdminBookingsQueryDto) {
    return this.amenitiesService.findAdminBookings(query);
  }

  @Roles(UserRole.BOOKING_ADMIN, UserRole.SUPER_ADMIN)
  @Patch('bookings/:id/no-show')
  markBookingAsNoShow(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.amenitiesService.markBookingAsNoShow(id, req.user.sub);
  }

  @Roles(UserRole.BOOKING_ADMIN, UserRole.SUPER_ADMIN)
  @Delete('bookings/:id')
  cancelBookingAsAdmin(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.amenitiesService.cancelBooking(id, req.user.sub, {
      asAdmin: true,
    });
  }

  // ---- Tier 1: User Directory, Approval & Activation (BOOKING_ADMIN + SUPER_ADMIN) ----

  @Roles(UserRole.BOOKING_ADMIN, UserRole.SUPER_ADMIN)
  @Get('users')
  listUsers(@Query() query: AdminUsersQueryDto) {
    return this.adminService.listUsers(query);
  }

  @Roles(UserRole.BOOKING_ADMIN, UserRole.SUPER_ADMIN)
  @Get('users/:id')
  getUserDetails(@Param('id') id: string) {
    return this.adminService.getUserDetails(id);
  }

  @Roles(UserRole.BOOKING_ADMIN, UserRole.SUPER_ADMIN)
  @Patch('users/:id/status')
  updateUserStatus(
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.adminService.updateUserStatus(id, dto, req.user);
  }

  // ---- Tier 2: Super Admin Only — Full Amenity & Rule Management ----

  @Roles(UserRole.SUPER_ADMIN)
  @Get('amenities')
  getAllAmenities() {
    return this.adminService.getAllAmenities();
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('amenities')
  createAmenity(@Body() dto: CreateAmenityDto) {
    return this.adminService.createAmenity(dto);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('amenities/:id')
  updateAmenity(@Param('id') id: string, @Body() dto: UpdateAmenityDto) {
    return this.adminService.updateAmenity(id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('amenities/:id')
  deleteAmenity(@Param('id') id: string, @Query('force') force?: string) {
    return this.adminService.deleteAmenity(id, force === 'true');
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('amenities/:id/config')
  updateConfig(@Param('id') id: string, @Body() dto: UpdateAmenityConfigDto) {
    return this.adminService.updateConfig(id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('amenities/:id/quota')
  addQuota(@Param('id') id: string, @Body() dto: CreateAmenityQuotaDto) {
    return this.adminService.addQuota(id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('amenities/:id/quota/:quotaId')
  removeQuota(@Param('id') id: string, @Param('quotaId') quotaId: string) {
    return this.adminService.removeQuota(id, quotaId);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('amenities/:id/blockage')
  addBlockage(@Param('id') id: string, @Body() dto: CreateAmenityBlockageDto) {
    return this.adminService.addBlockage(id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Delete('amenities/:id/blockage/:blockageId')
  removeBlockage(
    @Param('id') id: string,
    @Param('blockageId') blockageId: string,
  ) {
    return this.adminService.removeBlockage(id, blockageId);
  }

  // ---- Tier 2: Super Admin Only — Role Assignment & Manual Unblock ----

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('users/:id/role')
  updateUserRole(@Param('id') id: string, @Body() dto: UpdateUserRoleDto) {
    return this.adminService.updateUserRole(id, dto.role);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Patch('users/:id/unblock')
  unblockUser(@Param('id') id: string) {
    return this.adminService.unblockUser(id);
  }
}
