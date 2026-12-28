import {
  AccountStatus,
  PrismaClient,
  ResidenceStatus,
  UserRole,
  Wing,
} from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import * as bcrypt from 'bcryptjs';
import * as dotenv from 'dotenv';

dotenv.config();

const connectionString = `${process.env.DATABASE_URL}`;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('--- Starting Standalone Seed (Postgres Adapter) ---');

  console.log('Cleaning database...');
  await prisma.passwordResetToken.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.amenityBlockage.deleteMany();
  await prisma.amenityQuota.deleteMany();
  await prisma.amenityConfig.deleteMany();
  await prisma.amenity.deleteMany();
  await prisma.amenityUser.deleteMany();

  console.log('Seeding amenities...');
  const amenitiesData = [
    {
      name: 'Badminton Court',
      description: 'Indoor wooden flooring court with LED floodlights',
      location: 'Clubhouse Level 1',
      capacity: 1,
      config: {
        slotDuration: 30,
        operationalStart: '06:00',
        operationalEnd: '22:00',
        openWindowDays: 1,
        openWindowTime: '19:00',
        penaltyHours: 4,
        penaltyDays: 1,
        weekendPenaltyDays: 2,
      },
      quotas: [
        { period: 'DAY', limit: 1 },
        { period: 'WEEK', limit: 4 },
      ],
    },
    {
      name: 'Gymnasium',
      description: 'Fully equipped strength and cardio zone',
      location: 'Clubhouse Level 2',
      capacity: 10,
      config: {
        slotDuration: 60,
        operationalStart: '06:00',
        operationalEnd: '22:00',
        openWindowDays: 7,
        openWindowTime: '00:00',
        penaltyHours: 1,
        penaltyDays: 1,
        weekendPenaltyDays: 1,
      },
      quotas: [{ period: 'DAY', limit: 1 }],
    },
    {
      name: 'Swimming Pool',
      description: '25m lap pool with lifeguard on duty',
      location: 'Central Courtyard',
      capacity: 8,
      config: {
        slotDuration: 60,
        operationalStart: '06:00',
        operationalEnd: '21:00',
        openWindowDays: 1,
        openWindowTime: '18:00',
        penaltyHours: 2,
        penaltyDays: 1,
        weekendPenaltyDays: 2,
      },
      blockages: [
        {
          reason: 'Daily Cleaning & Filtration',
          startTime: '13:00',
          endTime: '15:00',
          dayOfWeek: null,
        },
      ],
    },
  ];

  for (const item of amenitiesData) {
    await prisma.amenity.create({
      data: {
        name: item.name,
        description: item.description,
        location: item.location,
        capacity: item.capacity,
        config: { create: item.config },
        quotas: { create: item.quotas || [] },
        blockages: { create: item.blockages || [] },
      },
    });
  }

  console.log(
    'Creating seed accounts (Super Admin, Booking Admin, Resident, Pending Resident)...',
  );
  const defaultPassword = bcrypt.hashSync('Password123', 10);
  const now = new Date();

  await prisma.amenityUser.createMany({
    data: [
      {
        id: 'seed-super-admin-1',
        username: 'argha_superadmin',
        firstName: 'Arghajyoti',
        lastName: 'Singha',
        dob: new Date('1995-01-01'),
        residenceStatus: ResidenceStatus.RESIDING_OWNER,
        wing: Wing.A,
        flatNumber: 402,
        email: 'superadmin@easterngroves.local',
        phoneNumber: '9876543210',
        password: defaultPassword,
        role: UserRole.SUPER_ADMIN,
        accountStatus: AccountStatus.ACTIVE,
        approvedAt: now,
      },
      {
        id: 'seed-booking-admin-1',
        username: 'argha_admin',
        firstName: 'Clubhouse',
        lastName: 'Manager',
        dob: new Date('1992-05-15'),
        residenceStatus: ResidenceStatus.RESIDING_OWNER,
        wing: Wing.B,
        flatNumber: 101,
        email: 'bookings.admin@easterngroves.local',
        phoneNumber: '9876543211',
        password: defaultPassword,
        role: UserRole.BOOKING_ADMIN,
        accountStatus: AccountStatus.ACTIVE,
        approvedBy: 'seed-super-admin-1',
        approvedAt: now,
      },
      {
        id: 'test-user-id-123',
        username: 'argha_maker',
        firstName: 'Arghajyoti',
        lastName: 'Resident',
        dob: new Date('1995-01-01'),
        residenceStatus: ResidenceStatus.RESIDING_OWNER,
        wing: Wing.A,
        flatNumber: 402,
        email: 'argha.dev@example.com',
        phoneNumber: '9876543212',
        password: defaultPassword,
        role: UserRole.RESIDENT,
        accountStatus: AccountStatus.ACTIVE,
        approvedBy: 'seed-super-admin-1',
        approvedAt: now,
      },
      {
        id: 'seed-pending-user-1',
        username: 'new_resident_c304',
        firstName: 'Kavya',
        lastName: 'Sharma',
        dob: new Date('1996-08-20'),
        residenceStatus: ResidenceStatus.TENANT,
        wing: Wing.C,
        flatNumber: 304,
        email: 'kavya.c304@example.com',
        phoneNumber: '9876543213',
        password: defaultPassword,
        role: UserRole.RESIDENT,
        accountStatus: AccountStatus.PENDING_APPROVAL,
      },
    ],
  });

  console.log('--- Seed Completed Successfully ---');
}

main()
  .catch((e) => {
    console.error('Seed execution failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
    console.log('Database connections closed.');
  });
