import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AmenitiesService } from '../amenities.service';
import { AuthService } from '../../services/auth.service';
import { Amenity, AmenityBlockage, BookedSlotSummary } from '../../core/models/society.models';

export interface QuickDateOption {
  key: string;
  dayShort: string;
  dayNum: string;
  monthShort: string;
  isToday: boolean;
}

export interface SlotViewModel {
  start: Date;
  end: Date;
  bookedCount: number;
  capacity: number;
  isFull: boolean;
  userBookingStatus: 'CONFIRMED' | 'PENDING' | null;
  blockageReason: string | null;
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDate(dateKey: string, hhmm: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, h, min, 0, 0);
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

@Component({
  selector: 'app-booking-form',
  imports: [DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './booking-form.html',
  styleUrls: ['./booking-form.scss'],
  host: {
    '(document:keydown.escape)': 'closeModal()',
  },
})
export class BookingFormComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(AmenitiesService);
  readonly authService = inject(AuthService);

  readonly amenity = signal<Amenity | null>(null);
  readonly minDate = toLocalDateKey(new Date());
  readonly selectedDate = signal(this.minDate);
  readonly bookedSlots = signal<BookedSlotSummary[]>([]);
  readonly loading = signal(true);
  readonly slotsLoading = signal(false);
  readonly submitting = signal(false);
  readonly errorMessage = signal('');
  readonly successMessage = signal('');
  readonly rulesExpanded = signal(false);

  readonly selectedSlot = signal<SlotViewModel | null>(null);
  readonly showModal = computed(() => this.selectedSlot() !== null);

  readonly quickDates: QuickDateOption[] = this.buildQuickDates(7);

  readonly selectedDateObj = computed(() => parseLocalDate(this.selectedDate(), '00:00'));

  readonly slots = computed<SlotViewModel[]>(() => {
    const a = this.amenity();
    const config = a?.config;
    if (!a || !config) return [];

    const dateKey = this.selectedDate();
    const duration = config.slotDuration || 60;
    const now = new Date();

    const startStr = config.operationalStart || '07:00';
    const endStr = config.operationalEnd || '21:00';
    let current = parseLocalDate(dateKey, startStr);
    const end = parseLocalDate(dateKey, endStr);
    const bookedList = this.bookedSlots();
    const blockages = a.blockages ?? [];

    const result: SlotViewModel[] = [];
    while (current.getTime() + duration * 60_000 <= end.getTime()) {
      const slotStart = new Date(current);
      const slotEnd = new Date(current.getTime() + duration * 60_000);
      if (slotStart.getTime() > now.getTime()) {
        const match = bookedList.find(
          (b) => new Date(b.startTime).getTime() === slotStart.getTime(),
        );
        const blockage = this.findMatchingBlockage(blockages, slotStart, slotEnd, dateKey);

        result.push({
          start: slotStart,
          end: slotEnd,
          bookedCount: match?.bookedCount ?? 0,
          capacity: a.capacity || 1,
          isFull: match?.isFull ?? false,
          userBookingStatus: match?.userBookingStatus ?? null,
          blockageReason: blockage ? blockage.reason || 'Maintenance' : null,
        });
      }
      current = slotEnd;
    }

    return result;
  });

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.errorMessage.set('Invalid amenity link.');
      this.loading.set(false);
      return;
    }

    this.service.getAmenityById(id).subscribe({
      next: (data) => {
        this.amenity.set(data);
        this.loading.set(false);
        this.loadSlotsForDate();
      },
      error: (err) => {
        this.errorMessage.set(err?.error?.message || 'Failed to load amenity details.');
        this.loading.set(false);
      },
    });
  }

  private buildQuickDates(count: number): QuickDateOption[] {
    const days: QuickDateOption[] = [];
    const base = new Date();
    for (let i = 0; i < count; i++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      days.push({
        key: toLocalDateKey(d),
        dayShort: i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' }),
        dayNum: String(d.getDate()),
        monthShort: d.toLocaleDateString('en-US', { month: 'short' }),
        isToday: i === 0,
      });
    }
    return days;
  }

  private findMatchingBlockage(
    blockages: AmenityBlockage[],
    slotStart: Date,
    slotEnd: Date,
    dateKey: string,
  ): AmenityBlockage | undefined {
    const dow = slotStart.getDay();
    const slotStartMin = slotStart.getHours() * 60 + slotStart.getMinutes();
    const rawEndMin = slotEnd.getHours() * 60 + slotEnd.getMinutes();
    const slotEndMin = rawEndMin === 0 && slotStartMin > 0 ? 1440 : rawEndMin;

    return blockages.find((b) => {
      const isDaily = b.dayOfWeek === null && b.specificDate === null;
      const isWeekly = b.dayOfWeek !== null && b.dayOfWeek === dow;
      const isSpecific =
        b.specificDate !== null && toLocalDateKey(new Date(b.specificDate)) === dateKey;
      if (!(isDaily || isWeekly || isSpecific)) return false;

      const bStart = hhmmToMinutes(b.startTime);
      const rawBEnd = hhmmToMinutes(b.endTime);
      const bEnd = rawBEnd === 0 && bStart > 0 ? 1440 : rawBEnd;
      return slotStartMin < bEnd && slotEndMin > bStart;
    });
  }

  selectDate(dateKey: string): void {
    if (!dateKey || dateKey === this.selectedDate()) return;
    this.selectedDate.set(dateKey);
    this.errorMessage.set('');
    this.successMessage.set('');
    this.loadSlotsForDate();
  }

  onNativeDateChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (value) {
      this.selectDate(value);
    }
  }

  loadSlotsForDate(): void {
    const a = this.amenity();
    if (!a?.id) return;

    this.slotsLoading.set(true);
    this.service.getBookedSlots(a.id, this.selectedDate()).subscribe({
      next: (booked) => {
        this.bookedSlots.set(booked);
        this.slotsLoading.set(false);
      },
      error: () => {
        this.bookedSlots.set([]);
        this.slotsLoading.set(false);
      },
    });
  }

  isSlotDisabled(slot: SlotViewModel): boolean {
    return !!slot.blockageReason || !!slot.userBookingStatus;
  }

  openConfirmation(slot: SlotViewModel): void {
    if (this.isSlotDisabled(slot)) return;
    this.selectedSlot.set(slot);
  }

  closeModal(): void {
    if (this.submitting()) return;
    this.selectedSlot.set(null);
  }

  toggleRules(): void {
    this.rulesExpanded.update((v) => !v);
  }

  confirmBooking(): void {
    const slot = this.selectedSlot();
    const a = this.amenity();
    if (!slot || !a || this.submitting()) return;

    this.submitting.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');

    this.service.bookSlot(a.id, slot.start.toISOString()).subscribe({
      next: (res) => {
        this.submitting.set(false);
        this.selectedSlot.set(null);
        this.successMessage.set(
          res.status === 'PENDING'
            ? 'Added to the waitlist. You will be auto-confirmed if a slot opens up (penalty-free).'
            : 'Booking confirmed!',
        );
        this.loadSlotsForDate();
      },
      error: (err) => {
        this.submitting.set(false);
        this.selectedSlot.set(null);
        const msg = err?.error?.message;
        this.errorMessage.set(
          Array.isArray(msg) ? msg.join('. ') : msg || 'Unable to complete booking. Please try again.',
        );
      },
    });
  }
}
