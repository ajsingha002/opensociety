import { Module } from '@nestjs/common';
import { AmenitiesService } from './amenities.service';
import { AdminService } from './admin.service';
import { AmenitiesController } from './amenities.controller';
import { AdminController } from './admin.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  providers: [AmenitiesService, AdminService],
  controllers: [AmenitiesController, AdminController],
})
export class AmenitiesModule {}
