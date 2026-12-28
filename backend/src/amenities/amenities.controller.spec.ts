import { Test, TestingModule } from '@nestjs/testing';
import { AmenitiesController } from './amenities.controller';
import { AmenitiesService } from './amenities.service';

describe('AmenitiesController', () => {
  let controller: AmenitiesController;
  let amenitiesService: { cancelBooking: jest.Mock; getBookedSlots: jest.Mock };

  beforeEach(async () => {
    amenitiesService = {
      cancelBooking: jest.fn().mockResolvedValue({ status: 'CANCELLED' }),
      getBookedSlots: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AmenitiesController],
      providers: [{ provide: AmenitiesService, useValue: amenitiesService }],
    }).compile();

    controller = module.get<AmenitiesController>(AmenitiesController);
  });

  it('passes authenticated user ID to cancelBooking for ownership enforcement', async () => {
    await controller.cancel('bk-1', {
      user: { sub: 'u-123', username: 'argha' },
    });
    expect(amenitiesService.cancelBooking).toHaveBeenCalledWith(
      'bk-1',
      'u-123',
    );
  });
});
