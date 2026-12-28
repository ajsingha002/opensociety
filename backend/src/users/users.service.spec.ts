import { UserRole, ResidenceStatus, Wing } from '@prisma/client';
import { UsersService } from './users.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';

describe('UsersService', () => {
  let service: UsersService;
  let prisma: {
    amenityUser: {
      findFirst: jest.Mock;
      create: jest.Mock;
      findUnique: jest.Mock;
    };
  };
  let authService: { generateToken: jest.Mock };

  beforeEach(() => {
    prisma = {
      amenityUser: {
        findFirst: jest.fn(),
        create: jest.fn(),
        findUnique: jest.fn(),
      },
    };
    authService = {
      generateToken: jest.fn().mockResolvedValue({ access_token: 'jwt-token' }),
    };
    service = new UsersService(
      prisma as unknown as PrismaService,
      authService as unknown as AuthService,
    );
  });

  it('registers users with role=RESIDENT and strips password hash from the returned object', async () => {
    prisma.amenityUser.findFirst.mockResolvedValue(null);
    prisma.amenityUser.create.mockImplementation(({ data }) =>
      Promise.resolve({
        id: 'u1',
        ...data,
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

    expect(result.role).toBe(UserRole.RESIDENT);
    expect(result.email).toBe('asha@example.com');
    expect('password' in result).toBe(false);
  });
});
