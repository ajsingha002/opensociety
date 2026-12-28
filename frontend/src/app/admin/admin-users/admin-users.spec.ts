import { TestBed } from '@angular/core/testing';
import { signal, computed } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { AdminUsersComponent } from './admin-users';
import { AdminService } from '../admin.service';
import { AuthService } from '../../services/auth.service';
import { AdminUserListItem, UserProfile } from '../../core/models/society.models';

describe('AdminUsersComponent', () => {
  const bookingAdminMe: UserProfile = {
    id: 'ba-1',
    username: 'club_mgr',
    firstName: 'Clubhouse',
    lastName: 'Manager',
    residenceStatus: 'RESIDING_OWNER',
    wing: 'B',
    flatNumber: 101,
    role: 'BOOKING_ADMIN',
    accountStatus: 'ACTIVE',
  };

  const sampleUsers: AdminUserListItem[] = [
    {
      id: 'res-pending',
      username: 'kavya_c304',
      firstName: 'Kavya',
      lastName: 'Sharma',
      residenceStatus: 'TENANT',
      wing: 'C',
      flatNumber: 304,
      email: 'kavya@example.com',
      phoneNumber: '9876543213',
      role: 'RESIDENT',
      accountStatus: 'PENDING_APPROVAL',
      totalBookings: 0,
      noShowCount: 0,
    },
    {
      id: 'super-1',
      username: 'argha_superadmin',
      firstName: 'Arghajyoti',
      lastName: 'Singha',
      residenceStatus: 'RESIDING_OWNER',
      wing: 'A',
      flatNumber: 402,
      email: 'super@example.com',
      phoneNumber: '9876543210',
      role: 'SUPER_ADMIN',
      accountStatus: 'ACTIVE',
      totalBookings: 5,
      noShowCount: 0,
    },
  ];

  beforeEach(async () => {
    const userSig = signal<UserProfile | null>(bookingAdminMe);
    await TestBed.configureTestingModule({
      imports: [AdminUsersComponent],
      providers: [
        provideHttpClient(),
        {
          provide: AuthService,
          useValue: {
            currentUser: userSig.asReadonly(),
            isSuperAdmin: computed(() => userSig()?.role === 'SUPER_ADMIN'),
            isAdmin: computed(() => true),
          },
        },
        {
          provide: AdminService,
          useValue: {
            listUsers: () => of(sampleUsers),
            updateUserStatus: () => of({ ...sampleUsers[0], accountStatus: 'ACTIVE' }),
          },
        },
      ],
    }).compileComponents();
  });

  it('tracks pending approval counts and allows BOOKING_ADMIN to manage RESIDENT status but not SUPER_ADMIN', () => {
    const fixture = TestBed.createComponent(AdminUsersComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    expect(cmp.statusCounts().pending).toBe(1);
    expect(cmp.canManageAccountStatus(sampleUsers[0])).toBe(true); // RESIDENT
    expect(cmp.canManageAccountStatus(sampleUsers[1])).toBe(false); // SUPER_ADMIN

    cmp.searchTerm.set('C-304');
    expect(cmp.filteredUsers().length).toBe(1);
    expect(cmp.filteredUsers()[0].username).toBe('kavya_c304');
  });
});
