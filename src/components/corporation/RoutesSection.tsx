import { useMemo, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  CorporationRouteView,
  CorporationSnapshot,
  RouteInput,
  RouteStopDraft,
} from '../../types/corporation';
import { RouteStatus } from '../../types/database';
import {
  createRouteWithStops,
  updateRouteWithStops,
} from '../../services/corporationService';
import {
  DataOriginTag,
  EmptyStateBlock,
  ModalShell,
  SectionHeader,
  StatusText,
} from './corporationUi';

interface RoutesSectionProps {
  snapshot: CorporationSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

export function RoutesSection({ snapshot, onDataChanged }: RoutesSectionProps) {
  const [search, setSearch] = useState('');
  const [depotFilter, setDepotFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | RouteStatus>('all');
  const [viewingRoute, setViewingRoute] = useState<CorporationRouteView | null>(null);
  const [editingRoute, setEditingRoute] = useState<CorporationRouteView | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<RouteInput>({
    route_code: '',
    route_name: '',
    source_stand_id: '',
    destination_stand_id: '',
    depot_id: '',
    distance_km: null,
    estimated_duration_minutes: null,
    status: 'active',
    stops: [],
  });
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredRoutes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.routes.filter((route) => {
      if (depotFilter !== 'all' && route.depot_id !== depotFilter) return false;
      if (statusFilter !== 'all' && route.status !== statusFilter) return false;
      if (!q) return true;
      return (
        route.route_code.toLowerCase().includes(q) ||
        route.route_name.toLowerCase().includes(q) ||
        route.sourceStandName.toLowerCase().includes(q) ||
        route.destinationStandName.toLowerCase().includes(q) ||
        route.depotName.toLowerCase().includes(q)
      );
    });
  }, [snapshot.routes, search, depotFilter, statusFilter]);

  const canCreateRoute = snapshot.busStands.length >= 2 && snapshot.depots.length > 0;

