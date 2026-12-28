import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { AdminBookingsComponent } from './admin-bookings';
import { AdminService } from '../admin.service';
import { AmenitiesService } from '../../amenities/amenities.service';
import { AdminBooking } from '../../core/models/society.models';

describe('AdminBookingsComponent', () => {
  const now = Date.now();
  const makeBooking = (id: string, offsetMinutes: number, wasPromoted = false): AdminBooking => {
    const start = new Date(now + offsetMinutes * 60_000);
    const end = new Date(start.getTime() + 30 * 60_000);
    return {
      id,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      status: 'CONFIRMED',
      wasPromoted,
      wing: 'A',
      flatNumber: 402,
      amenity: { id: 'a1', name: 'Badminton Court', config: { penaltyDays: 2, weekendPenaltyDays: 7 } },
      user: {
        id: 'u1',
        username: 'resident1',
        firstName: 'Asha',
        lastName: 'Rao',
        wing: 'A',
        flatNumber: 402,
        phoneNumber: '9876543210',
      },
      noShowEligibleAt: new Date(start.getTime() + 10 * 60_000).toISOString(),
      noShowExpiresAt: new Date(start.getTime() + 24 * 3_600_000).toISOString(),
      noShowWindowState: 'ELIGIBLE',
      canMarkNoShow: true,
      applicablePenaltyDays: wasPromoted ? 0 : 2,
    };
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminBookingsComponent],
      providers: [
        provideHttpClient(),
        { provide: AmenitiesService, useValue: { getAmenities: () => of([]) } },
        {
          provide: AdminService,
          useValue: {
            getBookings: () =>
              of([
                makeBooking('too-early', -5), // started 5 mins ago -> TOO_EARLY
                makeBooking('eligible', -15), // started 15 mins ago -> ELIGIBLE
                makeBooking('expired', -25 * 60), // started 25h ago -> EXPIRED
              ]),
          },
        },
      ],
    }).compileComponents();
  });

  it('evaluates live 10m – 24h No-Show eligibility accurately', () => {
    const fixture = TestBed.createComponent(AdminBookingsComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    const [early, eligible, expired] = cmp.bookings();
    expect(cmp.getLiveWindowState(early)).toBe('TOO_EARLY');
    expect(cmp.isNoShowEligibleNow(early)).toBe(false);

    expect(cmp.getLiveWindowState(eligible)).toBe('ELIGIBLE');
    expect(cmp.isNoShowEligibleNow(eligible)).toBe(true);

    expect(cmp.getLiveWindowState(expired)).toBe('EXPIRED');
    expect(cmp.isNoShowEligibleNow(expired)).toBe(false);
  });
});
