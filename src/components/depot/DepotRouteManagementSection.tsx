import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { BusStandRecord, RouteStatus } from '../../types/database';
import { CorporationRouteView, RouteStopDraft } from '../../types/corporation';
import { DepotOpsSnapshot } from '../../types/depotOperations';
import {
  createDepotRouteWithStops,
  createOperationalBusStand,
  ensureStandardBusStands,
  updateDepotRouteWithStops,
} from '../../services/depotOperationsService';
import {
  DataOriginTag,
  EmptyStateBlock,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotRouteManagementSectionProps {
  snapshot: DepotOpsSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

export function DepotRouteManagementSection({
  snapshot,
  onDataChanged,
}: DepotRouteManagementSectionProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | RouteStatus>('all');
  const [viewingRoute, setViewingRoute] = useState<CorporationRouteView | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState<CorporationRouteView | null>(null);

  const [routeCode, setRouteCode] = useState('');
  const [routeName, setRouteName] = useState('');
  const [sourceStandId, setSourceStandId] = useState('');
  const [destinationStandId, setDestinationStandId] = useState('');
  const [distanceKm, setDistanceKm] = useState<string>('');
  const [durationMins, setDurationMins] = useState<string>('');
  const [status, setStatus] = useState<RouteStatus>('active');
  const [stops, setStops] = useState<RouteStopDraft[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [availableStands, setAvailableStands] = useState<BusStandRecord[]>(snapshot.busStands);
  const [isLoadingStands, setIsLoadingStands] = useState(false);
  const [showAddStand, setShowAddStand] = useState(false);
  const [newStandName, setNewStandName] = useState('');
  const [newStandCity, setNewStandCity] = useState('');
  const [addingStand, setAddingStand] = useState(false);

  const canManageRoutes = snapshot.permissions.canManageRoutes;
  const depotId = snapshot.depot?.id ?? '';
  const depotName = snapshot.depot?.name ?? 'Assigned Depot';

  useEffect(() => {
    setAvailableStands(snapshot.busStands);
  }, [snapshot.busStands]);

  const filteredRoutes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.routes.filter((route) => {
      if (statusFilter !== 'all' && route.status !== statusFilter) return false;
      if (!q) return true;
      return (
        route.route_code.toLowerCase().includes(q) ||
        route.route_name.toLowerCase().includes(q) ||
        route.sourceStandName.toLowerCase().includes(q) ||
        route.destinationStandName.toLowerCase().includes(q)
      );
    });
  }, [snapshot.routes, search, statusFilter]);

  const openCreate = async () => {
    if (!canManageRoutes) return;
    setEditingRoute(null);
    setRouteCode('');
    setRouteName('');
    setDistanceKm('');
    setDurationMins('');
    setStatus('active');
    setStops([]);
    setShowAddStand(false);
    setFormError(null);
    setFormOpen(true);

    let stands = availableStands;
    if (stands.length < 2) {
      setIsLoadingStands(true);
      try {
        stands = await ensureStandardBusStands();
        setAvailableStands(stands);
      } catch (err) {
        setFormError(
          err instanceof Error
            ? err.message
            : 'Unable to load standard MSRTC bus stands automatically.'
        );
      } finally {
        setIsLoadingStands(false);
      }
    }

    setSourceStandId(stands[0]?.id ?? '');
    setDestinationStandId(stands[1]?.id ?? '');
  };

  const handleQuickAddStand = async () => {
    if (newStandName.trim().length < 2 || newStandCity.trim().length < 2) {
      setFormError('Enter both bus stand name and city (at least 2 characters each).');
      return;
    }
    setAddingStand(true);
    setFormError(null);
    try {
      const created = await createOperationalBusStand({
        name: newStandName.trim(),
        city: newStandCity.trim(),
      });
      const nextStands = [...availableStands, created].sort((a, b) =>
        a.name.localeCompare(b.name)
      );
      setAvailableStands(nextStands);
      if (!sourceStandId) setSourceStandId(created.id);
      else if (!destinationStandId || destinationStandId === sourceStandId) {
        setDestinationStandId(created.id);
      }
      setNewStandName('');
      setNewStandCity('');
      setShowAddStand(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to add bus stand.');
    } finally {
      setAddingStand(false);
    }
  };

  const openEdit = (route: CorporationRouteView) => {
    if (!canManageRoutes) return;
    setEditingRoute(route);
    setRouteCode(route.route_code);
    setRouteName(route.route_name);
    setSourceStandId(route.source_stand_id);
    setDestinationStandId(route.destination_stand_id);
    setDistanceKm(route.distance_km !== null ? String(route.distance_km) : '');
    setDurationMins(
      route.estimated_duration_minutes !== null ? String(route.estimated_duration_minutes) : ''
    );
    setStatus(route.status);
    setStops(
      route.stops.map((s) => ({
        bus_stand_id: s.bus_stand_id,
        stop_sequence: s.stop_sequence,
        distance_from_origin_km: s.distance_from_origin_km,
        scheduled_offset_minutes: s.scheduled_offset_minutes,
      }))
    );
    setFormError(null);
    setFormOpen(true);
  };

  const addStop = () => {
    const standId = availableStands[0]?.id ?? '';
    setStops((prev) => [
      ...prev,
      {
        bus_stand_id: standId,
        stop_sequence: prev.length + 1,
        distance_from_origin_km: null,
        scheduled_offset_minutes: null,
      },
    ]);
  };

  const updateStop = (idx: number, patch: Partial<RouteStopDraft>) => {
    setStops((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const moveStop = (idx: number, dir: -1 | 1) => {
    setStops((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy.map((s, i) => ({ ...s, stop_sequence: i + 1 }));
    });
  };

  const removeStop = (idx: number) => {
    setStops((prev) =>
      prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, stop_sequence: i + 1 }))
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageRoutes || !depotId) return;
    if (routeCode.trim().length < 2 || routeName.trim().length < 2) {
      setFormError('Route code and route name must be at least 2 characters.');
      return;
    }
    if (!sourceStandId || !destinationStandId || sourceStandId === destinationStandId) {
      setFormError('Select two different origin and destination bus stands.');
      return;
    }
    const standIds = stops.map((s) => s.bus_stand_id);
    if (new Set(standIds).size !== standIds.length) {
      setFormError('Each ordered stop must use a unique bus stand.');
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      const payload = {
        route_code: routeCode,
        route_name: routeName,
        source_stand_id: sourceStandId,
        destination_stand_id: destinationStandId,
        distance_km: distanceKm ? Number(distanceKm) : null,
        estimated_duration_minutes: durationMins ? Number(durationMins) : null,
        status,
        stops,
      };
      if (editingRoute) {
        await updateDepotRouteWithStops(depotId, editingRoute.id, payload);
        setFormOpen(false);
        await onDataChanged(`Updated route "${routeName.trim()}" and its ordered stops.`);
      } else {
        await createDepotRouteWithStops(depotId, payload);
        setFormOpen(false);
        await onDataChanged(`Created depot route "${routeName.trim()}".`);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save route.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Depot Routes & Ordered Bus Stops"
        subtitle={`Official MSRTC routes operated by ${depotName} using the routes and route_stops database tables. Drivers and conductors cannot modify official routes.`}
        action={
          canManageRoutes ? (
            <button
              type="button"
              onClick={() => void openCreate()}
              title="Create a new depot route"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Route
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Read-only access
            </span>
          )
        }
      />

      {/* Search & Filter */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search route code, name, origin, or destination…"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter routes by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | RouteStatus)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Statuses ({snapshot.routes.length})</option>
          <option value="active">Active</option>
          <option value="draft">Draft</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {/* Routes Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredRoutes.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.routes.length === 0
                  ? 'No routes defined for this depot yet'
                  : 'No routes match your filters'
              }
              description={
                snapshot.routes.length === 0
                  ? 'Create official routes with ordered bus stops before scheduling date-specific trips.'
                  : 'Adjust search or status filter.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Origin → Destination</th>
                  <th className="px-4 py-3 text-right">Ordered Stops</th>
                  <th className="px-4 py-3 text-right">Distance / Duration</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRoutes.map((route) => (
                  <tr key={route.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-navy-900">{route.route_name}</p>
                      <p className="font-mono text-xs text-slate-500">
                        {route.route_code} · <DataOriginTag isSample={route.isSampleRecord} />
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-medium text-navy-900">
                        {route.sourceStandName} → {route.destinationStandName}
                      </p>
                      <p className="text-slate-500">
                        {route.sourceStandCity} → {route.destinationStandCity}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {route.stops.length}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                      {route.distance_km ? `${route.distance_km} km` : '—'} ·{' '}
                      {route.estimated_duration_minutes
                        ? `${route.estimated_duration_minutes} min`
                        : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={route.status} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingRoute(route)}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                          Stops
                        </button>
                        {canManageRoutes && (
                          <button
                            type="button"
                            onClick={() => openEdit(route)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inspect Ordered Stops Modal */}
      {viewingRoute && (
        <ModalShell
          title={`${viewingRoute.route_name} (${viewingRoute.route_code})`}
          subtitle={`${viewingRoute.sourceStandName} → ${viewingRoute.destinationStandName}`}
          onClose={() => setViewingRoute(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4">
            {viewingRoute.stops.length === 0 ? (
              <EmptyStateBlock
                title="No ordered intermediate stops configured"
                description="Edit this route to add ordered bus stands with distances and scheduled minute offsets."
              />
            ) : (
              <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {viewingRoute.stops.map((stop) => (
                  <li
                    key={stop.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-navy-900 font-mono text-[11px] font-bold text-white tabular-nums">
                        {stop.stop_sequence}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-navy-900 truncate">{stop.standName}</p>
                        <p className="font-mono text-slate-500">
                          {stop.standCode} · {stop.standCity}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-600 tabular-nums shrink-0">
                      {stop.distance_from_origin_km !== null
                        ? `${stop.distance_from_origin_km} km`
                        : '—'}{' '}
                      ·{' '}
                      {stop.scheduled_offset_minutes !== null
                        ? `+${stop.scheduled_offset_minutes} min`
                        : '—'}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </ModalShell>
      )}

      {/* Create / Edit Route & Ordered Stops Modal */}
      {formOpen && (
        <ModalShell
          title={editingRoute ? `Edit Route — ${editingRoute.route_code}` : 'Create Depot Route'}
          subtitle={`Operating depot is locked to ${depotName}.`}
          onClose={() => !isSaving && setFormOpen(false)}
          maxWidthClass="max-w-2xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
              >
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Route Code *</label>
                <input
                  type="text"
                  required
                  value={routeCode}
                  onChange={(e) => setRouteCode(e.target.value)}
                  placeholder="e.g. RT-CSN-PUN"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">Status *</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as RouteStatus)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="draft">Draft</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">Route Name *</label>
              <input
                type="text"
                required
                value={routeName}
                onChange={(e) => setRouteName(e.target.value)}
                placeholder="e.g. Chhatrapati Sambhajinagar – Pune Express"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Origin Bus Stand *
                </label>
                <select
                  required
                  value={sourceStandId}
                  onChange={(e) => setSourceStandId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
                >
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
                  value={destinationStandId}
                  onChange={(e) => setDestinationStandId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
                >
                  {availableStands.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.city})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {isLoadingStands && (
              <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-navy-900">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Loading official Maharashtra bus stands…
              </div>
            )}

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Need another bus stand or town?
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
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <input
                    type="text"
                    value={newStandName}
                    onChange={(e) => setNewStandName(e.target.value)}
                    placeholder="Stand name (e.g. Paithan Bus Stand)"
                    className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs sm:col-span-5"
                  />
                  <input
                    type="text"
                    value={newStandCity}
                    onChange={(e) => setNewStandCity(e.target.value)}
                    placeholder="City / Town"
                    className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs sm:col-span-4"
                  />
                  <button
                    type="button"
                    disabled={addingStand}
                    onClick={() => void handleQuickAddStand()}
                    className="h-9 rounded-md bg-navy-900 px-3 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60 sm:col-span-3"
                  >
                    {addingStand ? 'Adding…' : 'Save Stand'}
                  </button>
                </div>
              )}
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
                  value={distanceKm}
                  onChange={(e) => setDistanceKm(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Estimated Duration (minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  value={durationMins}
                  onChange={(e) => setDurationMins(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            {/* Ordered Route Stops Builder */}
            <div className="space-y-2 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-navy-900">Ordered Route Stops</p>
                  <p className="text-[11px] text-slate-500">
                    Define stop sequence stored in <code className="font-mono">route_stops</code>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addStop}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-navy-800 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Stop
                </button>
              </div>

              {stops.length > 0 && (
                <div className="space-y-2">
                  {stops.map((stop, idx) => (
                    <div
                      key={`${stop.stop_sequence}-${idx}`}
                      className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-12 sm:items-center"
                    >
                      <span className="font-mono text-xs font-bold text-navy-900 sm:col-span-1">
                        #{idx + 1}
                      </span>
                      <select
                        value={stop.bus_stand_id}
                        onChange={(e) => updateStop(idx, { bus_stand_id: e.target.value })}
                        className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs sm:col-span-5"
                      >
                        {availableStands.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.city})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        placeholder="km"
                        value={stop.distance_from_origin_km ?? ''}
                        onChange={(e) =>
                          updateStop(idx, {
                            distance_from_origin_km: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="h-9 rounded-md border border-slate-300 bg-white px-2 font-mono text-xs sm:col-span-2"
                      />
                      <input
                        type="number"
                        min={0}
                        placeholder="+min"
                        value={stop.scheduled_offset_minutes ?? ''}
                        onChange={(e) =>
                          updateStop(idx, {
                            scheduled_offset_minutes: e.target.value
                              ? Number(e.target.value)
                              : null,
                          })
                        }
                        className="h-9 rounded-md border border-slate-300 bg-white px-2 font-mono text-xs sm:col-span-2"
                      />
                      <div className="flex items-center justify-end gap-1 sm:col-span-2">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveStop(idx, -1)}
                          aria-label="Move stop up"
                          className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === stops.length - 1}
                          onClick={() => moveStop(idx, 1)}
                          aria-label="Move stop down"
                          className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeStop(idx)}
                          aria-label="Remove stop"
                          className="inline-flex h-8 w-8 items-center justify-center rounded border border-red-200 bg-white text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setFormOpen(false)}
                className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {editingRoute ? 'Save Route' : 'Create Route'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