  const openCreateModal = () => {
    setEditingRoute(null);
    setForm({
      route_code: '',
      route_name: '',
      source_stand_id: snapshot.busStands[0]?.id ?? '',
      destination_stand_id: snapshot.busStands[1]?.id ?? '',
      depot_id: snapshot.depots[0]?.id ?? '',
      distance_km: null,
      estimated_duration_minutes: null,
      status: 'active',
      stops: [],
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (route: CorporationRouteView) => {
    setEditingRoute(route);
    setForm({
      route_code: route.route_code,
      route_name: route.route_name,
      source_stand_id: route.source_stand_id,
      destination_stand_id: route.destination_stand_id,
      depot_id: route.depot_id,
      distance_km: route.distance_km,
      estimated_duration_minutes: route.estimated_duration_minutes,
      status: route.status,
      stops: route.stops.map((s) => ({
        bus_stand_id: s.bus_stand_id,
        stop_sequence: s.stop_sequence,
        distance_from_origin_km: s.distance_from_origin_km,
        scheduled_offset_minutes: s.scheduled_offset_minutes,
      })),
    });
    setFormError(null);
    setFormOpen(true);
  };

  const addStopRow = () => {
    const defaultStandId = snapshot.busStands[0]?.id ?? '';
    setForm((prev) => ({
      ...prev,
      stops: [
        ...prev.stops,
        {
          bus_stand_id: defaultStandId,
          stop_sequence: prev.stops.length + 1,
          distance_from_origin_km: null,
          scheduled_offset_minutes: null,
        },
      ],
    }));
  };

  const updateStopRow = (index: number, patch: Partial<RouteStopDraft>) => {
    setForm((prev) => ({
      ...prev,
      stops: prev.stops.map((stop, idx) => (idx === index ? { ...stop, ...patch } : stop)),
    }));
  };

  const removeStopRow = (index: number) => {
    setForm((prev) => ({
      ...prev,
      stops: prev.stops
        .filter((_, idx) => idx !== index)
        .map((stop, idx) => ({ ...stop, stop_sequence: idx + 1 })),
    }));
  };

  const moveStopRow = (index: number, direction: -1 | 1) => {
    setForm((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.stops.length) return prev;
      const nextStops = [...prev.stops];
      const [moved] = nextStops.splice(index, 1);
      nextStops.splice(targetIndex, 0, moved);
      return {
        ...prev,
        stops: nextStops.map((stop, idx) => ({ ...stop, stop_sequence: idx + 1 })),
      };
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.route_code.trim() || !form.route_name.trim() || !form.depot_id) {
      setFormError('Route code, route name, and operating depot are required.');
      return;
    }
    if (!form.source_stand_id || !form.destination_stand_id) {
      setFormError('Origin and destination bus stands are required.');
      return;
    }
    if (form.source_stand_id === form.destination_stand_id) {
      setFormError('Origin and destination bus stands must be different.');
      return;
    }

    const standIds = form.stops.map((s) => s.bus_stand_id);
    if (new Set(standIds).size !== standIds.length) {
      setFormError('Each stop in the ordered stop list must be a unique bus stand.');
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      if (editingRoute) {
        await updateRouteWithStops(editingRoute.id, form);
        setFormOpen(false);
        await onDataChanged(`Updated route "${form.route_name.trim()}".`);
      } else {
        await createRouteWithStops(form);
        setFormOpen(false);
        await onDataChanged(`Created route "${form.route_name.trim()}".`);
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
        title="Routes Management"
        subtitle="Manage official MSRTC routes and ordered intermediate route stops from the routes and route_stops tables."
        action={
          <button
            type="button"
            disabled={!canCreateRoute}
            onClick={openCreateModal}
            title={
              canCreateRoute
                ? 'Add route'
                : 'Register at least one depot and two bus stands first'
            }
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Route
          </button>
        }
      />

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row">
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
              className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-navy-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter routes by depot"
            value={depotFilter}
            onChange={(e) => setDepotFilter(e.target.value)}
            className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
          >
            <option value="all">All Operating Depots</option>
            {snapshot.depots.map((dep) => (
              <option key={dep.id} value={dep.id}>
                {dep.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 self-start lg:self-auto">
          {(['all', 'active', 'draft', 'inactive'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`min-h-8 rounded-md px-3 text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                statusFilter === status
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Routes Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredRoutes.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.routes.length === 0
                  ? 'No routes stored in the database'
                  : 'No routes match your filter'
              }
              description="Official MSRTC routes are never fabricated by the frontend. Add verified routes once bus stands and depots are configured."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Origin → Destination</th>
                  <th className="px-4 py-3">Operating Depot</th>
                  <th className="px-4 py-3 text-right">Stops</th>
                  <th className="px-4 py-3 text-right">Distance / Est. Time</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Origin</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRoutes.map((route) => (
                  <tr key={route.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-navy-900">{route.route_name}</p>
                      <p className="font-mono text-xs text-slate-500">{route.route_code}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <span>{route.sourceStandName}</span>
                      <span className="mx-1.5 text-slate-400">→</span>
                      <span>{route.destinationStandName}</span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-navy-900">{route.depotName}</p>
                      <p className="text-xs text-slate-500">{route.divisionName}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-navy-900">
                      {route.stops.length}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                      {route.distance_km !== null ? `${route.distance_km} km` : '—'}
                      {' · '}
                      {route.estimated_duration_minutes !== null
                        ? `${route.estimated_duration_minutes} min`
                        : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={route.status} />
                    </td>
                    <td className="px-4 py-3">
                      <DataOriginTag isSample={route.isSampleRecord} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingRoute(route)}
                          title="View route stops"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(route)}
                          title="Edit route"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* View Route & Ordered Stops Modal */}
      {viewingRoute && (
        <ModalShell
          title={viewingRoute.route_name}
          subtitle={`${viewingRoute.route_code} · ${viewingRoute.sourceStandName} → ${viewingRoute.destinationStandName}`}
          onClose={() => setViewingRoute(null)}
        >
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-slate-500">Operating Depot</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">{viewingRoute.depotName}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Status</dt>
                <dd className="mt-0.5">
                  <StatusText status={viewingRoute.status} />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Scheduled Trips</dt>
                <dd className="mt-0.5 font-mono font-bold text-navy-900 tabular-nums">
                  {snapshot.trips.filter((t) => t.route_id === viewingRoute.id).length}
                </dd>
              </div>
            </dl>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Ordered Route Stops ({viewingRoute.stops.length})
              </h4>
              {viewingRoute.stops.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  No ordered intermediate stops configured in <code className="font-mono">route_stops</code> yet.
                </p>
              ) : (
                <ol className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {viewingRoute.stops.map((stop) => (
                    <li
                      key={stop.id}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono font-bold text-navy-800 tabular-nums">
                          {String(stop.stop_sequence).padStart(2, '0')}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-navy-900 truncate">{stop.standName}</p>
                          <p className="text-[11px] text-slate-500">
                            {stop.standCode} · {stop.standCity}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-600 tabular-nums shrink-0">
                        {stop.distance_from_origin_km !== null
                          ? `${stop.distance_from_origin_km} km`
                          : '—'}
                        {' · '}
                        {stop.scheduled_offset_minutes !== null
                          ? `+${stop.scheduled_offset_minutes} min`
                          : '—'}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </ModalShell>
      )}

      {/* Add / Edit Route Modal */}
      {formOpen && (
        <ModalShell
          title={editingRoute ? `Edit Route ${editingRoute.route_code}` : 'Create Official Route'}
          subtitle="Define origin, destination, operating depot, and ordered stops."
          onClose={() => setFormOpen(false)}
          maxWidthClass="max-w-2xl"
        >
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Route Code *</label>
                <input
                  type="text"
                  required
                  value={form.route_code}
                  onChange={(e) => setForm((f) => ({ ...f, route_code: e.target.value }))}
                  placeholder="e.g. RT-VJP-CSN-01"
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">Status</label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, status: e.target.value as RouteStatus }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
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
                value={form.route_name}
                onChange={(e) => setForm((f) => ({ ...f, route_name: e.target.value }))}
                placeholder="e.g. Vaijapur – Chhatrapati Sambhajinagar"
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Source Bus Stand *
                </label>
                <select
                  required
                  value={form.source_stand_id}
                  onChange={(e) => setForm((f) => ({ ...f, source_stand_id: e.target.value }))}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Select origin stand…</option>
                  {snapshot.busStands.map((s) => (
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
                  value={form.destination_stand_id}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, destination_stand_id: e.target.value }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Select destination stand…</option>
                  {snapshot.busStands.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.city})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Operating Depot *
                </label>
                <select
                  required
                  value={form.depot_id}
                  onChange={(e) => setForm((f) => ({ ...f, depot_id: e.target.value }))}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Select depot…</option>
                  {snapshot.depots.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">Distance (km)</label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={form.distance_km ?? ''}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      distance_km: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Est. Duration (min)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.estimated_duration_minutes ?? ''}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      estimated_duration_minutes: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            {/* Ordered Route Stops Builder */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-navy-900">
                  Ordered Route Stops ({form.stops.length})
                </p>
                <button
                  type="button"
                  onClick={addStopRow}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-navy-900 hover:bg-slate-100"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Stop
                </button>
              </div>

              {form.stops.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  Optional: add ordered bus stands along this route with distance and minute offset.
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {form.stops.map((stop, index) => (
                    <div
                      key={index}
                      className="grid grid-cols-1 gap-2 rounded-md border border-slate-200 bg-white p-2.5 sm:grid-cols-12 sm:items-center"
                    >
                      <span className="font-mono text-xs font-bold text-navy-800 sm:col-span-1">
                        #{index + 1}
                      </span>
                      <select
                        value={stop.bus_stand_id}
                        onChange={(e) =>
                          updateStopRow(index, { bus_stand_id: e.target.value })
                        }
                        className="min-h-9 rounded-md border border-slate-300 bg-white px-2 text-xs text-navy-900 sm:col-span-5"
                      >
                        {snapshot.busStands.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.city})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        placeholder="km"
                        value={stop.distance_from_origin_km ?? ''}
                        onChange={(e) =>
                          updateStopRow(index, {
                            distance_from_origin_km: e.target.value
                              ? Number(e.target.value)
                              : null,
                          })
                        }
                        className="min-h-9 rounded-md border border-slate-300 px-2 font-mono text-xs sm:col-span-2"
                      />
                      <input
                        type="number"
                        min={0}
                        placeholder="+min"
                        value={stop.scheduled_offset_minutes ?? ''}
                        onChange={(e) =>
                          updateStopRow(index, {
                            scheduled_offset_minutes: e.target.value
                              ? Number(e.target.value)
                              : null,
                          })
                        }
                        className="min-h-9 rounded-md border border-slate-300 px-2 font-mono text-xs sm:col-span-2"
                      />
                      <div className="flex items-center justify-end gap-0.5 sm:col-span-2">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => moveStopRow(index, -1)}
                          aria-label={`Move stop ${index + 1} up`}
                          title="Move stop up"
                          className="inline-flex h-8 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={index === form.stops.length - 1}
                          onClick={() => moveStopRow(index, 1)}
                          aria-label={`Move stop ${index + 1} down`}
                          title="Move stop down"
                          className="inline-flex h-8 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeStopRow(index)}
                          aria-label={`Remove stop ${index + 1}`}
                          title="Remove stop"
                          className="inline-flex h-8 w-7 items-center justify-center rounded-md text-red-700 hover:bg-red-50"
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
                onClick={() => setFormOpen(false)}
                className="min-h-10 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="min-h-10 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                {isSaving ? 'Saving…' : editingRoute ? 'Save Route' : 'Create Route'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
