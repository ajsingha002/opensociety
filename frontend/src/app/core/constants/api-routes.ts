import { environment } from '../../../environments/environment';

const base = environment.apiUrl;

export const API_ROUTES = {
  AUTH: {
    SIGNUP: `${base}/users/signup`,
    LOGIN: `${base}/users/login`,
    ME: `${base}/users/me`,
    FORGOT_PASSWORD: `${base}/users/forgot-password`,
    VALIDATE_RESET_TOKEN: `${base}/users/reset-password/validate`,
    RESET_PASSWORD: `${base}/users/reset-password`,
  },
  AMENITIES: {
    BASE: `${base}/amenities`,
    MY_BOOKINGS: `${base}/amenities/my-bookings`,
    BOOKING: `${base}/amenities/booking`,
  },
  ADMIN: {
    BOOKINGS: `${base}/admin/bookings`,
    AMENITIES: `${base}/admin/amenities`,
    USERS: `${base}/admin/users`,
  },
};
