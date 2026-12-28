import { Routes } from '@angular/router';
import { LoginComponent } from './components/login/login';
import { RegisterComponent } from './components/register/register';
import { MainLayoutComponent } from './components/main-layout/main-layout';
import { authGuard } from './services/auth.guard';
import { adminGuard, superAdminGuard } from './services/admin.guard';

export const routes: Routes = [
  { path: 'login', component: LoginComponent },
  { path: 'register', component: RegisterComponent },
  {
    path: 'forgot-password',
    loadComponent: () =>
      import('./components/forgot-password/forgot-password').then((m) => m.ForgotPasswordComponent),
  },
  {
    path: 'reset-password',
    loadComponent: () =>
      import('./components/reset-password/reset-password').then((m) => m.ResetPasswordComponent),
  },
  {
    path: '',
    component: MainLayoutComponent,
    canActivate: [authGuard],
    children: [
      {
        path: 'amenities',
        children: [
          {
            path: '',
            loadComponent: () =>
              import('./amenities/amenity-list/amenity-list').then((m) => m.AmenityListComponent),
          },
          {
            path: 'book/:id',
            loadComponent: () =>
              import('./amenities/booking-form/booking-form').then((m) => m.BookingFormComponent),
          },
          {
            path: 'my-bookings',
            loadComponent: () =>
              import('./amenities/my-bookings/my-bookings').then((m) => m.MyBookingsComponent),
          },
        ],
      },
      {
        path: 'admin',
        canActivate: [adminGuard],
        loadComponent: () =>
          import('./admin/admin-shell/admin-shell').then((m) => m.AdminShellComponent),
        children: [
          {
            path: 'bookings',
            loadComponent: () =>
              import('./admin/admin-bookings/admin-bookings').then((m) => m.AdminBookingsComponent),
          },
          {
            path: 'users',
            loadComponent: () =>
              import('./admin/admin-users/admin-users').then((m) => m.AdminUsersComponent),
          },
          {
            path: 'amenities',
            canActivate: [superAdminGuard],
            loadComponent: () =>
              import('./admin/admin-amenities/admin-amenities').then(
                (m) => m.AdminAmenitiesComponent,
              ),
          },
          { path: '', redirectTo: 'bookings', pathMatch: 'full' },
        ],
      },
      { path: '', redirectTo: 'amenities', pathMatch: 'full' },
    ],
  },
  { path: '**', redirectTo: 'login' },
];
