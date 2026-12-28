import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { AmenityListComponent } from './amenity-list';
import { AmenitiesService } from '../amenities.service';

describe('AmenityListComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AmenityListComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        { provide: AmenitiesService, useValue: { getAmenities: () => of([]) } },
      ],
    }).compileComponents();
  });

  it('should create and load amenities', () => {
    const fixture = TestBed.createComponent(AmenityListComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
    expect(fixture.componentInstance.isLoading()).toBe(false);
  });
});
