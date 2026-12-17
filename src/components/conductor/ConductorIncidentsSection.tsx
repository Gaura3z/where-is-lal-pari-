import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MapPin,
  RefreshCw,
  Send,
} from 'lucide-react';
import type {
  ConductorAssignedTrip,
  ConductorIncidentCategory,
  ConductorIncidentRecord,
} from '../../types/conductor';
import {
  fetchConductorIncidents,
  submitConductorIncident,
} from '../../services/conductorService';
import { formatConductorDateTime } from './conductorUi';

interface ConductorIncidentsSectionProps {
  trips: ConductorAssignedTrip[];
  selectedTrip: ConductorAssignedTrip | null;
  depotName: string;
  onIncidentCreated: () => void;
}

const INCIDENT_CATEGORY_OPTIONS: Array<{
  value: ConductorIncidentCategory;
  label: string;
}> = [
  { value: 'traffic_congestion', label: 'Traffic Congestion' },
  { value: 'vehicle_breakdown', label: 'Vehicle Breakdown' },
  { value: 'gps_failure', label: 'GPS Failure' },
  { value: 'route_obstruction', label: 'Route Obstruction' },
  { value: 'passenger_emergency', label: 'Passenger Emergency' },
  { value: 'unexpected_delay', label: 'Unexpected Delay' },
  { value: 'other', label: 'Other Operational Issue' },
];

export function ConductorIncidentsSection({
  trips,
  selectedTrip,
  depotName,
  onIncidentCreated,
}: ConductorIncidentsSectionProps) {
  const [incidents, setIncidents] = useState<ConductorIncidentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [schemaPending, setSchemaPending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [category, setCategory] =
    useState<ConductorIncidentCategory>('traffic_congestion');
  const [tripId, setTripId] = useState<string>(selectedTrip?.id ?? '');
  const [description, setDescription] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [capturingLocation, setCapturingLocation] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (selectedTrip && !tripId) {
      setTripId(selectedTrip.id);
    }
  }, [selectedTrip, tripId]);

  const loadIncidents = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetchConductorIncidents();
      setIncidents(res.incidents);
      setSchemaPending(res.schemaPending);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load reported incidents.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIncidents();
  }, [loadIncidents]);

  function handleCaptureGps() {
    if (!('geolocation' in navigator)) {
      setSubmitError('Device browser does not support GPS capture.');
      return;
    }
    setCapturingLocation(true);
    setSubmitError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Math.round(pos.coords.latitude * 100000) / 100000,
          lng: Math.round(pos.coords.longitude * 100000) / 100000,
        });
        setCapturingLocation(false);
      },
      () => {
        setSubmitError(
          'Location permission unavailable. You can still submit the incident without GPS coordinates.'
        );
        setCapturingLocation(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    if (description.trim().length < 8) {
      setSubmitError('Please describe the issue in at least 8 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await submitConductorIncident({
        category,
        description: description.trim(),
        tripId: tripId || null,
        latitude: coords?.lat ?? null,
        longitude: coords?.lng ?? null,
        locationLabel: locationLabel.trim() || null,
      });
      setIncidents((prev) => [res.incident, ...prev]);
      setDescription('');
      setLocationLabel('');
      setCoords(null);
      setSubmitSuccess(res.message);
      onIncidentCreated();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to submit incident report.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">
            Report Delay or Operational Issue
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Reports are routed directly to {depotName} Operations and Depot Manager
            officers. Unverified reports never alter official trip schedules automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadIncidents()}
          disabled={isLoading}
          className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 sm:self-auto"
        >
          <RefreshCw
            className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Refresh Reports
        </button>
      </div>

      {schemaPending && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          Incident reporting table is pending Supabase migration. Apply Phase 14 and
          Conductor Dashboard migrations to submit reports.
        </div>
      )}

      {/* Incident Submission Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="conductor-incident-category"
              className="block text-sm font-semibold text-navy-900"
            >
              Incident Category
            </label>
            <select
              id="conductor-incident-category"
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as ConductorIncidentCategory)
              }
              className="mt-1.5 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800"
            >
              {INCIDENT_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="conductor-incident-trip"
              className="block text-sm font-semibold text-navy-900"
            >
              Related Assigned Trip &amp; Bus
            </label>
            <select
              id="conductor-incident-trip"
              value={tripId}
              onChange={(e) => setTripId(e.target.value)}
              className="mt-1.5 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800"
            >
              <option value="">General Depot / Duty Issue</option>
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.tripCode} · {t.busRegistrationNumber ?? 'Unassigned Bus'} ({t.routeName})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="conductor-incident-desc"
            className="block text-sm font-semibold text-navy-900"
          >
            Description of Issue
          </label>
          <textarea
            id="conductor-incident-desc"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe exact highway stretch, estimated delay, breakdown symptoms, or assistance needed..."
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-800"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="conductor-incident-location"
              className="block text-sm font-semibold text-navy-900"
            >
              Nearest Bus Stand / Landmark (Optional)
            </label>
            <input
              id="conductor-incident-location"
              type="text"
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              placeholder="e.g. Near Lasur Phata / Ahmednagar Bypass"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-800"
            />
          </div>

          <div className="flex flex-col justify-end">
            <button
              type="button"
              disabled={capturingLocation}
              onClick={handleCaptureGps}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-blue-50"
            >
              {capturingLocation ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <MapPin className="h-4 w-4 text-navy-800" aria-hidden="true" />
              )}
              {coords
                ? `GPS Attached: ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`
                : 'Attach Current GPS Location'}
            </button>
          </div>
        </div>

        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        {submitSuccess && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{submitSuccess}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitting || schemaPending}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-navy-900 px-6 py-3 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
        >
          {isSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
          Send Report to Depot Operations
        </button>
      </form>

      {/* Submitted Incident History */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-base font-bold text-navy-900">
          My Submitted Reports ({incidents.length})
        </h2>

        {loadError && (
          <p className="mt-3 text-xs text-red-700">{loadError}</p>
        )}

        {isLoading ? (
          <p className="mt-4 text-sm text-slate-600">Loading submitted reports…</p>
        ) : incidents.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">
            No operational incidents reported by you yet.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-slate-200">
            {incidents.map((inc) => (
              <article key={inc.id} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-navy-900">
                      {inc.incidentCode}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-semibold text-slate-800">
                      {inc.title}
                    </span>
                    {inc.relatedBusNumber && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-mono text-slate-600">
                          Bus {inc.relatedBusNumber}
                        </span>
                      </>
                    )}
                  </div>
                  <span className="border border-slate-300 bg-slate-50 px-2 py-0.5 text-xs font-semibold capitalize text-navy-900">
                    {inc.status}
                  </span>
                </div>

                <p className="mt-2 text-sm text-slate-700">{inc.description}</p>

                <p className="mt-2 flex flex-wrap items-center gap-x-3 text-xs text-slate-500 tabular-nums">
                  <span>Reported: {formatConductorDateTime(inc.reportedAt)}</span>
                  {inc.locationLabel && <span>Location: {inc.locationLabel}</span>}
                  {inc.latitude !== null && inc.longitude !== null && (
                    <span className="font-mono">
                      GPS: {inc.latitude.toFixed(4)}, {inc.longitude.toFixed(4)}
                    </span>
                  )}
                </p>

                {inc.resolutionNotes && (
                  <p className="mt-2 rounded border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950">
                    <strong>Depot Operations Note:</strong> {inc.resolutionNotes}
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
