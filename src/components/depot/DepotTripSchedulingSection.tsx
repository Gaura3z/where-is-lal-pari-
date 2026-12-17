import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Route as RouteIcon,
} from 'lucide-react';
import { BusStandRecord } from '../../types/database';
import { DepotOpsSnapshot } from '../../types/depotOperations';
import {
  checkTripAssignmentConflicts,
  createDepotRouteWithStops,
  createDepotTrip,
  createOperationalBusStand,
  ensureStandardBusStands,
} from '../../services/depotOperationsService';
import {
  EmptyStateBlock,
  formatIsoDate,
  formatTimeOnly,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotTripSchedulingSectionProps {
  snapshot: DepotOpsSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
  onNavigateToRoutes?: () => void;
}

function addMinutesToLocalDateTime(dateIso: string, timeHHMM: string, addMinutes: number): string {
  const base = new Date(`${dateIso}T${timeHHMM}`);
  if (Number.isNaN(base.getTime())) return `${dateIso}T12:00`;
  const next = new Date(base.getTime() + addMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}T${pad(
    next.getHours()
  )}:${pad(next.getMinutes())}`;
}

export function DepotTripSchedulingSection({
  snapshot,
  onDataChanged,
  onNavigateToRoutes,
}: DepotTripSchedulingSectionProps) {
  const activeRoutes = useMemo(
    () => snapshot.routes.filter((r) => r.status === 'active'),
    [snapshot.routes]
  );
  const activeBuses = useMemo(
    () => snapshot.buses.filter((b) => b.operational_status === 'active'),
    [snapshot.buses]
  );
  const activeDrivers = useMemo(
    () => snapshot.drivers.filter((d) => d.status === 'active'),
    [snapshot.drivers]
  );
  const activeConductors = useMemo(
    () => snapshot.conductors.filter((c) => c.status === 'active'),
    [snapshot.conductors]
  );

  const [serviceDate, setServiceDate] = useState(snapshot.todayIsoDate);
  const [routeId, setRouteId] = useState(activeRoutes[0]?.id ?? '');
  const [tripCode, setTripCode] = useState('');
  const [busId, setBusId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [conductorId, setConductorId] = useState('');
  const [scheduledDeparture, setScheduledDeparture] = useState(
    `${snapshot.todayIsoDate}T08:00`
  );
  const [scheduledArrival, setScheduledArrival] = useState(
    `${snapshot.todayIsoDate}T11:30`
  );
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Quick Create Route modal state (unlocks Daily Trip Scheduling for brand-new depots)
  const [quickRouteOpen, setQuickRouteOpen] = useState(false);
  const [availableStands, setAvailableStands] = useState<BusStandRecord[]>(snapshot.busStands);
  const [isLoadingStands, setIsLoadingStands] = useState(false);
  const [qrSourceId, setQrSourceId] = useState('');
  const [qrDestId, setQrDestId] = useState('');
  const [qrCode, setQrCode] = useState('');
  const [qrName, setQrName] = useState('');
  const [qrDistance, setQrDistance] = useState('');
  const [qrDuration, setQrDuration] = useState('180');
  const [qrSaving, setQrSaving] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);

  const [showAddStand, setShowAddStand] = useState(false);
  const [newStandName, setNewStandName] = useState('');
  const [newStandCity, setNewStandCity] = useState('');
  const [addingStand, setAddingStand] = useState(false);

  const canManageTrips = snapshot.permissions.canManageTrips;
  const depotId = snapshot.depot?.id ?? '';
  const depotCode = snapshot.depot?.code ?? 'DEP';
  const depotName = snapshot.depot?.name ?? 'this depot';

  useEffect(() => {
    setAvailableStands(snapshot.busStands);
  }, [snapshot.busStands]);

  useEffect(() => {
    if (activeRoutes.length === 0) {
      if (routeId) setRouteId('');
      return;
    }
    if (!activeRoutes.some((r) => r.id === routeId)) {
      setRouteId(activeRoutes[0].id);
    }
  }, [activeRoutes, routeId]);

  const applySuggestedRouteMeta = (
    standsList: BusStandRecord[],
    srcId: string,
    dstId: string
  ) => {
    const src = standsList.find((s) => s.id === srcId);
    const dst = standsList.find((s) => s.id === dstId);
    if (!src || !dst) return;
    const srcShort = src.name.replace(/\s+bus stand$/i, '').trim();
    const dstShort = dst.name.replace(/\s+bus stand$/i, '').trim();
    setQrName(`${srcShort} – ${dstShort}`);
    const sPart = srcShort.replace(/[^A-Z0-9]/gi, '').slice(0, 3).toUpperCase() || 'ORG';
    const dPart = dstShort.replace(/[^A-Z0-9]/gi, '').slice(0, 3).toUpperCase() || 'DST';
    setQrCode(`RT-${sPart}-${dPart}`);
  };

  const openQuickRouteModal = async () => {
    setQrError(null);
    setShowAddStand(false);
    setQuickRouteOpen(true);

    let stands = snapshot.busStands;
    if (stands.length < 2) {
      setIsLoadingStands(true);
      try {
        stands = await ensureStandardBusStands();
        setAvailableStands(stands);
      } catch (err) {
        setQrError(
          err instanceof Error
            ? err.message
            : 'Unable to load standard MSRTC bus stands automatically.'
        );
      } finally {
        setIsLoadingStands(false);
      }
    }

    if (stands.length >= 2) {
      const homeStand =
        stands.find((s) => s.depot_id === depotId) ??
        stands.find((s) =>
          s.name.toLowerCase().includes(depotName.replace(/\s+depot$/i, '').trim().toLowerCase())
        ) ??
        stands[0];
      const destStand = stands.find((s) => s.id !== homeStand.id) ?? stands[1];
      setQrSourceId(homeStand.id);
      setQrDestId(destStand.id);
      applySuggestedRouteMeta(stands, homeStand.id, destStand.id);
    }
  };

  const handleQuickAddStand = async () => {
    if (newStandName.trim().length < 2 || newStandCity.trim().length < 2) {
      setQrError('Enter both bus stand name and city (at least 2 characters each).');
      return;
    }
    setAddingStand(true);
    setQrError(null);
    try {
      const created = await createOperationalBusStand({
        name: newStandName.trim(),
        city: newStandCity.trim(),
      });
      const nextStands = [...availableStands, created].sort((a, b) =>
        a.name.localeCompare(b.name)
      );
      setAvailableStands(nextStands);
      if (!qrSourceId) {
        setQrSourceId(created.id);
      } else {
        setQrDestId(created.id);
        applySuggestedRouteMeta(nextStands, qrSourceId, created.id);
      }
      setNewStandName('');
      setNewStandCity('');
      setShowAddStand(false);
    } catch (err) {
      setQrError(err instanceof Error ? err.message : 'Unable to add bus stand.');
    } finally {
      setAddingStand(false);
    }
  };

  const handleQuickCreateRoute = async (e: FormEvent) => {
    e.preventDefault();
    if (!depotId) return;
    if (!qrSourceId || !qrDestId || qrSourceId === qrDestId) {
      setQrError('Select two different origin and destination bus stands.');
      return;
    }
    if (qrCode.trim().length < 2 || qrName.trim().length < 2) {
      setQrError('Route code and route name must be at least 2 characters.');
      return;
    }
    setQrSaving(true);
    setQrError(null);
    try {
      await createDepotRouteWithStops(depotId, {
        route_code: qrCode,
        route_name: qrName,
        source_stand_id: qrSourceId,
        destination_stand_id: qrDestId,
        distance_km: qrDistance ? Number(qrDistance) : null,
        estimated_duration_minutes: qrDuration ? Number(qrDuration) : null,
        status: 'active',
        stops: [],
      });
      setQuickRouteOpen(false);
      await onDataChanged(
        `Created active depot route "${qrName.trim()}". You can now schedule a trip and assign your bus and crew.`
      );
    } catch (err) {
      setQrError(err instanceof Error ? err.message : 'Unable to create depot route.');
    } finally {
      setQrSaving(false);
    }
  };

  const selectedRoute = useMemo(
    () => activeRoutes.find((r) => r.id === routeId) ?? null,
    [activeRoutes, routeId]
  );

  const sameDateTrips = useMemo(
    () => snapshot.trips.filter((t) => t.journey_date === serviceDate),
    [snapshot.trips, serviceDate]
  );

  // Real-time conflict evaluation
  const conflictResult = useMemo(() => {
    const dep = new Date(scheduledDeparture);
    const arr = new Date(scheduledArrival);
    if (Number.isNaN(dep.getTime()) || Number.isNaN(arr.getTime())) {
      return { hasConflict: false, messages: [] };
    }
    return checkTripAssignmentConflicts(
      snapshot.trips,
      snapshot.buses,
      snapshot.employees,
      {
        journey_date: serviceDate,
        scheduled_departure: dep.toISOString(),
        scheduled_arrival: arr.toISOString(),
        bus_id: busId || null,
        driver_id: driverId || null,
        conductor_id: conductorId || null,
      }
    );
  }, [
    snapshot.trips,
    snapshot.buses,
    snapshot.employees,
    serviceDate,
    scheduledDeparture,
    scheduledArrival,
    busId,
    driverId,
    conductorId,
  ]);

  // Identify busy bus/driver/conductor IDs for the selected time window so dropdown labels warn operators immediately
  const busyResourceSets = useMemo(() => {
    const busyBuses = new Set<string>();
    const busyDrivers = new Set<string>();
    const busyConductors = new Set<string>();
    const depMs = new Date(scheduledDeparture).getTime();
    const arrMs = new Date(scheduledArrival).getTime();
    if (Number.isNaN(depMs) || Number.isNaN(arrMs) || arrMs <= depMs) {
      return { busyBuses, busyDrivers, busyConductors };
    }
    for (const trip of sameDateTrips) {
      if (trip.trip_status === 'cancelled' || trip.trip_status === 'completed') continue;
      const exDep = new Date(trip.scheduled_departure).getTime();
      const exArr = new Date(trip.scheduled_arrival).getTime();
      if (depMs < exArr && arrMs > exDep) {
        if (trip.bus_id) busyBuses.add(trip.bus_id);
        if (trip.driver_id) busyDrivers.add(trip.driver_id);
        if (trip.conductor_id) busyConductors.add(trip.conductor_id);
      }
    }
    return { busyBuses, busyDrivers, busyConductors };
  }, [sameDateTrips, scheduledDeparture, scheduledArrival]);

  const handleDateChange = (nextDate: string) => {
    setServiceDate(nextDate);
    const depTime = scheduledDeparture.split('T')[1] ?? '08:00';
    const duration = selectedRoute?.estimated_duration_minutes ?? 180;
    setScheduledDeparture(`${nextDate}T${depTime}`);
    setScheduledArrival(addMinutesToLocalDateTime(nextDate, depTime, duration));
  };

  const handleRouteChange = (nextRouteId: string) => {
    setRouteId(nextRouteId);
    const nextRoute = activeRoutes.find((r) => r.id === nextRouteId);
    if (nextRoute?.estimated_duration_minutes) {
      const depTime = scheduledDeparture.split('T')[1] ?? '08:00';
      setScheduledArrival(
        addMinutesToLocalDateTime(serviceDate, depTime, nextRoute.estimated_duration_minutes)
      );
    }
  };

  const suggestTripCode = () => {
    const depHHMM = (scheduledDeparture.split('T')[1] ?? '08:00').replace(':', '');
    const rCode = selectedRoute?.route_code?.replace(/[^A-Z0-9]/gi, '').slice(0, 6) || depotCode;
    setTripCode(`TRP-${rCode}-${depHHMM}`.toUpperCase());
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageTrips || !depotId) return;
    setSubmitError(null);

    if (!tripCode.trim() || tripCode.trim().length < 2) {
      setSubmitError('Enter a unique trip code for this service date.');
      return;
    }
    if (!routeId) {
      setSubmitError('Select an active depot route.');
      return;
    }
    if (conflictResult.hasConflict) {
      setSubmitError(conflictResult.messages[0]);
      return;
    }

    const depDate = new Date(scheduledDeparture);
    const arrDate = new Date(scheduledArrival);
    if (
      Number.isNaN(depDate.getTime()) ||
      Number.isNaN(arrDate.getTime()) ||
      arrDate <= depDate
    ) {
      setSubmitError('Scheduled arrival must be later than scheduled departure.');
      return;
    }

    setIsSaving(true);
    try {
      await createDepotTrip(depotId, {
        trip_code: tripCode,
        route_id: routeId,
        journey_date: serviceDate,
        bus_id: busId || null,
        driver_id: driverId || null,
        conductor_id: conductorId || null,
        scheduled_departure: depDate.toISOString(),
        scheduled_arrival: arrDate.toISOString(),
        trip_status: 'scheduled',
        notes,
      });
      const savedCode = tripCode.trim().toUpperCase();
      setTripCode('');
      setBusId('');
      setDriverId('');
      setConductorId('');
      setNotes('');
      await onDataChanged(`Scheduled date-specific trip ${savedCode} for ${serviceDate}.`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to save scheduled trip.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Daily Trip Scheduling"
        subtitle="Create date-specific scheduled services with live bus, driver, and conductor conflict validation. Buses are assigned per trip date, never permanently locked to one route."
        action={
          canManageTrips ? (
            <button
              type="button"
              onClick={() => void openQuickRouteModal()}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-navy-900 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-blue-50 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Quick Create Route
            </button>
          ) : undefined
        }
      />

      {!canManageTrips ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-600">
          <Lock className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
          <p className="mt-2 font-semibold text-navy-900">Scheduling permission inactive</p>
          <p className="mt-1">
            Your depot or division must be active to schedule new date-specific trips.
          </p>
        </div>
      ) : activeRoutes.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center">
            <RouteIcon className="mx-auto h-8 w-8 text-navy-800" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-bold text-navy-900">
              No active depot routes available for {depotName} yet
            </h3>
            <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-slate-600">
              A trip needs an official route (origin bus stand → destination bus stand) before you
              can assign a bus, driver, and conductor. Create your first route right here in one
              step.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void openQuickRouteModal()}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create First Depot Route
              </button>
              {onNavigateToRoutes && (
                <button
                  type="button"
                  onClick={onNavigateToRoutes}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-slate-50"
                >
                  Open Routes &amp; Stops
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left: Scheduling Form */}
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 xl:col-span-7"
          >
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-navy-900">New Date-Specific Trip</h3>
              <p className="text-xs text-slate-500">
                Only active buses, active drivers, and active conductors from your depot are selectable.
              </p>
            </div>

            {submitError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-800"
              >
                {submitError}
              </div>
            )}

            {conflictResult.hasConflict && (
              <div
                role="alert"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-950"
              >
                <p className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
                  Assignment Conflict Detected
                </p>
                <ul className="mt-1 list-disc pl-5 space-y-0.5">
                  {conflictResult.messages.map((msg) => (
                    <li key={msg}>{msg}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Service Date *
                </label>
                <input
                  type="date"
                  required
                  value={serviceDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">Trip ID / Code *</label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="text"
                    required
                    value={tripCode}
                    onChange={(e) => setTripCode(e.target.value)}
                    placeholder="e.g. TRP-CSN-0800"
                    className="h-10 flex-1 rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase focus:border-navy-800 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={suggestTripCode}
                    className="h-10 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
                  >
                    Suggest
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Official Depot Route *
              </label>
              <select
                required
                value={routeId}
                onChange={(e) => handleRouteChange(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
              >
                {activeRoutes.map((route) => (
                  <option key={route.id} value={route.id}>
                    {route.route_code} — {route.route_name} ({route.sourceStandName} →{' '}
                    {route.destinationStandName})
                  </option>
                ))}
              </select>
              {selectedRoute && (
                <p className="mt-1 text-[11px] text-slate-500">
                  {selectedRoute.stops.length} ordered stop(s)
                  {selectedRoute.distance_km ? ` · ${selectedRoute.distance_km} km` : ''}
                  {selectedRoute.estimated_duration_minutes
                    ? ` · Est. ${selectedRoute.estimated_duration_minutes} min`
                    : ''}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Scheduled Departure *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledDeparture}
                  onChange={(e) => setScheduledDeparture(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Scheduled Arrival *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledArrival}
                  onChange={(e) => setScheduledArrival(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Available Bus ({activeBuses.length})
                </label>
                <select
                  value={busId}
                  onChange={(e) => setBusId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Assign later</option>
                  {activeBuses.map((bus) => {
                    const isBusy = busyResourceSets.busyBuses.has(bus.id);
                    return (
                      <option key={bus.id} value={bus.id}>
                        {bus.registration_number} ({bus.busTypeCode})
                        {isBusy ? ' — Busy in window' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Available Driver ({activeDrivers.length})
                </label>
                <select
                  value={driverId}
                  onChange={(e) => setDriverId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Assign later</option>
                  {activeDrivers.map((d) => {
                    const isBusy = busyResourceSets.busyDrivers.has(d.id);
                    return (
                      <option key={d.id} value={d.id}>
                        {d.fullName} ({d.employeeCode})
                        {isBusy ? ' — Busy in window' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Available Conductor ({activeConductors.length})
                </label>
                <select
                  value={conductorId}
                  onChange={(e) => setConductorId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Assign later</option>
                  {activeConductors.map((c) => {
                    const isBusy = busyResourceSets.busyConductors.has(c.id);
                    return (
                      <option key={c.id} value={c.id}>
                        {c.fullName} ({c.employeeCode})
                        {isBusy ? ' — Busy in window' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Operational Dispatch Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Platform bay, express halt note, or relief instruction…"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 pt-4">
              {!conflictResult.hasConflict ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  No assignment conflicts
                </span>
              ) : (
                <span className="text-xs font-semibold text-red-700">
                  Resolve conflict before saving
                </span>
              )}

              <button
                type="submit"
                disabled={isSaving || conflictResult.hasConflict}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-900 px-5 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Save Scheduled Trip
              </button>
            </div>
          </form>

          {/* Right: Existing Services on Selected Service Date */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-5">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-navy-900">
                Existing Trips on {formatIsoDate(serviceDate)} ({sameDateTrips.length})
              </h3>
              <p className="text-xs text-slate-500">
                Reference current allocations to avoid overlapping vehicle or crew schedules
              </p>
            </div>

            <div className="mt-4">
              {sameDateTrips.length === 0 ? (
                <EmptyStateBlock
                  title="No trips scheduled for this date yet"
                  description="All active depot buses, drivers, and conductors are free for this service date."
                />
              ) : (
                <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-100">
                  {sameDateTrips.map((trip) => (
                    <div key={trip.id} className="py-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-navy-900">
                          {trip.trip_code}
                        </span>
                        <StatusText status={trip.trip_status} />
                      </div>
                      <p className="mt-0.5 font-medium text-slate-800 truncate">
                        {trip.routeName}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatTimeOnly(trip.scheduled_departure)} –{' '}
                        {formatTimeOnly(trip.scheduled_arrival)} ·{' '}
                        {trip.busRegistrationNumber ?? 'Bus unassigned'}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Driver: {trip.driverName ?? 'Unassigned'} · Conductor:{' '}
                        {trip.conductorName ?? 'Unassigned'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Create Depot Route Modal */}
      {quickRouteOpen && (
        <ModalShell
          title={`Create Active Route for ${depotName}`}
          subtitle="Pick origin and destination bus stands to activate a route immediately for Daily Trip Scheduling."
          onClose={() => setQuickRouteOpen(false)}
          maxWidthClass="max-w-xl"
        >
          <form onSubmit={(e) => void handleQuickCreateRoute(e)} className="space-y-4">
            {qrError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
              >
                {qrError}
              </div>
            )}

            {isLoadingStands ? (
              <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-3 text-xs font-medium text-navy-900">
                <Loader2 className="h-4 w-4 animate-spin text-navy-800" aria-hidden="true" />
                Loading official Maharashtra bus stands for {depotName}…
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">
                      Starting Bus Stand *
                    </label>
                    <select
                      required
                      value={qrSourceId}
                      onChange={(e) => {
                        setQrSourceId(e.target.value);
                        applySuggestedRouteMeta(availableStands, e.target.value, qrDestId);
                      }}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
                    >
                      <option value="">Select origin stand…</option>
                      {availableStands.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.city})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-navy-900">
                      Destination Bus Stand *
                    </label>
                    <select
                      required
                      value={qrDestId}
                      onChange={(e) => {
                        setQrDestId(e.target.value);
                        applySuggestedRouteMeta(availableStands, qrSourceId, e.target.value);
                      }}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
                    >
                      <option value="">Select destination stand…</option>
                      {availableStands.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.city})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Inline Add Custom Bus Stand */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <MapPin className="h-3.5 w-3.5 text-navy-800" aria-hidden="true" />
                      Need a town or bus stand not listed above?
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAddStand((prev) => !prev)}
                      className="text-xs font-semibold text-navy-800 hover:underline"
                    >
                      {showAddStand ? 'Close' : '+ Add Bus Stand'}
                    </button>
                  </div>

                  {showAddStand && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <input
                        type="text"
                        value={newStandName}
                        onChange={(e) => setNewStandName(e.target.value)}
                        placeholder="Bus Stand Name (e.g. Paithan Bus Stand)"
                        className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs sm:col-span-5 focus:border-navy-800 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={newStandCity}
                        onChange={(e) => setNewStandCity(e.target.value)}
                        placeholder="City / Town (e.g. Paithan)"
                        className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs sm:col-span-4 focus:border-navy-800 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={addingStand}
                        onClick={() => void handleQuickAddStand()}
                        className="inline-flex h-9 items-center justify-center rounded-md bg-navy-900 px-3 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60 sm:col-span-3"
                      >
                        {addingStand ? 'Adding…' : 'Save Stand'}
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">
                      Route Code *
                    </label>
                    <input
                      type="text"
                      required
                      value={qrCode}
                      onChange={(e) => setQrCode(e.target.value)}
                      placeholder="e.g. RT-CID-PUN"
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase focus:border-navy-800 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">
                      Route Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={qrName}
                      onChange={(e) => setQrName(e.target.value)}
                      placeholder="e.g. CIDCO – Pune Swargate"
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-800 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">
                      Distance (km)
                    </label>
                    <input
                      type="number"
                      min={1}
                      step="0.1"
                      value={qrDistance}
                      onChange={(e) => setQrDistance(e.target.value)}
                      placeholder="Optional"
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm focus:border-navy-800 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">
                      Est. Duration (minutes)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={qrDuration}
                      onChange={(e) => setQrDuration(e.target.value)}
                      placeholder="e.g. 180"
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm focus:border-navy-800 focus:outline-none"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setQuickRouteOpen(false)}
                className="min-h-10 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={qrSaving || isLoadingStands || availableStands.length < 2}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                {qrSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Save &amp; Activate Route
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
