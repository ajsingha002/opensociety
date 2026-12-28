import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { MyBookingsComponent } from './my-bookings';
import { AmenitiesService } from '../amenities.service';

describe('MyBookingsComponent', () => {
  beforeEach(async () => {
    const future = new Date(Date.now() + 30 * 60_000).toISOString();
    const past = new Date(Date.now() - 2 * 3_600_000).toISOString();

    await TestBed.configureTestingModule({
      imports: [MyBookingsComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        {
          provide: AmenitiesService,
          useValue: {
            getMyBookings: () =>
              of([
                {
                  id: 'b1',
                  startTime: future,
                  endTime: future,
                  status: 'CONFIRMED',
                  wasPromoted: true,
                  wing: 'A',
                  flatNumber: 402,
                  amenity: {
                    id: 'a1',
                    name: 'Badminton Court',
                    capacity: 1,
                    config: {
                      slotDuration: 30,
                      operationalStart: '06:00',
                      operationalEnd: '22:00',
                      openWindowDays: 1,
                      openWindowTime: '19:00',
                      penaltyHours: 2,
                      penaltyDays: 2,
                      weekendPenaltyDays: 7,
                    },
                  },
                },
                {
                  id: 'b2',
                  startTime: past,
                  endTime: past,
                  status: 'NO_SHOW',
                  wasPromoted: false,
                  wing: 'A',
                  flatNumber: 402,
                  amenity: { id: 'a1', name: 'Badminton Court', capacity: 1 },
                },
              ]),
          },
        },
      ],
    }).compileComponents();
  });

  it('splits upcoming vs history (including NO_SHOW) and waives penalty preview for promoted bookings', () => {
    const fixture = TestBed.createComponent(MyBookingsComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    expect(cmp.upcomingBookings().length).toBe(1);
    expect(cmp.historyBookings().length).toBe(1);
    expect(cmp.historyBookings()[0].status).toBe('NO_SHOW');

    cmp.openCancelModal(cmp.upcomingBookings()[0]);
    expect(cmp.cancelPenaltyPreview().waived).toBe(true);
    expect(cmp.cancelPenaltyPreview().hasPenalty).toBe(false);
  });
});
