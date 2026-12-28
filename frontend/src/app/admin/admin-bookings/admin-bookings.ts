import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../admin.service';
import { AmenitiesService } from '../../amenities/amenities.service';
import { AdminBooking, Amenity, BookingStatus } from '../../core/models/society.models';

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

@Component({
  selector: 'app-admin-bookings',
  imports: [DatePipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-bookings.html',
  host: {
    '(document:keydown.escape)': 'closeModals()',
  },
})
export class AdminBookingsComponent implements OnInit {
  private readonly adminService = inject(AdminService);
  private readonly amenitiesService = inject(AmenitiesService);
  private readonly destroyRef = inject(DestroyRef);

  readonly todayKey = toLocalDateKey(new Date());
  readonly yesterdayKey = toLocalDateKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
  readonly tomorrowKey = toLocalDateKey(new Date(Date.now() + 24 * 60 * 60 * 1000));

  readonly selectedDate = signal(this.todayKey);
  readonly selectedAmenityId = signal('');
  readonly selectedStatus = signal<BookingStatus | ''>('');
  readonly searchTerm = signal('');

  readonly amenities = signal<Amenity[]>([]);
  readonly bookings = signal<AdminBooking[]>([]);
  readonly isLoading = signal(true);
  readonly errorMessage = signal('');
  readonly successMessage = signal('');
  readonly nowMs = signal(Date.now());

  readonly noShowTarget = signal<AdminBooking | null>(null);
  readonly cancelTarget = signal<AdminBooking | null>(null);
  readonly actionBusy = signal(false);

  readonly statuses: { value: BookingStatus | ''; label: string }[] = [
    { value: '', label: 'All' },
    { value: 'CONFIRMED', label: 'Confirmed' },
    { value: 'NO_SHOW', label: 'No-Show' },
    { value: 'PENDING', label: 'Waitlisted' },
    { value: 'CANCELLED', label: 'Cancelled' },
  ];

  readonly stats = computed(() => {
    const list = this.bookings();
    return {
      total: list.length,
      confirmed: list.filter((b) => b.status === 'CONFIRMED').length,
      noShow: list.filter((b) => b.status === 'NO_SHOW').length,
      eligibleNow: list.filter((b) => this.isNoShowEligibleNow(b)).length,
    };
  });

  ngOnInit(): void {
    this.amenitiesService.getAmenities().subscribe({
      next: (data) => this.amenities.set(data),
    });
    this.loadBookings();

    const timer = setInterval(() => this.nowMs.set(Date.now()), 30_000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  loadBookings(): void {
    this.isLoading.set(true);
    this.errorMessage.set('');
    this.adminService
      .getBookings({
        date: this.selectedDate(),
        amenityId: this.selectedAmenityId() || undefined,
        status: this.selectedStatus(),
        search: this.searchTerm(),
      })
      .subscribe({
        next: (data) => {
          this.bookings.set(data);
          this.isLoading.set(false);
        },
        error: (err) => {
          this.errorMessage.set(err?.error?.message || 'Could not load bookings.');
          this.isLoading.set(false);
        },
      });
  }

  setDate(dateKey: string): void {
    if (!dateKey) return;
    this.selectedDate.set(dateKey);
    this.loadBookings();
  }

  setAmenity(amenityId: string): void {
    this.selectedAmenityId.set(amenityId);
    this.loadBookings();
  }

  setStatus(status: BookingStatus | ''): void {
    this.selectedStatus.set(status);
    this.loadBookings();
  }

  onSearchInput(value: string): void {
    this.searchTerm.set(value);
    this.loadBookings();
  }

  getLiveWindowState(b: AdminBooking): 'TOO_EARLY' | 'ELIGIBLE' | 'EXPIRED' {
    const now = this.nowMs();
    const eligible = new Date(b.noShowEligibleAt).getTime();
    const expires = new Date(b.noShowExpiresAt).getTime();
    if (now < eligible) return 'TOO_EARLY';
    if (now > expires) return 'EXPIRED';
    return 'ELIGIBLE';
  }

  isNoShowEligibleNow(b: AdminBooking): boolean {
    return b.status === 'CONFIRMED' && this.getLiveWindowState(b) === 'ELIGIBLE';
  }

  canAdminCancel(b: AdminBooking): boolean {
    return (
      (b.status === 'CONFIRMED' || b.status === 'PENDING') &&
      new Date(b.startTime).getTime() > this.nowMs()
    );
  }

  isUserCurrentlyBlocked(b: AdminBooking): boolean {
    return !!b.user.blockedUntil && new Date(b.user.blockedUntil).getTime() > this.nowMs();
  }

  formatStatus(status: BookingStatus): string {
    if (status === 'NO_SHOW') return 'No-Show';
    if (status === 'PENDING') return 'Waitlisted';
    if (status === 'CONFIRMED') return 'Confirmed';
    return 'Cancelled';
  }

  openNoShowModal(booking: AdminBooking): void {
    if (!this.isNoShowEligibleNow(booking)) return;
    this.noShowTarget.set(booking);
  }

  openCancelModal(booking: AdminBooking): void {
    if (!this.canAdminCancel(booking)) return;
    this.cancelTarget.set(booking);
  }

  closeModals(): void {
    if (this.actionBusy()) return;
    this.noShowTarget.set(null);
    this.cancelTarget.set(null);
  }

  confirmNoShow(): void {
    const target = this.noShowTarget();
    if (!target || this.actionBusy()) return;

    this.actionBusy.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');

    this.adminService.markNoShow(target.id).subscribe({
      next: (res) => {
        this.actionBusy.set(false);
        this.noShowTarget.set(null);
        const residentName = `${target.user.firstName} ${target.user.lastName}`;
        this.successMessage.set(
          res.penaltyApplied
            ? `Marked ${residentName} as No-Show. Suspended for ${res.penaltyDays} day(s); slot left unblocked.`
            : `Marked ${residentName} as No-Show (${res.penaltyWaivedReason || 'no penalty applied'}). Slot left unblocked.`,
        );
        this.loadBookings();
      },
      error: (err) => {
        this.actionBusy.set(false);
        this.noShowTarget.set(null);
        this.errorMessage.set(err?.error?.message || 'Failed to mark booking as No-Show.');
      },
    });
  }

  confirmAdminCancel(): void {
    const target = this.cancelTarget();
    if (!target || this.actionBusy()) return;

    this.actionBusy.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');

    this.adminService.cancelBookingAsAdmin(target.id).subscribe({
      next: () => {
        this.actionBusy.set(false);
        this.cancelTarget.set(null);
        this.successMessage.set(
          `Cancelled booking for ${target.user.firstName} ${target.user.lastName}.`,
        );
        this.loadBookings();
      },
      error: (err) => {
        this.actionBusy.set(false);
        this.cancelTarget.set(null);
        this.errorMessage.set(err?.error?.message || 'Failed to cancel booking.');
      },
    });
  }
}
