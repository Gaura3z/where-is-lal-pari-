import { AlertTriangle, MapPinOff, Wrench, XCircle } from 'lucide-react';
import { CorporationSnapshot } from '../../types/corporation';
import {
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  formatTimeOnly,
  SectionHeader,
  StatusText,
} from './corporationUi';
import { StaffLiveEtaPanel } from '../live/StaffLiveEtaPanel';

interface DelaysIncidentsSectionProps {
  snapshot: CorporationSnapshot;
}

export function DelaysIncidentsSection({ snapshot }: DelaysIncidentsSectionProps) {
  const delayedTrips = snapshot.trips.filter((t) => t.trip_status === 'delayed');
  const cancelledTrips = snapshot.trips.filter((t) => t.trip_status === 'cancelled');
  const runningTrips = snapshot.trips.filter((t) =>
    ['boarding', 'departed', 'in_transit'].includes(t.trip_status)
  );
  const tripsWithIncidentNotes = snapshot.trips.filter(
    (t) => t.notes && t.notes.trim().length > 0
  );
  const maintenanceDisruptions = snapshot.buses.filter(
    (b) => b.operational_status === 'maintenance' || b.operational_status === 'out_of_service'
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Delays, Incidents & Service Disruptions"
        subtitle="Real-time database visibility into delayed services, cancellations, logged incident notes, and maintenance fleet impact."
      />

      {/* Phase 8 Live ETA, Delay Detection & Route Progress */}
      <StaffLiveEtaPanel
        scopeLabel="MSRTC Corporation Fleet"
        depotId={null}
        trips={snapshot.trips}
        routes={snapshot.routes}
        busStands={snapshot.busStands}
        todayIsoDate={snapshot.todayIsoDate}
        canConfirmStopEvents={true}
      />

      {/* Explicit Honesty Banner on Live GPS */}
      <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
        <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
        <p>
          <strong className="text-navy-900">Live GPS Integrity Rule:</strong> Dynamic ETAs and
          delay classifications update automatically when verified driver mobile GPS or confirmed
          stop arrivals exist. Trips without a valid recent GPS reading honestly display{' '}
          <strong className="font-mono text-navy-900">Live location temporarily unavailable.</strong>
        </p>
      </div>

      {/* Top Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Delayed Trips</span>
            <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-amber-800 tabular-nums">
            {delayedTrips.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Cancelled Trips</span>
            <XCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-red-700 tabular-nums">
            {cancelledTrips.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Logged Incident Notes</span>
            <AlertTriangle className="h-4 w-4 text-navy-800" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-navy-900 tabular-nums">
            {tripsWithIncidentNotes.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">
              Maintenance / Out-of-Service Buses
            </span>
            <Wrench className="h-4 w-4 text-amber-700" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-navy-900 tabular-nums">
            {maintenanceDisruptions.length}
          </p>
        </div>
      </div>

      {/* Delayed & Cancelled Services Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <h3 className="text-sm font-bold text-navy-900">
            Delayed & Cancelled Services ({delayedTrips.length + cancelledTrips.length})
          </h3>
          <p className="text-xs text-slate-600">
            Trips flagged as delayed or cancelled in the database.
          </p>
        </div>

        {delayedTrips.length + cancelledTrips.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No delayed or cancelled services recorded"
              description="All currently logged trips are on schedule or no disruption statuses have been reported."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-white text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Trip Code</th>
                  <th className="px-4 py-3">Route & Depot</th>
                  <th className="px-4 py-3">Bus</th>
                  <th className="px-4 py-3">Date & Sched. Dep.</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Live Location</th>
                  <th className="px-4 py-3">Incident Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...delayedTrips, ...cancelledTrips].map((trip) => (
                  <tr key={trip.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-navy-900">
                      {trip.trip_code}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-navy-900">{trip.routeName}</p>
                      <p className="text-xs text-slate-500">
                        {trip.depotName} · {trip.divisionName}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {trip.busRegistrationNumber ?? 'Unassigned'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {formatIsoDate(trip.journey_date)} · {formatTimeOnly(trip.scheduled_departure)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={trip.trip_status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500 whitespace-nowrap">
                      Location unavailable
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 max-w-xs">
                      {trip.notes?.trim() || 'No incident notes logged'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Running Trips & Maintenance Disruptions Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
            <h3 className="text-sm font-bold text-navy-900">
              Active Running Services ({runningTrips.length})
            </h3>
            <p className="text-xs text-slate-600">
              Boarding, departed, and in-transit services (live GPS not yet attached).
            </p>
          </div>
          <div className="p-4">
            {runningTrips.length === 0 ? (
              <EmptyStateBlock
                title="No running services active"
                description="No trips are currently marked boarding, departed, or in transit."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {runningTrips.map((trip) => (
                  <div
                    key={trip.id}
                    className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-navy-900 truncate">
                        {trip.routeName}
                      </p>
                      <p className="font-mono text-xs text-slate-600">
                        {trip.trip_code} · {trip.busRegistrationNumber ?? 'Bus unassigned'} ·{' '}
                        {trip.depotName}
                      </p>
                    </div>
                    <div className="flex flex-col items-start gap-1 sm:items-end shrink-0">
                      <StatusText status={trip.trip_status} />
                      <span className="font-mono text-[11px] text-slate-500">
                        Location unavailable
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
            <h3 className="text-sm font-bold text-navy-900">
              Maintenance-Related Fleet Disruptions ({maintenanceDisruptions.length})
            </h3>
            <p className="text-xs text-slate-600">
              Vehicles currently held in maintenance or marked out of service.
            </p>
          </div>
          <div className="p-4">
            {maintenanceDisruptions.length === 0 ? (
              <EmptyStateBlock
                title="No fleet maintenance disruptions"
                description="No registered buses are currently flagged under maintenance or out of service."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {maintenanceDisruptions.map((bus) => (
                  <div
                    key={bus.id}
                    className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-bold text-navy-900">
                        {bus.registration_number}
                      </p>
                      <p className="text-xs text-slate-600">
                        {bus.depotName} ({bus.divisionName}) · {bus.busTypeName}
                      </p>
                    </div>
                    <div className="flex flex-col items-start gap-1 sm:items-end shrink-0">
                      <StatusText
                        status={bus.operational_status}
                        label={
                          bus.operational_status === 'maintenance'
                            ? 'Under Maintenance'
                            : 'Out of Service'
                        }
                      />
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        Updated {formatDateTime(bus.updated_at)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
