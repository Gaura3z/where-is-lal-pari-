import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  MapPin,
  RefreshCw,
  Send,
} from 'lucide-react';
import type {
  DriverAssignedTrip,
  DriverIncidentCategory,
  DriverIncidentRecord,
} from '../../types/driver';
import {
  fetchDriverIncidents,
  submitDriverIncident,
} from '../../services/driverService';
import { formatDriverDateTime } from './driverUi';

interface DriverIncidentsSectionProps {
  trips: DriverAssignedTrip[];
  selectedTrip: DriverAssignedTrip | null;
  depotName: string;
  photoStorageAvailable: boolean;
  prefillDescription?: string;
  onIncidentCreated: () => void;
}

const DRIVER_ISSUE_CATEGORIES: Array<{
  value: DriverIncidentCategory;
  label: string;
}> = [
  { value: 'engine_problem', label: 'Engine Problem' },
  { value: 'brake_problem', label: 'Brake Problem' },
  { value: 'tyre_problem', label: 'Tyre Problem' },
  { value: 'electrical_problem', label: 'Electrical Problem' },
  { value: 'accident_road_incident', label: 'Accident or Road Incident' },
  { value: 'traffic_problem', label: 'Traffic Problem' },
  { value: 'route_obstruction', label: 'Route Obstruction' },
  { value: 'gps_problem', label: 'GPS Problem' },
  { value: 'other', label: 'Other' },
];

