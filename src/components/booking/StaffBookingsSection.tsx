import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bus,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Ticket,
  Users,
} from 'lucide-react';
import { StaffReservationsWorkspaceSnapshot } from '../../types/booking';
import { fetchStaffReservationsSnapshot } from '../../services/bookingService';
import { formatDateTime, formatTimeOnly } from '../corporation/corporationUi';

interface StaffBookingsSectionProps {
  scopeLabel: string;
}

export function StaffBookingsSection({ scopeLabel }: StaffBookingsSectionProps) {
  const [snapshot, setSnapshot] = useState<StaffReservationsWorkspaceSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'cancelled'>('all');
  const [expandedTripIds, setExpandedTripIds] = useState<Record<string, boolean>>({});

  const loadSnapshot = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchStaffReservationsSnapshot();
      setSnapshot(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load reservation manifests for your authorized scope.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const filteredTrips = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();

    return snapshot.trips.filter((trip) => {
      if (dateFilter && trip.journeyDate !== dateFilter) {
        return false;
      }
      if (statusFilter === 'confirmed' && trip.confirmedBookingsCount === 0) {
        return false;
      }
      if (statusFilter === 'cancelled' && trip.cancelledBookingsCount === 0) {
        return false;
      }
      if (!q) return true;

      const tripMatches =
        trip.tripCode.toLowerCase().includes(q) ||
        trip.routeName.toLowerCase().includes(q) ||
        trip.routeCode.toLowerCase().includes(q) ||
        trip.depotName.toLowerCase().includes(q) ||
        (trip.busRegistrationNumber ?? '').toLowerCase().includes(q);

      if (tripMatches) return true;

      return trip.bookings.some(
        (b) =>
          b.pnrNumber.toLowerCase().includes(q) ||
          b.passengers.some((p) => p.fullName.toLowerCase().includes(q))
      );
    });
  }, [snapshot, searchQuery, dateFilter, statusFilter]);

  function toggleTripExpand(tripId: string) {
    setExpandedTripIds((prev) => ({
      ...prev,
      [tripId]: !prev[tripId],
    }));
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-navy-900">
              Online Seat Reservations &amp; Boarding Lists
            </h2>
            <span className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-navy-900">
              <ShieldCheck className="h-3.5 w-3.5 text-navy-700" aria-hidden="true" />
              {scopeLabel}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Trip-wise reservation counts, seat availability, booking status, and verified
            passenger boarding lists scoped strictly to your authorized MSRTC hierarchy.
          </p>
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={() => void loadSnapshot()}
          className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Refresh Reservations
        </button>
      </div>

      {/* KPI Summary Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Total Bookings
          </p>
          <p className="mt-1.5 text-2xl font-bold text-navy-900 tabular-nums">
            {snapshot?.totalBookings ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Confirmed Bookings
          </p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-800 tabular-nums">
            {snapshot?.confirmedBookings ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Cancelled Bookings
          </p>
          <p className="mt-1.5 text-2xl font-bold text-red-700 tabular-nums">
            {snapshot?.cancelledBookings ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Active Booked Seats
          </p>
          <p className="mt-1.5 text-2xl font-bold text-navy-900 tabular-nums">
            {snapshot?.totalBookedSeats ?? 0}
          </p>
        </div>
      </div>

      {/* Schema Pending / Error / Warnings */}
      {snapshot?.schemaPending && (
        <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-navy-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold">Phase 10 Reservation Schema Migration Pending</p>
            <p className="mt-1 text-slate-700">
              Apply{' '}
              <code className="font-mono font-semibold">
                20261206000300_phase10_online_seat_booking_and_reservations.sql
              </code>{' '}
              in Supabase to display live trip reservations and passenger boarding manifests.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-800"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-6">
            <Search
              className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by PNR, trip code, bus number, route, depot, or passenger name…"
              className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900"
            />
          </div>

          <div className="md:col-span-3">
            <input
              type="date"
              aria-label="Filter by journey date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 tabular-nums"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filter by booking status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'confirmed' | 'cancelled')
              }
              className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
            >
              <option value="all">All Reservation Statuses</option>
              <option value="confirmed">Trips with Confirmed Bookings</option>
              <option value="cancelled">Trips with Cancelled Bookings</option>
            </select>
          </div>
        </div>
      </div>

      {/* Trip-wise Reservations & Expandable Passenger Boarding Lists */}
      {isLoading ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-navy-800" aria-hidden="true" />
          Loading authorized reservation manifests…
        </div>
      ) : filteredTrips.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <Ticket className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
          <p className="mt-2 text-sm font-semibold text-navy-900">
            No reservations found for the selected filters
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Verified passenger reservations will appear here automatically as bookings are
            confirmed for trips in your authorized scope.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredTrips.map((trip) => {
            const isExpanded = Boolean(expandedTripIds[trip.tripId]);
            return (
              <div
                key={trip.tripId}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white"
              >
                <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold text-navy-900 tabular-nums">
                        <Bus className="h-4 w-4 text-navy-700" aria-hidden="true" />
                        {trip.busRegistrationNumber ?? 'Unassigned Bus'}
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        ({trip.tripCode})
                      </span>
                      <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {trip.depotName}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-800">
                      {trip.routeName}{' '}
                      <span className="text-xs font-normal text-slate-500 tabular-nums">
                        · {trip.journeyDate} · Dep {formatTimeOnly(trip.scheduledDeparture)}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex items-center gap-3 text-xs tabular-nums">
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-900">
                        Booked: {trip.bookedSeats} / {trip.totalSeats}
                      </span>
                      <span className="rounded border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-navy-900">
                        Available: {trip.availableSeats}
                      </span>
                      <span className="text-slate-600">
                        {trip.confirmedBookingsCount} confirmed ·{' '}
                        {trip.cancelledBookingsCount} cancelled
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleTripExpand(trip.tripId)}
                      aria-expanded={isExpanded}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-blue-50"
                    >
                      <Users className="h-3.5 w-3.5" aria-hidden="true" />
                      Boarding List
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-200 bg-slate-50/60 p-4">
                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2.5 font-semibold">PNR</th>
                            <th className="px-3 py-2.5 font-semibold">Seat</th>
                            <th className="px-3 py-2.5 font-semibold">Passenger</th>
                            <th className="px-3 py-2.5 font-semibold">Boarding → Dropping</th>
                            <th className="px-3 py-2.5 font-semibold">Contact (Masked)</th>
                            <th className="px-3 py-2.5 font-semibold">Booking / Payment</th>
                            <th className="px-3 py-2.5 font-semibold">Booked At</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-800">
                          {trip.bookings.flatMap((booking) =>
                            booking.passengers.map((passenger) => (
                              <tr key={`${booking.bookingId}-${passenger.id}`}>
                                <td className="px-3 py-2.5 font-mono font-semibold text-navy-900">
                                  {booking.pnrNumber}
                                </td>
                                <td className="px-3 py-2.5 font-bold text-navy-900 tabular-nums">
                                  {passenger.seatNumber}
                                </td>
                                <td className="px-3 py-2.5">
                                  <span className="font-semibold text-slate-900">
                                    {passenger.fullName}
                                  </span>
                                  <span className="ml-1.5 text-slate-500">
                                    ({passenger.age},{' '}
                                    {passenger.gender.replace(/_/g, ' ')})
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-slate-700">
                                  {booking.boardingStandName} → {booking.droppingStandName}
                                </td>
                                <td className="px-3 py-2.5 font-mono text-slate-600">
                                  {booking.contactMobileMasked}
                                </td>
                                <td className="px-3 py-2.5">
                                  <span
                                    className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-semibold capitalize ${
                                      booking.bookingStatus === 'confirmed'
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                                        : 'border-red-200 bg-red-50 text-red-800'
                                    }`}
                                  >
                                    {booking.bookingStatus.replace('_', ' ')}
                                  </span>
                                  <span className="ml-1.5 text-[11px] text-slate-500">
                                    ({booking.paymentStatus.replace('_', ' ')})
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-slate-600 tabular-nums">
                                  {formatDateTime(booking.bookedAt)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
