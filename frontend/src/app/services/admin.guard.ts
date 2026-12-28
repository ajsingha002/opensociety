import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from './auth.service';

export const adminGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (!authService.hasValidToken()) {
    return router.createUrlTree(['/login']);
  }

  if (authService.currentUser()) {
    return authService.isAdmin() ? true : router.createUrlTree(['/amenities']);
  }

  return authService.refreshProfile().pipe(
    map(() => (authService.isAdmin() ? true : router.createUrlTree(['/amenities']))),
  );
};

export const superAdminGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (!authService.hasValidToken()) {
    return router.createUrlTree(['/login']);
  }

  if (authService.currentUser()) {
    return authService.isSuperAdmin() ? true : router.createUrlTree(['/admin/bookings']);
  }

  return authService.refreshProfile().pipe(
    map(() => (authService.isSuperAdmin() ? true : router.createUrlTree(['/admin/bookings']))),
  );
};
