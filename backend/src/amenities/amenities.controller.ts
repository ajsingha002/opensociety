import {
  Controller,
  Post,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  Delete,
  Get,
} from '@nestjs/common';
import { AmenitiesService } from './amenities.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BookedSlotsQueryDto, BookSlotDto } from './dto/amenity.dto';

interface AuthenticatedRequest {
  user: {
    sub: string;
    username: string;
  };
}

@Controller('amenities')
export class AmenitiesController {
  constructor(private amenitiesService: AmenitiesService) {}

  @Get()
  async findAll() {
    return this.amenitiesService.findAll();
  }

  @UseGuards(JwtAuthGuard)
  @Get('my-bookings')
  async getMyBookings(@Req() req: AuthenticatedRequest) {
    return this.amenitiesService.findUserBookings(req.user.sub);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.amenitiesService.findOne(id);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/booked-slots')
  async getBookedSlots(
    @Param('id') id: string,
    @Query() query: BookedSlotsQueryDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.amenitiesService.getBookedSlots(id, query.date, req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/book')
  async book(
    @Param('id') id: string,
    @Body() dto: BookSlotDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.amenitiesService.createBooking(
      req.user.sub,
      id,
      new Date(dto.startTime),
    );
  }

  @UseGuards(JwtAuthGuard)
  @Delete('booking/:id')
  async cancel(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.amenitiesService.cancelBooking(id, req.user.sub);
  }
}
