import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, of, tap, catchError } from 'rxjs';
import { jwtDecode } from 'jwt-decode';
import { API_ROUTES } from '../core/constants/api-routes';
import {
  LoginResponse,
  SignupResponse,
  UserProfile,
  UserRole,
} from '../core/models/society.models';

interface DecodedJwt {
  sub?: string;
  username?: string;
  role?: UserRole;
  exp?: number;
}

const TOKEN_KEY = 'token';
const USER_KEY = 'opensociety_user';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  private readonly _currentUser = signal<UserProfile | null>(this.readStoredUser());
  readonly currentUser = this._currentUser.asReadonly();

  readonly userRole = computed<UserRole>(() => {
    const user = this._currentUser();
    if (user?.role) return user.role;
    const decoded = this.decodeToken();
    return decoded?.role ?? 'RESIDENT';
  });

  readonly isAdmin = computed(
    () => this.userRole() === 'BOOKING_ADMIN' || this.userRole() === 'SUPER_ADMIN',
  );

  readonly isSuperAdmin = computed(() => this.userRole() === 'SUPER_ADMIN');

  readonly activeBlockUntil = computed<Date | null>(() => {
    const raw = this._currentUser()?.blockedUntil;
    if (!raw) return null;
    const date = new Date(raw);
    return date.getTime() > Date.now() ? date : null;
  });

  private readStoredUser(): UserProfile | null {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? (JSON.parse(raw) as UserProfile) : null;
    } catch {
      return null;
    }
  }

  private decodeToken(): DecodedJwt | null {
    const token = this.getToken();
    if (!token) return null;
    try {
      return jwtDecode<DecodedJwt>(token);
    } catch {
      return null;
    }
  }

  getToken(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  hasValidToken(): boolean {
    const decoded = this.decodeToken();
    if (!decoded?.exp) return false;
    return decoded.exp > Math.floor(Date.now() / 1000);
  }

  signup(userData: Record<string, unknown>): Observable<SignupResponse> {
    return this.http.post<SignupResponse>(API_ROUTES.AUTH.SIGNUP, userData);
  }

  login(credentials: { username: string; password: string }): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(API_ROUTES.AUTH.LOGIN, credentials).pipe(
      tap((res) => {
        if (res.access_token) {
          localStorage.setItem(TOKEN_KEY, res.access_token);
        }
        if (res.user) {
          this.setCurrentUser(res.user);
        }
      }),
    );
  }

  requestPasswordReset(email: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(API_ROUTES.AUTH.FORGOT_PASSWORD, { email });
  }

  validateResetToken(token: string): Observable<{ valid: boolean }> {
    const params = new HttpParams().set('token', token);
    return this.http.get<{ valid: boolean }>(API_ROUTES.AUTH.VALIDATE_RESET_TOKEN, { params });
  }

  resetPassword(token: string, newPassword: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(API_ROUTES.AUTH.RESET_PASSWORD, {
      token,
      newPassword,
    });
  }

  refreshProfile(): Observable<UserProfile | null> {
    if (!this.hasValidToken()) {
      return of(null);
    }
    return this.http.get<UserProfile>(API_ROUTES.AUTH.ME).pipe(
      tap((user) => this.setCurrentUser(user)),
      catchError(() => of(this._currentUser())),
    );
  }

  setCurrentUser(user: UserProfile | null): void {
    this._currentUser.set(user);
    if (user) {
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(USER_KEY);
    }
  }

  logout(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    this._currentUser.set(null);
    void this.router.navigate(['/login']);
  }
}
