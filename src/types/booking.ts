import { TripStatus } from './database';

export type SeatLayoutPattern = '2x3' | '2x2' | '2x1' | 'sleeper_2x1' | 'custom';

export type SeatOccupancyStatus =
  | 'available'
  | 'selected'
  | 'booked'
  | 'locked_by_other';

export type PassengerGender =
  | 'male'
  | 'female'
  | 'other'
  | 'prefer_not_to_say';

export type BookingStatus =
  | 'pending_payment'
  | 'confirmed'
  | 'cancelled'
  | 'completed'
  | 'expired';

export type BookingPaymentStatus =
  | 'pending'
  | 'paid'
  | 'test_paid'
  | 'failed'
  | 'refund_pending'
  | 'refunded';

export type BookingPaymentMode = 'razorpay_live' | 'development_test';

export interface SeatCellDefinition {
  seatNumber: string;
  row: number;
  column: number;
  side: 'left' | 'right' | 'rear';
  isWindow: boolean;
  isAisle: boolean;
  seatType: 'seater' | 'sleeper_lower' | 'sleeper_upper';
}

export interface BusSeatConfigurationSpec {
  configCode: string;
  configName: string;
  layoutPattern: SeatLayoutPattern;
  totalSeats: number;
  leftColumns: number;
  rightColumns: number;
  rearRowSeats: number;
  hasSleeperBerths: boolean;
  isVerifiedConfig: boolean;
  seats: SeatCellDefinition[];
}

export interface BookableBusStopOption {
  route_stop_id: string;
  bus_stand_id: string;
  stand_code: string;
  stand_name: string;
  city: string;
  stop_sequence: number;
  scheduled_offset_minutes: number | null;
}

export interface BookableBusServiceItem {
  trip_id: string;
  trip_code: string;
  journey_date: string;
  trip_status: TripStatus;
  is_bookable: boolean;
  service_mode: 'daily_trip' | 'verified_timetable';
  bus_id: string | null;
  bus_registration_number: string | null;
  bus_type_id: string | null;
  bus_type_code: string | null;
  bus_type_name: string | null;
  depot_id: string;
  depot_name: string;
  route_id: string;
  route_code: string;
  route_name: string;
  service_name: string | null;
  timetable_code: string | null;
  operating_days: string[];
  scheduled_departure: string;
  scheduled_arrival: string;
  duration_minutes: number | null;
  boarding_stop_id: string;
  boarding_stand_id: string;
  boarding_stand_name: string;
  dropping_stop_id: string;
  dropping_stand_id: string;
  dropping_stand_name: string;
  total_seats: number | null;
  booked_seats_count: number;
  locked_seats_count: number;
  seat_layout_pattern: SeatLayoutPattern | null;
  has_verified_seat_config: boolean;
  base_fare_inr: number | null;
  reservation_fee_inr: number | null;
  fare_verified: boolean;
  stops: BookableBusStopOption[];
}

export interface TripSeatAvailabilitySnapshot {
  tripId: string;
  tripCode: string;
  journeyDate: string;
  tripStatus: TripStatus;
  busRegistrationNumber: string | null;
  busTypeCode: string | null;
  busTypeName: string | null;
  depotName: string;
  routeName: string;
  totalSeats: number;
  seatConfig: BusSeatConfigurationSpec;
  bookedSeats: string[];
  lockedByOtherSeats: string[];
  lockedByMeSeats: string[];
  myLockExpiresAt: string | null;
}

export interface SeatLockResponse {
  ok: boolean;
  tripId?: string;
  seatNumbers?: string[];
  lockToken?: string;
  expiresAt?: string;
  conflictSeats?: string[];
  error?: string;
}

export interface PassengerSeatInput {
  seatNumber: string;
  fullName: string;
  age: number;
  gender: PassengerGender;
}

export interface BookingPaymentConfigStatus {
  mode: BookingPaymentMode;
  razorpayConfigured: boolean;
  razorpayKeyId: string | null;
  notice: string;
}

export interface BookingPassengerRecord {
  id: string;
  seatNumber: string;
  fullName: string;
  age: number;
  gender: PassengerGender;
  passengerStatus: 'reserved' | 'confirmed' | 'cancelled';
}

export interface BookingCancellationRecord {
  cancelledByRole: 'passenger' | 'staff';
  cancellationReason: string | null;
  hoursBeforeDeparture: number | null;
  ruleLabel: string;
  refundPercentage: number;
  refundAmountInr: number;
  cancellationFeeInr: number;
  refundStatus: 'not_applicable' | 'test_refund_simulated' | 'refund_pending' | 'refunded';
  isConfigurablePolicyPreview: boolean;
  cancelledAt: string;
}

export interface PassengerBookingRecord {
  id: string;
  pnrNumber: string;
  tripId: string;
  tripCode: string;
  depotId: string;
  depotName: string;
  routeId: string;
  routeCode: string;
  routeName: string;
  busId: string | null;
  busRegistrationNumber: string | null;
  busTypeName: string | null;
  journeyDate: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  tripStatus: TripStatus;
  boardingStopId: string | null;
  droppingStopId: string | null;
  boardingStandName: string;
  droppingStandName: string;
  contactMobile: string;
  seatCount: number;
  baseFareTotalInr: number | null;
  reservationFeeTotalInr: number;
  totalAmountInr: number | null;
  fareVerified: boolean;
  bookingStatus: BookingStatus;
  paymentStatus: BookingPaymentStatus;
  paymentMode: BookingPaymentMode;
  ticketVerificationCode: string;
  qrPayload: string;
  bookedAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  passengers: BookingPassengerRecord[];
  cancellation: BookingCancellationRecord | null;
}

export interface ConfigurableCancellationRule {
  ruleCode: string;
  ruleLabel: string;
  minHoursBeforeDeparture: number;
  maxHoursBeforeDeparture: number | null;
  refundPercentage: number;
  flatFeeInr: number;
  isOfficialMsrtcPolicy: boolean;
  disclaimer: string;
}

export interface StaffTripReservationSummary {
  tripId: string;
  tripCode: string;
  journeyDate: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  tripStatus: TripStatus;
  depotId: string;
  depotName: string;
  routeCode: string;
  routeName: string;
  busRegistrationNumber: string | null;
  busTypeName: string | null;
  totalSeats: number;
  bookedSeats: number;
  availableSeats: number;
  confirmedBookingsCount: number;
  cancelledBookingsCount: number;
  bookings: Array<{
    bookingId: string;
    pnrNumber: string;
    bookingStatus: BookingStatus;
    paymentStatus: BookingPaymentStatus;
    paymentMode: BookingPaymentMode;
    boardingStandName: string;
    droppingStandName: string;
    contactMobileMasked: string;
    seatCount: number;
    totalAmountInr: number | null;
    bookedAt: string;
    passengers: BookingPassengerRecord[];
  }>;
}

export interface StaffReservationsWorkspaceSnapshot {
  fetchedAt: string;
  schemaPending: boolean;
  totalBookings: number;
  confirmedBookings: number;
  cancelledBookings: number;
  totalBookedSeats: number;
  trips: StaffTripReservationSummary[];
  warnings: string[];
}
