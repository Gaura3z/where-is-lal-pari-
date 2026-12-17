import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bus,
  Calendar,
  Clock,
  Lock,
  MapPin,
  Radio,
  User,
} from 'lucide-react';
import {
  ConductorAssignedTrip,
  ConductorNavSection,
} from '../../types/conductor';
import {
  formatConductorDateLabel,
  formatConductorTime,
  TripStatusTag,
} from './conductorUi';

type TripFilterMode = 'all' | 'today' | 'active' | 'upcoming' | 'completed';

interface ConductorTripsSectionProps {
  trips: ConductorAssignedTrip[];
  todayDateIst: string;
  selectedTripId: string;
  onSelectTripAndNavigate: (tripId: string, section: ConductorNavSection) => void;
}

export function ConductorTripsSection({
  trips,
  todayDateIst,
  selectedTripId,
  onSelectTripAndNavigate,
}: ConductorTripsSectionProps) {
  const [filterMode, setFilterMode] = useState<TripFilterMode>('all');

  const filteredTrips = useMemo(() => {
    switch (filterMode) {
      case 'today':
        return trips.filter((t) => t.journeyDate === todayDateIst);
      case 'active':
        return trips.filter((t) =>
          ['boarding', 'departed', 'in_transit', 'delayed'].includes(t.tripStatus)
        );
      case 'upcoming':
        return trips.filter(
          (t) => t.journeyDate > todayDateIst && t.tripStatus !== 'cancelled'
        );
      case 'completed':
        return trips.filter((t) => t.tripStatus === 'completed');
      default:
        return trips;
    }
  }, [trips, filterMode, todayDateIst]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">My Assigned Trips</h1>
          <p className="mt-1 text-sm text-slate-600">
            Date-specific bus trips officially assigned to your staff ID by Depot Operations.
          </p>
        </div>

        {/* Interactive Filter Segmented Control */}
        <div
          role="group"
          aria-label="Filter assigned trips"
          className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'today', label: 'Today' },
              { id: 'active', label: 'Active' },
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'completed', label: 'Completed' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`min-h-9 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                filterMode === tab.id
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Security Scope Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-slate-700">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
        <p>
          You can only view and operate trips explicitly assigned to your conductor
          account. Bus and crew assignments are date-specific and managed strictly by
          authorized Depot Operations officers.
        </p>
      </div>

      {filteredTrips.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <p className="text-base font-semibold text-navy-900">
            No assigned trips match this filter
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Switch to &ldquo;All&rdquo; or check with your Depot Operations desk for
            upcoming duty schedules.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredTrips.map((trip) => {
            const isSelected = trip.id === selectedTripId;
            return (
              <article
                key={trip.id}
                className={`rounded-xl border bg-white p-5 transition-colors ${
                  isSelected ? 'border-navy-800' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1.5 font-mono text-base font-bold text-navy-900 tabular-nums">
                      <Bus className="h-4 w-4 text-navy-800" aria-hidden="true" />
                      {trip.busRegistrationNumber ?? 'Bus Unassigned'}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">
                      Trip Code: {trip.tripCode}
                    </p>
                  </div>
                  <TripStatusTag status={trip.displayStatus} />
                </div>

                <h2 className="mt-3 text-base font-bold text-slate-900">
                  {trip.routeName}
                </h2>

                <div className="mt-2 space-y-1.5 text-xs text-slate-600">
                  <p className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span>
                      <strong className="font-semibold text-slate-800">
                        {trip.startingStandName}
                      </strong>{' '}
                      →{' '}
                      <strong className="font-semibold text-slate-800">
                        {trip.destinationStandName}
                      </strong>
                    </span>
                  </p>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {formatConductorDateLabel(trip.journeyDate)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      Dep: {formatConductorTime(trip.scheduledDeparture)} · Arr:{' '}
                      {formatConductorTime(trip.scheduledArrival)}
                    </span>
                  </p>
                  <p className="flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span>
                      Driver:{' '}
                      <strong className="font-semibold text-slate-800">
                        {trip.driverName ?? 'Not assigned yet'}
                      </strong>
                    </span>
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() =>
                      onSelectTripAndNavigate(trip.id, ConductorNavSection.TripDetails)
                    }
                    className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
                  >
                    Open Trip Details
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  {trip.tripStatus !== 'completed' && trip.tripStatus !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectTripAndNavigate(trip.id, ConductorNavSection.LiveLocation)
                      }
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                      Live GPS
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
