import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../admin.service';
import { AuthService } from '../../services/auth.service';
import {
  AccountStatus,
  AdminUserDetail,
  AdminUserListItem,
  UserRole,
} from '../../core/models/society.models';

@Component({
  selector: 'app-admin-users',
  imports: [DatePipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-users.html',
  host: {
    '(document:keydown.escape)': 'closeModals()',
  },
})
export class AdminUsersComponent implements OnInit {
  private readonly adminService = inject(AdminService);
  readonly authService = inject(AuthService);

  readonly allUsers = signal<AdminUserListItem[]>([]);
  readonly isLoading = signal(true);
  readonly searchTerm = signal('');
  readonly roleFilter = signal<UserRole | ''>('');
  readonly statusFilter = signal<AccountStatus | ''>('');
  readonly busyUserId = signal<string | null>(null);
  readonly errorMessage = signal('');
  readonly successMessage = signal('');

  // Full user details drawer/sheet
  readonly detailLoading = signal(false);
  readonly selectedDetail = signal<AdminUserDetail | null>(null);
  readonly showDetailModal = signal(false);

  // Deactivate / Reject confirmation sheet
  readonly statusModalTarget = signal<{
    user: AdminUserListItem;
    nextStatus: 'DEACTIVATED' | 'REJECTED';
  } | null>(null);
  readonly statusModalReason = signal('');

  readonly statusCounts = computed(() => {
    const list = this.allUsers();
    return {
      all: list.length,
      pending: list.filter((u) => u.accountStatus === 'PENDING_APPROVAL').length,
      active: list.filter((u) => u.accountStatus === 'ACTIVE').length,
      deactivated: list.filter((u) => u.accountStatus === 'DEACTIVATED').length,
      rejected: list.filter((u) => u.accountStatus === 'REJECTED').length,
    };
  });

  readonly filteredUsers = computed(() => {
    const status = this.statusFilter();
    const role = this.roleFilter();
    const term = this.searchTerm().trim().toLowerCase();

    return this.allUsers().filter((u) => {
      if (status && u.accountStatus !== status) return false;
      if (role && u.role !== role) return false;
      if (!term) return true;
      const fullName = [u.firstName, u.middleName, u.lastName].filter(Boolean).join(' ').toLowerCase();
      const wingFlat = `${u.wing}-${u.flatNumber}`.toLowerCase();
      const wingFlatSpace = `${u.wing} ${u.flatNumber}`.toLowerCase();
      return (
        fullName.includes(term) ||
        u.username.toLowerCase().includes(term) ||
        (u.email?.toLowerCase().includes(term) ?? false) ||
        (u.phoneNumber?.toLowerCase().includes(term) ?? false) ||
        wingFlat.includes(term) ||
        wingFlatSpace.includes(term) ||
        String(u.flatNumber).includes(term) ||
        u.residenceStatus.toLowerCase().includes(term)
      );
    });
  });

  readonly roleFilters: { value: UserRole | ''; label: string }[] = [
    { value: '', label: 'All Roles' },
    { value: 'RESIDENT', label: 'Residents' },
    { value: 'BOOKING_ADMIN', label: 'Booking Admins' },
    { value: 'SUPER_ADMIN', label: 'Super Admins' },
  ];

  ngOnInit(): void {
    this.loadUsers();
  }

  loadUsers(): void {
    this.isLoading.set(true);
    this.errorMessage.set('');
    this.adminService.listUsers({}).subscribe({
      next: (data) => {
        this.allUsers.set(data);
        this.isLoading.set(false);
      },
      error: (err) => {
        this.errorMessage.set(err?.error?.message || 'Failed to load residents.');
        this.isLoading.set(false);
      },
    });
  }

  setStatusFilter(status: AccountStatus | ''): void {
    this.statusFilter.set(status);
  }

  setRoleFilter(role: UserRole | ''): void {
    this.roleFilter.set(role);
  }

  isBlocked(user: AdminUserListItem): boolean {
    return !!user.blockedUntil && new Date(user.blockedUntil).getTime() > Date.now();
  }

  canManageAccountStatus(user: AdminUserListItem): boolean {
    const me = this.authService.currentUser();
    if (me && me.id === user.id) return false;
    if (this.authService.isSuperAdmin()) return true;
    return user.role === 'RESIDENT';
  }

  approveOrActivate(user: AdminUserListItem): void {
    if (this.busyUserId() || !this.canManageAccountStatus(user)) return;
    const actionWord = user.accountStatus === 'PENDING_APPROVAL' ? 'Approved' : 'Activated';

    this.busyUserId.set(user.id);
    this.clearFeedback();

    this.adminService.updateUserStatus(user.id, 'ACTIVE').subscribe({
      next: (updated) => {
        this.busyUserId.set(null);
        this.patchLocalUser(updated);
        this.successMessage.set(
          `${actionWord} ${updated.firstName} ${updated.lastName} and sent confirmation email.`,
        );
      },
      error: (err) => {
        this.busyUserId.set(null);
        this.errorMessage.set(err?.error?.message || 'Could not update account status.');
      },
    });
  }

  openStatusModal(user: AdminUserListItem, nextStatus: 'DEACTIVATED' | 'REJECTED'): void {
    if (!this.canManageAccountStatus(user)) return;
    this.statusModalReason.set('');
    this.statusModalTarget.set({ user, nextStatus });
  }

  confirmStatusModal(): void {
    const target = this.statusModalTarget();
    if (!target || this.busyUserId()) return;

    this.busyUserId.set(target.user.id);
    this.clearFeedback();

    this.adminService
      .updateUserStatus(target.user.id, target.nextStatus, this.statusModalReason())
      .subscribe({
        next: (updated) => {
          this.busyUserId.set(null);
          this.statusModalTarget.set(null);
          this.patchLocalUser(updated);
          const label = target.nextStatus === 'REJECTED' ? 'Rejected' : 'Deactivated';
          this.successMessage.set(
            `${label} ${updated.firstName} ${updated.lastName} and notified by email.`,
          );
        },
        error: (err) => {
          this.busyUserId.set(null);
          this.statusModalTarget.set(null);
          this.errorMessage.set(err?.error?.message || 'Could not update account status.');
        },
      });
  }

  openUserDetails(user: AdminUserListItem): void {
    this.showDetailModal.set(true);
    this.detailLoading.set(true);
    this.selectedDetail.set({ ...user, recentBookings: [] });

    this.adminService.getUserDetails(user.id).subscribe({
      next: (detail) => {
        this.selectedDetail.set(detail);
        this.detailLoading.set(false);
      },
      error: () => {
        this.detailLoading.set(false);
      },
    });
  }

  closeModals(): void {
    if (this.busyUserId()) return;
    this.statusModalTarget.set(null);
    this.showDetailModal.set(false);
  }

  changeRole(user: AdminUserListItem, nextRole: UserRole): void {
    if (!this.authService.isSuperAdmin() || nextRole === user.role || this.busyUserId()) return;
    this.busyUserId.set(user.id);
    this.clearFeedback();

    this.adminService.updateUserRole(user.id, nextRole).subscribe({
      next: (updated) => {
        this.busyUserId.set(null);
        this.patchLocalUser(updated);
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

  unblock(user: AdminUserListItem): void {
    if (!this.authService.isSuperAdmin() || this.busyUserId()) return;
    this.busyUserId.set(user.id);
    this.clearFeedback();

    this.adminService.unblockUser(user.id).subscribe({
      next: (updated) => {
        this.busyUserId.set(null);
        this.patchLocalUser(updated);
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

  formatAccountStatus(status: AccountStatus): string {
    if (status === 'PENDING_APPROVAL') return 'Pending Approval';
    if (status === 'ACTIVE') return 'Active';
    if (status === 'DEACTIVATED') return 'Deactivated';
    return 'Rejected';
  }

  private patchLocalUser(updated: Partial<AdminUserListItem> & { id: string }): void {
    this.allUsers.update((list) =>
      list.map((u) => (u.id === updated.id ? { ...u, ...updated } : u)),
    );
    const currentDetail = this.selectedDetail();
    if (currentDetail && currentDetail.id === updated.id) {
      this.selectedDetail.set({ ...currentDetail, ...updated });
    }
  }

  private clearFeedback(): void {
    this.errorMessage.set('');
    this.successMessage.set('');
  }
}
