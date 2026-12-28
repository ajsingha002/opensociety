import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { API_ROUTES } from '../core/constants/api-routes';
import { Amenity, BookedSlotSummary, UserBooking } from '../core/models/society.models';

@Injectable({
  providedIn: 'root',
})
export class AmenitiesService {
  private readonly http = inject(HttpClient);
  private readonly api = API_ROUTES.AMENITIES.BASE;

  getAmenities(): Observable<Amenity[]> {
    return this.http.get<Amenity[]>(this.api);
  }

  getAmenityById(id: string): Observable<Amenity> {
    return this.http.get<Amenity>(`${this.api}/${id}`);
  }

  getBookedSlots(amenityId: string, date: string): Observable<BookedSlotSummary[]> {
    const params = new HttpParams().set('date', date);
    return this.http.get<BookedSlotSummary[]>(`${this.api}/${amenityId}/booked-slots`, { params });
  }

  bookSlot(amenityId: string, startTime: string): Observable<UserBooking> {
    return this.http.post<UserBooking>(`${this.api}/${amenityId}/book`, { startTime });
  }

  getMyBookings(): Observable<UserBooking[]> {
    return this.http.get<UserBooking[]>(API_ROUTES.AMENITIES.MY_BOOKINGS);
  }

  cancelBooking(id: string): Observable<UserBooking> {
    return this.http.delete<UserBooking>(`${API_ROUTES.AMENITIES.BOOKING}/${id}`);
  }
}
