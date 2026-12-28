import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="px-4 sm:px-6 py-5 sm:py-8">
      <div class="max-w-5xl mx-auto space-y-5">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <h1 class="font-serif-display text-[28px] sm:text-[32px] leading-tight text-[#1F1F1D] tracking-[-0.3px]">
                Admin Console
              </h1>
              <span
                class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
                [class.bg-amber-100]="authService.isSuperAdmin()"
                [class.text-amber-900]="authService.isSuperAdmin()"
                [class.bg-stone-200]="!authService.isSuperAdmin()"
                [class.text-stone-800]="!authService.isSuperAdmin()">
                {{ authService.isSuperAdmin() ? 'Super Admin' : 'Booking Admin' }}
              </span>
            </div>
            <p class="text-[14px] text-[#5C5B56] mt-1">
              @if (authService.isSuperAdmin()) {
                Manage daily bookings, no-shows, resident approvals, amenities, and roles
              } @else {
                Manage daily bookings, no-shows (10m–24h), and resident approvals &amp; activation
              }
            </p>
          </div>
        </div>

        <!-- Role-aware Admin Sub-Navigation -->
        <nav
          aria-label="Admin sections"
          class="flex gap-2 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
          <a
            routerLink="/admin/bookings"
            routerLinkActive
            #bookingsRla="routerLinkActive"
            [class.bg-[#2C2C2A]]="bookingsRla.isActive"
            [class.text-[#F1EFE8]]="bookingsRla.isActive"
            [class.border-[#2C2C2A]]="bookingsRla.isActive"
            [class.bg-white]="!bookingsRla.isActive"
            [class.text-[#5C5B56]]="!bookingsRla.isActive"
            [class.border-[#DCD9D0]]="!bookingsRla.isActive"
            class="shrink-0 h-10 px-3.5 sm:px-4 rounded-full border text-[13px] font-medium hover:border-[#2C2C2A] flex items-center gap-2 transition-colors">
            <span>Bookings</span>
          </a>

          <a
            routerLink="/admin/users"
            routerLinkActive
            #usersRla="routerLinkActive"
            [class.bg-[#2C2C2A]]="usersRla.isActive"
            [class.text-[#F1EFE8]]="usersRla.isActive"
            [class.border-[#2C2C2A]]="usersRla.isActive"
            [class.bg-white]="!usersRla.isActive"
            [class.text-[#5C5B56]]="!usersRla.isActive"
            [class.border-[#DCD9D0]]="!usersRla.isActive"
            class="shrink-0 h-10 px-3.5 sm:px-4 rounded-full border text-[13px] font-medium hover:border-[#2C2C2A] flex items-center gap-2 transition-colors">
            <span>{{ authService.isSuperAdmin() ? 'Users & Roles' : 'Residents' }}</span>
          </a>

          @if (authService.isSuperAdmin()) {
            <a
              routerLink="/admin/amenities"
              routerLinkActive
              #amenitiesRla="routerLinkActive"
              [class.bg-[#2C2C2A]]="amenitiesRla.isActive"
              [class.text-[#F1EFE8]]="amenitiesRla.isActive"
              [class.border-[#2C2C2A]]="amenitiesRla.isActive"
              [class.bg-white]="!amenitiesRla.isActive"
              [class.text-[#5C5B56]]="!amenitiesRla.isActive"
              [class.border-[#DCD9D0]]="!amenitiesRla.isActive"
              class="shrink-0 h-10 px-3.5 sm:px-4 rounded-full border text-[13px] font-medium hover:border-[#2C2C2A] flex items-center gap-2 transition-colors">
              <span>Amenities &amp; Rules</span>
            </a>
          }
        </nav>

        <router-outlet />
      </div>
    </div>
  `,
})
export class AdminShellComponent {
  readonly authService = inject(AuthService);
}