export function DriverIncidentsSection({
  trips,
  selectedTrip,
  depotName,
  photoStorageAvailable,
  prefillDescription,
  onIncidentCreated,
}: DriverIncidentsSectionProps) {
  const [incidents, setIncidents] = useState<DriverIncidentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [schemaPending, setSchemaPending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [category, setCategory] = useState<DriverIncidentCategory>('engine_problem');
  const [tripId, setTripId] = useState<string>(selectedTrip?.id ?? '');
  const [description, setDescription] = useState(prefillDescription ?? '');
  const [locationLabel, setLocationLabel] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [capturingLocation, setCapturingLocation] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (selectedTrip?.id && !tripId) {
      setTripId(selectedTrip.id);
    }
  }, [selectedTrip?.id, tripId]);

  useEffect(() => {
    if (prefillDescription) {
      setDescription(prefillDescription);
    }
  }, [prefillDescription]);

  const loadIncidents = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetchDriverIncidents();
      setIncidents(res.incidents);
      setSchemaPending(res.schemaPending);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load vehicle problem reports.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIncidents();
  }, [loadIncidents]);

  function handleCaptureCurrentGps() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setSubmitError('Device GPS is not supported by this browser.');
      return;
    }
    setCapturingLocation(true);
    setSubmitError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setCapturingLocation(false);
      },
      () => {
        setSubmitError(
          'Unable to capture GPS coordinates. Check location permission or enter location text manually.'
        );
        setCapturingLocation(false);
      },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    if (description.trim().length < 8) {
      setSubmitError('Please describe the vehicle or road problem in at least 8 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await submitDriverIncident({
        category,
        description: description.trim(),
        tripId: tripId || null,
        latitude: coords?.lat ?? null,
        longitude: coords?.lng ?? null,
        locationLabel: locationLabel.trim() || null,
      });
      setSubmitSuccess(res.message);
      setDescription('');
      setLocationLabel('');
      setCoords(null);
      setIncidents((prev) => [res.incident, ...prev]);
      onIncidentCreated();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to submit vehicle problem report.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const chosenTrip = trips.find((t) => t.id === tripId) ?? null;

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h1 className="text-2xl font-bold text-navy-900">Report Vehicle Problem</h1>
        <p className="mt-1 text-sm text-slate-600">
          Submit mechanical, safety, or road incidents directly to{' '}
          <strong className="text-navy-900">{depotName}</strong> Operations &amp; Depot Manager.
        </p>
      </div>

      {schemaPending && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">Incident Database Table Pending</p>
          <p className="mt-1 text-xs text-amber-900">
            Apply the Phase 14 and Driver Dashboard SQL migrations in Supabase to store vehicle
            problem reports.
          </p>
        </div>
      )}

      {/* Submission Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="driver-issue-category"
              className="block text-xs font-semibold text-navy-900"
            >
              Issue Category
            </label>
            <select
              id="driver-issue-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as DriverIncidentCategory)}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-900 focus:border-navy-900 focus:outline-none"
            >
              {DRIVER_ISSUE_CATEGORIES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="driver-issue-trip"
              className="block text-xs font-semibold text-navy-900"
            >
              Related Trip &amp; Bus
            </label>
            <select
              id="driver-issue-trip"
              value={tripId}
              onChange={(e) => setTripId(e.target.value)}
              className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-900 focus:border-navy-900 focus:outline-none"
            >
              <option value="">General Depot / Unassigned Issue</option>
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.journeyDate} · {t.busRegistrationNumber ?? 'Bus TBD'} · {t.routeName}
                </option>
              ))}
            </select>
            {chosenTrip && (
              <p className="mt-1 text-xs text-slate-600">
                Bus:{' '}
                <span className="font-mono font-semibold text-navy-900">
                  {chosenTrip.busRegistrationNumber ?? 'Pending'}
                </span>{' '}
                · Trip <span className="font-mono">{chosenTrip.tripCode}</span>
              </p>
            )}
          </div>
        </div>

        <div>
          <label
            htmlFor="driver-issue-description"
            className="block text-xs font-semibold text-navy-900"
          >
            Problem Description
          </label>
          <textarea
            id="driver-issue-description"
            rows={4}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the vehicle defect, breakdown symptoms, road obstruction, or immediate assistance needed..."
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-navy-900 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="driver-issue-location"
              className="block text-xs font-semibold text-navy-900"
            >
              Current Location / Highway Landmark (Optional)
            </label>
            <input
              id="driver-issue-location"
              type="text"
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              placeholder="e.g., Near Vaijapur Bypass Toll Plaza"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-navy-900 focus:outline-none"
            />
          </div>

          <div className="flex flex-col justify-end">
            <button
              type="button"
              disabled={capturingLocation}
              onClick={handleCaptureCurrentGps}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-100 disabled:opacity-50"
            >
              {capturingLocation ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MapPin className="h-4 w-4 text-navy-800" />
              )}
              {coords
                ? `GPS Captured: ${coords.lat}, ${coords.lng}`
                : 'Attach Current GPS Location'}
            </button>
          </div>
        </div>

        {/* Honest Photo Storage Status */}
        <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
          <Camera className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <p>
            {photoStorageAvailable
              ? 'Photo attachments are enabled.'
              : 'Photo attachment storage is not configured in this Supabase environment yet. Include clear visual details in the description above so Depot Workshop can prepare tools.'}
          </p>
        </div>

        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <p>{submitError}</p>
          </div>
        )}
        {submitSuccess && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <p>{submitSuccess}</p>
          </div>
        )}

        <div className="pt-1">
          <button
            type="submit"
            disabled={isSubmitting || schemaPending}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50 sm:w-auto"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Submit Problem Report to Depot
          </button>
        </div>
      </form>

      {/* Report History */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h2 className="text-base font-bold text-navy-900">
            My Submitted Reports ({incidents.length})
          </h2>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void loadIncidents()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {loadError ? (
          <p className="py-6 text-sm text-red-700">{loadError}</p>
        ) : isLoading ? (
          <div className="flex items-center justify-center py-8 text-sm text-slate-600">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-navy-900" />
            Loading report history...
          </div>
        ) : incidents.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-600">
            No vehicle or road problems have been reported by your account.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {incidents.map((inc) => (
              <article key={inc.id} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-navy-900">
                      {inc.incidentCode}
                    </span>
                    <span className="text-sm font-bold text-slate-900">{inc.title}</span>
                  </div>
                  <span
                    className={`inline-block border px-2 py-0.5 text-xs font-semibold uppercase ${
                      inc.status === 'resolved' || inc.status === 'closed'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : inc.status === 'investigating'
                        ? 'border-blue-300 bg-blue-50 text-navy-900'
                        : 'border-amber-300 bg-amber-50 text-amber-900'
                    }`}
                  >
                    {inc.status}
                  </span>
                </div>
                <p className="mt-1.5 text-sm text-slate-700">{inc.description}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span className="font-mono">{formatDriverDateTime(inc.reportedAt)}</span>
                  {inc.relatedBusNumber && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono font-semibold text-slate-700">
                        Bus {inc.relatedBusNumber}
                      </span>
                    </>
                  )}
                  {inc.locationLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{inc.locationLabel}</span>
                    </>
                  )}
                </div>
                {inc.resolutionNotes && (
                  <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <strong>Depot Resolution:</strong> {inc.resolutionNotes}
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
