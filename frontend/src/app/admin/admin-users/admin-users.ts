import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../admin.service';
import { UserProfile, UserRole } from '../../core/models/society.models';

@Component({
  selector: 'app-admin-users',
  imports: [DatePipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-users.html',
})
export class AdminUsersComponent implements OnInit {
  private readonly adminService = inject(AdminService);

  readonly users = signal<UserProfile[]>([]);
  readonly isLoading = signal(true);
  readonly searchTerm = signal('');
  readonly roleFilter = signal<UserRole | ''>('');
  readonly busyUserId = signal<string | null>(null);
  readonly errorMessage = signal('');
  readonly successMessage = signal('');

  readonly roleFilters: { value: UserRole | ''; label: string }[] = [
    { value: '', label: 'All' },
    { value: 'SUPER_ADMIN', label: 'Super Admins' },
    { value: 'BOOKING_ADMIN', label: 'Booking Admins' },
    { value: 'RESIDENT', label: 'Residents' },
  ];

  ngOnInit(): void {
    this.loadUsers();
  }

  loadUsers(): void {
    this.isLoading.set(true);
    this.errorMessage.set('');
    this.adminService
      .listUsers({
        search: this.searchTerm(),
        role: this.roleFilter(),
      })
      .subscribe({
        next: (data) => {
          this.users.set(data);
          this.isLoading.set(false);
        },
        error: (err) => {
          this.errorMessage.set(err?.error?.message || 'Failed to load residents.');
          this.isLoading.set(false);
        },
      });
  }

  setRoleFilter(role: UserRole | ''): void {
    this.roleFilter.set(role);
    this.loadUsers();
  }

  onSearch(term: string): void {
    this.searchTerm.set(term);
    this.loadUsers();
  }

  isBlocked(user: UserProfile): boolean {
    return !!user.blockedUntil && new Date(user.blockedUntil).getTime() > Date.now();
  }

  changeRole(user: UserProfile, nextRole: UserRole): void {
    if (nextRole === user.role || this.busyUserId()) return;
    this.busyUserId.set(user.id);
    this.errorMessage.set('');
    this.successMessage.set('');

    this.adminService.updateUserRole(user.id, nextRole).subscribe({
      next: (updated) => {
        this.busyUserId.set(null);
        this.users.update((list) => list.map((u) => (u.id === updated.id ? updated : u)));
        this.successMessage.set(
          `Updated ${updated.firstName} ${updated.lastName} to ${this.formatRole(updated.role)}.`,
        );
      },
      error: (err) => {
        this.busyUserId.set(null);
        this.errorMessage.set(err?.error?.message || 'Could not update role.');
        this.loadUsers();
      },
    });
  }

  unblock(user: UserProfile): void {
    if (this.busyUserId()) return;
    this.busyUserId.set(user.id);
    this.errorMessage.set('');
    this.successMessage.set('');

    this.adminService.unblockUser(user.id).subscribe({
      next: (updated) => {
        this.busyUserId.set(null);
        this.users.update((list) => list.map((u) => (u.id === updated.id ? updated : u)));
        this.successMessage.set(
          `Lifted booking suspension for ${updated.firstName} ${updated.lastName}.`,
        );
      },
      error: (err) => {
        this.busyUserId.set(null);
        this.errorMessage.set(err?.error?.message || 'Could not lift suspension.');
      },
    });
  }

  formatRole(role: UserRole): string {
    if (role === 'SUPER_ADMIN') return 'Super Admin';
    if (role === 'BOOKING_ADMIN') return 'Booking Admin';
    return 'Resident';
  }
}
