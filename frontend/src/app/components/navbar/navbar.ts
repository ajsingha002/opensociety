import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-navbar',
  imports: [DatePipe, RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './navbar.html',
  host: {
    '(document:keydown.escape)': 'closeProfile()',
  },
})
export class NavbarComponent {
  readonly authService = inject(AuthService);

  readonly isProfileOpen = signal(false);

  readonly user = this.authService.currentUser;
  readonly isAdmin = this.authService.isAdmin;
  readonly isSuperAdmin = this.authService.isSuperAdmin;
  readonly activeBlockUntil = this.authService.activeBlockUntil;

  readonly initials = computed(() => {
    const u = this.user();
    if (!u) return 'R';
    return `${u.firstName?.[0] ?? ''}${u.lastName?.[0] ?? ''}`.toUpperCase() || 'R';
  });

  readonly roleLabel = computed(() => {
    const role = this.authService.userRole();
    if (role === 'SUPER_ADMIN') return 'Super Admin';
    if (role === 'BOOKING_ADMIN') return 'Booking Admin';
    return 'Resident';
  });

  toggleProfile(): void {
    this.isProfileOpen.update((v) => !v);
  }

  closeProfile(): void {
    this.isProfileOpen.set(false);
  }

  onLogout(): void {
    this.closeProfile();
    this.authService.logout();
  }
}
