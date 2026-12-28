import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AmenitiesService } from '../amenities.service';
import { AuthService } from '../../services/auth.service';
import { UserBooking } from '../../core/models/society.models';

@Component({
  selector: 'app-my-bookings',
  imports: [DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-bookings.html',
  styleUrls: ['./my-bookings.scss'],
  host: {
    '(document:keydown.escape)': 'closeCancelModal()',
  },
})
export class MyBookingsComponent implements OnInit {
  private readonly service = inject(AmenitiesService);
  private readonly authService = inject(AuthService);

  readonly bookings = signal<UserBooking[]>([]);
  readonly isLoading = signal(true);
  readonly currentTab = signal<'upcoming' | 'history'>('upcoming');
  readonly feedbackError = signal('');
  readonly feedbackSuccess = signal('');

  readonly bookingToCancel = signal<UserBooking | null>(null);
  readonly isCancelling = signal(false);

  readonly upcomingBookings = computed(() => {
    const now = Date.now();
    return this.bookings()
      .filter(
        (b) =>
          (b.status === 'CONFIRMED' || b.status === 'PENDING') &&
          new Date(b.startTime).getTime() >= now,
      )
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
  });

  readonly historyBookings = computed(() => {
    const now = Date.now();
    return this.bookings()
      .filter(
        (b) =>
          b.status === 'CANCELLED' ||
          b.status === 'NO_SHOW' ||
          new Date(b.startTime).getTime() < now,
      )
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
  });

  readonly activeItems = computed(() =>
    this.currentTab() === 'upcoming' ? this.upcomingBookings() : this.historyBookings(),
  );

  readonly cancelPenaltyPreview = computed(() => {
    const b = this.bookingToCancel();
    if (!b || b.status !== 'CONFIRMED') return { hasPenalty: false, waived: false, days: 0 };
    if (b.wasPromoted) return { hasPenalty: false, waived: true, days: 0 };

    const cfg = b.amenity?.config;
    if (!cfg) return { hasPenalty: false, waived: false, days: 0 };

    const start = new Date(b.startTime);
    const hoursDiff = (start.getTime() - Date.now()) / (1000 * 60 * 60);
    if (hoursDiff >= cfg.penaltyHours) {
      return { hasPenalty: false, waived: false, days: 0 };
    }

    const dow = start.getDay();
    const days = dow === 0 || dow === 6 ? cfg.weekendPenaltyDays : cfg.penaltyDays;
    return { hasPenalty: days > 0, waived: false, days };
  });

  ngOnInit(): void {
    this.loadBookings();
  }

  loadBookings(): void {
    this.isLoading.set(true);
    this.feedbackError.set('');
    this.service.getMyBookings().subscribe({
      next: (data) => {
        this.bookings.set(data);
        this.isLoading.set(false);
      },
      error: (err) => {
        this.feedbackError.set(err?.error?.message || 'Failed to load your bookings.');
        this.isLoading.set(false);
      },
    });
  }

  setTab(tab: 'upcoming' | 'history'): void {
    this.currentTab.set(tab);
  }

  formatStatus(status: UserBooking['status']): string {
    if (status === 'NO_SHOW') return 'No-Show';
    if (status === 'PENDING') return 'Waitlisted';
    if (status === 'CONFIRMED') return 'Confirmed';
    return 'Cancelled';
  }

  openCancelModal(booking: UserBooking): void {
    this.bookingToCancel.set(booking);
  }

  closeCancelModal(): void {
    if (this.isCancelling()) return;
    this.bookingToCancel.set(null);
  }

  confirmCancel(): void {
    const booking = this.bookingToCancel();
    if (!booking || this.isCancelling()) return;

    this.isCancelling.set(true);
    this.feedbackError.set('');
    this.feedbackSuccess.set('');

    this.service.cancelBooking(booking.id).subscribe({
      next: () => {
        this.isCancelling.set(false);
        this.bookingToCancel.set(null);
        this.feedbackSuccess.set('Booking cancelled.');
        this.loadBookings();
        this.authService.refreshProfile().subscribe();
      },
      error: (err) => {
        this.isCancelling.set(false);
        this.bookingToCancel.set(null);
        this.feedbackError.set(err?.error?.message || 'Could not cancel booking.');
      },
    });
  }
}
