import { Test, TestingModule } from '@nestjs/testing';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

describe('UsersController', () => {
  let controller: UsersController;
  let usersService: { getProfile: jest.Mock };

  beforeEach(async () => {
    usersService = { getProfile: jest.fn().mockResolvedValue({ id: 'u1' }) };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [{ provide: UsersService, useValue: usersService }],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('returns profile for authenticated user via /users/me', async () => {
    await controller.getProfile({ user: { sub: 'u1' } });
    expect(usersService.getProfile).toHaveBeenCalledWith('u1');
  });
});
