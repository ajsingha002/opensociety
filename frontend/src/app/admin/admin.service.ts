import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { API_ROUTES } from '../core/constants/api-routes';
import {
  AccountStatus,
  AdminAmenity,
  AdminBooking,
  AdminUserDetail,
  AdminUserListItem,
  Amenity,
  AmenityBlockage,
  AmenityConfig,
  AmenityQuota,
  BookingStatus,
  CreateAmenityPayload,
  NoShowResult,
  QuotaPeriod,
  UserProfile,
  UserRole,
} from '../core/models/society.models';

@Injectable({
  providedIn: 'root',
})
export class AdminService {
  private readonly http = inject(HttpClient);

  // ---- Tier 1: Bookings & No-Show ----

  getBookings(filters: {
    date?: string;
    amenityId?: string;
    status?: BookingStatus | '';
    search?: string;
  }): Observable<AdminBooking[]> {
    let params = new HttpParams();
    if (filters.date) params = params.set('date', filters.date);
    if (filters.amenityId) params = params.set('amenityId', filters.amenityId);
    if (filters.status) params = params.set('status', filters.status);
    if (filters.search?.trim()) params = params.set('search', filters.search.trim());
    return this.http.get<AdminBooking[]>(API_ROUTES.ADMIN.BOOKINGS, { params });
  }

  markNoShow(bookingId: string): Observable<NoShowResult> {
    return this.http.patch<NoShowResult>(`${API_ROUTES.ADMIN.BOOKINGS}/${bookingId}/no-show`, {});
  }

  cancelBookingAsAdmin(bookingId: string): Observable<AdminBooking> {
    return this.http.delete<AdminBooking>(`${API_ROUTES.ADMIN.BOOKINGS}/${bookingId}`);
  }

  // ---- Tier 1: User Directory, Approval & Activation (BOOKING_ADMIN + SUPER_ADMIN) ----

  listUsers(filters: {
    search?: string;
    role?: UserRole | '';
    status?: AccountStatus | '';
  }): Observable<AdminUserListItem[]> {
    let params = new HttpParams();
    if (filters.search?.trim()) params = params.set('search', filters.search.trim());
    if (filters.role) params = params.set('role', filters.role);
    if (filters.status) params = params.set('status', filters.status);
    return this.http.get<AdminUserListItem[]>(API_ROUTES.ADMIN.USERS, { params });
  }

  getUserDetails(userId: string): Observable<AdminUserDetail> {
    return this.http.get<AdminUserDetail>(`${API_ROUTES.ADMIN.USERS}/${userId}`);
  }

  updateUserStatus(
    userId: string,
    status: 'ACTIVE' | 'DEACTIVATED' | 'REJECTED',
    reason?: string,
  ): Observable<UserProfile> {
    return this.http.patch<UserProfile>(`${API_ROUTES.ADMIN.USERS}/${userId}/status`, {
      status,
      ...(reason?.trim() ? { reason: reason.trim() } : {}),
    });
  }

  // ---- Tier 2: Super Admin Amenity CRUD & Rules ----

  getAdminAmenities(): Observable<AdminAmenity[]> {
    return this.http.get<AdminAmenity[]>(API_ROUTES.ADMIN.AMENITIES);
  }

  createAmenity(payload: CreateAmenityPayload): Observable<Amenity> {
    return this.http.post<Amenity>(API_ROUTES.ADMIN.AMENITIES, payload);
  }

  updateAmenity(
    id: string,
    payload: {
      name?: string;
      description?: string | null;
      location?: string | null;
      capacity?: number;
    },
  ): Observable<Amenity> {
    return this.http.patch<Amenity>(`${API_ROUTES.ADMIN.AMENITIES}/${id}`, payload);
  }

  deleteAmenity(id: string, force = false): Observable<{ deleted: boolean; id: string }> {
    const params = force ? new HttpParams().set('force', 'true') : undefined;
    return this.http.delete<{ deleted: boolean; id: string }>(
      `${API_ROUTES.ADMIN.AMENITIES}/${id}`,
      { params },
    );
  }

  updateConfig(amenityId: string, config: Partial<AmenityConfig>): Observable<AmenityConfig> {
    return this.http.patch<AmenityConfig>(
      `${API_ROUTES.ADMIN.AMENITIES}/${amenityId}/config`,
      config,
    );
  }

  addQuota(
    amenityId: string,
    quota: { limit: number; period: QuotaPeriod },
  ): Observable<AmenityQuota> {
    return this.http.post<AmenityQuota>(`${API_ROUTES.ADMIN.AMENITIES}/${amenityId}/quota`, quota);
  }

  removeQuota(amenityId: string, quotaId: string): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(
      `${API_ROUTES.ADMIN.AMENITIES}/${amenityId}/quota/${quotaId}`,
    );
  }

  addBlockage(
    amenityId: string,
    blockage: {
      dayOfWeek?: number | null;
      specificDate?: string | null;
      startTime: string;
      endTime: string;
      reason?: string;
    },
  ): Observable<AmenityBlockage> {
    return this.http.post<AmenityBlockage>(
      `${API_ROUTES.ADMIN.AMENITIES}/${amenityId}/blockage`,
      blockage,
    );
  }

  removeBlockage(amenityId: string, blockageId: string): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(
      `${API_ROUTES.ADMIN.AMENITIES}/${amenityId}/blockage/${blockageId}`,
    );
  }

  // ---- Tier 2: Super Admin Role Assignment & Unblock ----

  updateUserRole(userId: string, role: UserRole): Observable<UserProfile> {
    return this.http.patch<UserProfile>(`${API_ROUTES.ADMIN.USERS}/${userId}/role`, { role });
  }

  unblockUser(userId: string): Observable<UserProfile> {
    return this.http.patch<UserProfile>(`${API_ROUTES.ADMIN.USERS}/${userId}/unblock`, {});
  }
}
