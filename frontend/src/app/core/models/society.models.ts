export type UserRole = 'RESIDENT' | 'BOOKING_ADMIN' | 'SUPER_ADMIN';
export type AccountStatus = 'PENDING_APPROVAL' | 'ACTIVE' | 'DEACTIVATED' | 'REJECTED';
export type ResidenceStatus = 'RESIDING_OWNER' | 'TENANT';
export type Wing = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
export type BookingStatus = 'CONFIRMED' | 'PENDING' | 'CANCELLED' | 'NO_SHOW';
export type QuotaPeriod = 'DAY' | 'WEEK' | 'MONTH';
export type NoShowWindowState = 'TOO_EARLY' | 'ELIGIBLE' | 'EXPIRED';

export interface UserProfile {
  id: string;
  username: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  dob?: string;
  residenceStatus: ResidenceStatus;
  wing: Wing;
  flatNumber: number;
  email?: string;
  phoneNumber?: string;
  role: UserRole;
  accountStatus?: AccountStatus;
  approvedBy?: string | null;
  approvedAt?: string | null;
  statusReason?: string | null;
  blockedUntil?: string | null;
  createdAt?: string;
}

export interface AdminUserListItem extends UserProfile {
  accountStatus: AccountStatus;
  totalBookings: number;
  noShowCount: number;
}

export interface AdminUserDetail extends AdminUserListItem {
  recentBookings: {
    id: string;
    startTime: string;
    endTime: string;
    status: BookingStatus;
    wasPromoted: boolean;
    amenity: { id: string; name: string };
  }[];
}

export interface LoginResponse {
  access_token: string;
  user: UserProfile;
}

export interface SignupResponse {
  user: UserProfile;
  message: string;
}

export interface AmenityConfig {
  id?: string;
  amenityId?: string;
  slotDuration: number;
  operationalStart: string;
  operationalEnd: string;
  openWindowDays: number;
  openWindowTime: string;
  penaltyHours: number;
  penaltyDays: number;
  weekendPenaltyDays: number;
}

export interface AmenityQuota {
  id: string;
  amenityId?: string;
  limit: number;
  period: QuotaPeriod;
}

export interface AmenityBlockage {
  id: string;
  amenityId?: string;
  dayOfWeek: number | null;
  specificDate: string | null;
  startTime: string;
  endTime: string;
  reason?: string | null;
}

export interface Amenity {
  id: string;
  name: string;
  description?: string | null;
  location?: string | null;
  capacity: number;
  config?: AmenityConfig | null;
  quotas?: AmenityQuota[];
  blockages?: AmenityBlockage[];
}

export interface AdminAmenity extends Amenity {
  upcomingBookingsCount: number;
}

export interface BookedSlotSummary {
  startTime: string;
  endTime: string;
  bookedCount: number;
  capacity: number;
  isFull: boolean;
  userBookingStatus: 'CONFIRMED' | 'PENDING' | null;
}

export interface UserBooking {
  id: string;
  startTime: string;
  endTime: string;
  status: BookingStatus;
  wasPromoted: boolean;
  wing: Wing;
  flatNumber: number;
  markedAsNoShowBy?: string | null;
  noShowMarkedAt?: string | null;
  markedAsNoShowByUser?: {
    id: string;
    firstName: string;
    lastName: string;
    username: string;
  } | null;
  amenity: Amenity;
}

export interface AdminBooking {
  id: string;
  startTime: string;
  endTime: string;
  status: BookingStatus;
  wasPromoted: boolean;
  wing: Wing;
  flatNumber: number;
  markedAsNoShowBy?: string | null;
  noShowMarkedAt?: string | null;
  markedAsNoShowByUser?: {
    id: string;
    firstName: string;
    lastName: string;
    username: string;
  } | null;
  amenity: {
    id: string;
    name: string;
    location?: string | null;
    config?: {
      penaltyDays: number;
      weekendPenaltyDays: number;
    } | null;
  };
  user: {
    id: string;
    username: string;
    firstName: string;
    lastName: string;
    wing: Wing;
    flatNumber: number;
    phoneNumber: string;
    blockedUntil?: string | null;
  };
  noShowEligibleAt: string;
  noShowExpiresAt: string;
  noShowWindowState: NoShowWindowState;
  canMarkNoShow: boolean;
  applicablePenaltyDays: number;
}

export interface NoShowResult {
  booking: AdminBooking;
  penaltyApplied: boolean;
  penaltyDays: number;
  blockedUntil: string | null;
  penaltyWaivedReason: string | null;
}

export interface CreateAmenityPayload {
  name: string;
  description?: string;
  location?: string;
  capacity?: number;
  config?: Partial<AmenityConfig>;
  quotas?: { limit: number; period: QuotaPeriod }[];
  blockages?: {
    dayOfWeek?: number | null;
    specificDate?: string | null;
    startTime: string;
    endTime: string;
    reason?: string;
  }[];
}
