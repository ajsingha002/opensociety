import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { BookingFormComponent } from './booking-form';
import { AmenitiesService } from '../amenities.service';

describe('BookingFormComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BookingFormComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => 'amenity-1' } } },
        },
        {
          provide: AmenitiesService,
          useValue: {
            getAmenityById: () =>
              of({
                id: 'amenity-1',
                name: 'Badminton Court',
                capacity: 1,
                config: {
                  slotDuration: 30,
                  operationalStart: '06:00',
                  operationalEnd: '22:00',
                  openWindowDays: 1,
                  openWindowTime: '19:00',
                  penaltyHours: 2,
                  penaltyDays: 1,
                  weekendPenaltyDays: 2,
                },
                quotas: [],
                blockages: [],
              }),
            getBookedSlots: () => of([]),
          },
        },
      ],
    }).compileComponents();
  });

  it('should create with 7 quick date options and loaded amenity', () => {
    const fixture = TestBed.createComponent(BookingFormComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;
    expect(cmp).toBeTruthy();
    expect(cmp.quickDates.length).toBe(7);
    expect(cmp.amenity()?.name).toBe('Badminton Court');
  });
});
