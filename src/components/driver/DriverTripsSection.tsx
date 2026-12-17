import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bus,
  Calendar,
  ClipboardCheck,
  Clock,
  Lock,
  Radio,
  User,
} from 'lucide-react';
import { DriverAssignedTrip, DriverNavSection } from '../../types/driver';
import {
  DriverTripStatusTag,
  formatDriverDateLabel,
  formatDriverTime,
} from './driverUi';

type DriverTripFilterMode = 'all' | 'today' | 'upcoming' | 'completed' | 'date';

interface DriverTripsSectionProps {
  trips: DriverAssignedTrip[];
  todayDateIst: string;
  selectedTripId: string;
  onSelectTripAndNavigate: (tripId: string, section: DriverNavSection) => void;
}

export function DriverTripsSection({
  trips,
  todayDateIst,
  selectedTripId,
  onSelectTripAndNavigate,
}: DriverTripsSectionProps) {
  const [filterMode, setFilterMode] = useState<DriverTripFilterMode>('all');
  const [selectedDate, setSelectedDate] = useState<string>(todayDateIst);

  const filteredTrips = useMemo(() => {
    switch (filterMode) {
      case 'today':
        return trips.filter((t) => t.journeyDate === todayDateIst);
      case 'upcoming':
        return trips.filter(
          (t) =>
            (t.journeyDate > todayDateIst ||
              t.displayStatus === 'upcoming' ||
              t.displayStatus === 'ready_to_start') &&
            t.tripStatus !== 'completed' &&
            t.tripStatus !== 'cancelled'
        );
      case 'completed':
        return trips.filter((t) => t.tripStatus === 'completed');
      case 'date':
        return selectedDate
          ? trips.filter((t) => t.journeyDate === selectedDate)
          : trips;
      default:
        return trips;
    }
  }, [trips, filterMode, todayDateIst, selectedDate]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">My Assigned Trips</h1>
          <p className="mt-1 text-sm text-slate-600">
            Daily bus and route assignments strictly linked to your driver account. Buses and routes
            may vary by date.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 p-1">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'today', label: "Today's Trips" },
              { id: 'upcoming', label: 'Upcoming Trips' },
              { id: 'completed', label: 'Completed Trips' },
              { id: 'date', label: 'Date-wise' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`min-h-10 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filterMode === tab.id
                  ? 'bg-white text-navy-900 shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Date-wise filter picker */}
      {filterMode === 'date' && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <label
            htmlFor="driver-trip-date-filter"
            className="text-xs font-semibold text-navy-900"
          >
            Select Duty Date
          </label>
          <input
            id="driver-trip-date-filter"
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-navy-900 focus:border-navy-900 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setSelectedDate(todayDateIst)}
            className="min-h-11 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-100"
          >
            Today ({todayDateIst})
          </button>
        </div>
      )}

      {filteredTrips.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <Bus className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-navy-900">No Matching Assigned Trips</h2>
          <p className="mt-1 text-sm text-slate-600">
            No official MSRTC trips assigned to you match the selected filter.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredTrips.map((trip) => {
            const isSelected = trip.id === selectedTripId;
            const isHistorical =
              trip.tripStatus === 'completed' || trip.tripStatus === 'cancelled';

            return (
              <article
                key={trip.id}
                className={`rounded-xl border bg-white p-5 transition-colors ${
                  isSelected ? 'border-navy-900 ring-1 ring-navy-900/15' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-navy-900">{trip.routeName}</h2>
                      <DriverTripStatusTag status={trip.displayStatus} />
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-700">
                      {trip.startingStandName} → {trip.destinationStandName}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-mono font-semibold text-navy-900">
                        <Bus className="h-3.5 w-3.5 text-slate-500" />
                        {trip.busRegistrationNumber ?? 'Bus Pending'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Calendar className="h-3.5 w-3.5 text-slate-500" />
                        {formatDriverDateLabel(trip.journeyDate)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="h-3.5 w-3.5 text-slate-500" />
                        {formatDriverTime(trip.scheduledDeparture)} –{' '}
                        {formatDriverTime(trip.scheduledArrival)}
                      </span>
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="font-mono text-xs font-semibold text-slate-700">
                      Trip ID: {trip.tripCode}
                    </p>
                    <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-600">
                      <User className="h-3.5 w-3.5 text-slate-400" />
                      Conductor: {trip.conductorName ?? 'Not Assigned'}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <span>{trip.depotName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{trip.stops.length} official route stops</span>
                    {trip.latestInspection && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            trip.latestInspection.overallStatus === 'ready'
                              ? 'font-semibold text-emerald-800'
                              : 'font-semibold text-red-700'
                          }
                        >
                          {trip.latestInspection.overallStatus === 'ready'
                            ? 'Inspection: Ready'
                            : 'Inspection: Issue Flagged'}
                        </span>
                      </>
                    )}
                    {isHistorical && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-slate-500">
                          <Lock className="h-3 w-3" />
                          Read-only history
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onSelectTripAndNavigate(trip.id, DriverNavSection.TripDetails)
                      }
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap shrink-0"
                    >
                      Trip Details
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    {!isHistorical && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onSelectTripAndNavigate(trip.id, DriverNavSection.VehicleInspection)
                          }
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSelectTripAndNavigate(trip.id, DriverNavSection.LiveGps)
                          }
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <Radio className="h-3.5 w-3.5" />
                          Live GPS
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
