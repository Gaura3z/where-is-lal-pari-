import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Lock,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type {
  DriverAssignedTrip,
  DriverNavSection,
  VehicleInspectionChecklistInput,
} from '../../types/driver';
import { submitDriverVehicleInspection } from '../../services/driverService';
import { DriverTripStatusTag, formatDriverDateTime } from './driverUi';

interface DriverInspectionSectionProps {
  trips: DriverAssignedTrip[];
  selectedTrip: DriverAssignedTrip | null;
  inspectionSchemaAvailable: boolean;
  onSelectTrip: (tripId: string) => void;
  onInspectionSubmitted: () => Promise<void>;
  onReportProblemWithContext: (prefillDescription: string) => void;
  onNavigate: (section: DriverNavSection) => void;
}

const CHECKLIST_ITEMS: Array<{
  key: keyof VehicleInspectionChecklistInput;
  label: string;
  helper: string;
}> = [
  {
    key: 'brakesOk',
    label: 'Brakes Checked',
    helper: 'Service brakes, air pressure build-up, and handbrake hold verified',
  },
  {
    key: 'tyresOk',
    label: 'Tyres Checked',
    helper: 'Tread depth, inflation pressure, wheel nuts, and spare tyre verified',
  },
  {
    key: 'headlightsOk',
    label: 'Headlights Checked',
    helper: 'Low beam, high beam, and front visibility lamps working properly',
  },
  {
    key: 'indicatorsOk',
    label: 'Indicators Checked',
    helper: 'Left/right turn signals, brake lights, and hazard flashers functional',
  },
  {
    key: 'mirrorsOk',
    label: 'Mirrors Checked',
    helper: 'Left, right, and interior rear-view mirrors clean and firmly mounted',
  },
  {
    key: 'hornOk',
    label: 'Horn Checked',
    helper: 'Audible horn functioning reliably for highway and depot safety',
  },
  {
    key: 'doorsOk',
    label: 'Doors Checked',
    helper: 'Passenger entry/exit doors open, close, and latch safely',
  },
  {
    key: 'emergencyEquipmentOk',
    label: 'Emergency Equipment Checked',
    helper: 'First-aid kit, fire extinguisher, and emergency exit unobstructed',
  },
  {
    key: 'fuelLevelOk',
    label: 'Fuel Level Checked',
    helper: 'Sufficient diesel/CNG/charge available for the assigned route',
  },
  {
    key: 'generalConditionOk',
    label: 'General Vehicle Condition',
    helper: 'No fluid leaks, loose body panels, dashboard warning lights, or abnormal noise',
  },
];

type TriStateChecklist = Record<keyof VehicleInspectionChecklistInput, boolean | null>;

function createInitialChecklist(): TriStateChecklist {
  return {
    brakesOk: null,
    tyresOk: null,
    headlightsOk: null,
    indicatorsOk: null,
    mirrorsOk: null,
    hornOk: null,
    doorsOk: null,
    emergencyEquipmentOk: null,
    fuelLevelOk: null,
    generalConditionOk: null,
  };
}

export function DriverInspectionSection({
  trips,
  selectedTrip,
  inspectionSchemaAvailable,
  onSelectTrip,
  onInspectionSubmitted,
  onReportProblemWithContext,
}: DriverInspectionSectionProps) {
  const [checklist, setChecklist] = useState<TriStateChecklist>(createInitialChecklist);
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    setChecklist(createInitialChecklist());
    setNotes('');
    setError(null);
    setSuccessMessage(null);
  }, [selectedTrip?.id]);

  const { allChecked, failedLabels } = useMemo(() => {
    let checked = true;
    const failed: string[] = [];
    for (const item of CHECKLIST_ITEMS) {
      const val = checklist[item.key];
      if (val === null) {
        checked = false;
      } else if (val === false) {
        failed.push(item.label.replace(/ Checked$/, ''));
      }
    }
    return { allChecked: checked, failedLabels: failed };
  }, [checklist]);

  if (!selectedTrip) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <ClipboardCheck className="mx-auto h-9 w-9 text-slate-400" />
        <h1 className="mt-3 text-lg font-bold text-navy-900">Before-Trip Vehicle Check</h1>
        <p className="mt-1 text-sm text-slate-600">
          Select an assigned trip to complete the mandatory pre-trip MSRTC vehicle safety
          inspection.
        </p>
      </div>
    );
  }

  const isReadOnlyTrip =
    selectedTrip.tripStatus === 'completed' || selectedTrip.tripStatus === 'cancelled';
  const hasFailures = failedLabels.length > 0;

  async function handleSubmit(
    e: FormEvent,
    overallStatus: 'ready' | 'problem_reported'
  ) {
    e.preventDefault();
    if (!selectedTrip) return;

    setError(null);
    setSuccessMessage(null);

    if (!allChecked) {
      setError('Please verify all 10 safety checklist items (Pass or Issue) before submitting.');
      return;
    }

    if (overallStatus === 'ready' && hasFailures) {
      setError(
        `Cannot mark Vehicle Ready while safety items failed (${failedLabels.join(
          ', '
        )}). Submit "Report Vehicle Problem" to alert Depot Operations.`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const payload: VehicleInspectionChecklistInput & {
        overallStatus: 'ready' | 'problem_reported';
        notes: string | null;
      } = {
        brakesOk: Boolean(checklist.brakesOk),
        tyresOk: Boolean(checklist.tyresOk),
        headlightsOk: Boolean(checklist.headlightsOk),
        indicatorsOk: Boolean(checklist.indicatorsOk),
        mirrorsOk: Boolean(checklist.mirrorsOk),
        hornOk: Boolean(checklist.hornOk),
        doorsOk: Boolean(checklist.doorsOk),
        emergencyEquipmentOk: Boolean(checklist.emergencyEquipmentOk),
        fuelLevelOk: Boolean(checklist.fuelLevelOk),
        generalConditionOk: Boolean(checklist.generalConditionOk),
        overallStatus,
        notes: notes.trim() || null,
      };

      const res = await submitDriverVehicleInspection(selectedTrip.id, payload);
      setSuccessMessage(res.message);
      await onInspectionSubmitted();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save vehicle inspection record.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleMarkAllPass() {
    setChecklist({
      brakesOk: true,
      tyresOk: true,
      headlightsOk: true,
      indicatorsOk: true,
      mirrorsOk: true,
      hornOk: true,
      doorsOk: true,
      emergencyEquipmentOk: true,
      fuelLevelOk: true,
      generalConditionOk: true,
    });
    setError(null);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-navy-900">Before-Trip Vehicle Check</h1>
            <DriverTripStatusTag status={selectedTrip.displayStatus} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Bus{' '}
            <span className="font-mono font-semibold text-navy-900">
              {selectedTrip.busRegistrationNumber ?? 'Unassigned'}
            </span>{' '}
            · {selectedTrip.routeName} · Trip{' '}
            <span className="font-mono">{selectedTrip.tripCode}</span>
          </p>
        </div>

        {trips.length > 1 && (
          <div className="w-full sm:w-72">
            <label
              htmlFor="driver-inspect-trip-select"
              className="block text-xs font-semibold text-navy-900"
            >
              Assigned Trip
            </label>
            <select
              id="driver-inspect-trip-select"
              value={selectedTrip.id}
              onChange={(e) => onSelectTrip(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-900 focus:border-navy-900 focus:outline-none"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.journeyDate} · {t.routeName} ({t.busRegistrationNumber ?? 'TBD'})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!inspectionSchemaAvailable && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">Vehicle Inspection Database Migration Pending</p>
          <p className="mt-1 text-xs text-amber-900">
            Apply migration{' '}
            <span className="font-mono">
              20261207000400_driver_dashboard_and_vehicle_inspections.sql
            </span>{' '}
            in Supabase to persist pre-trip safety inspection records.
          </p>
        </div>
      )}

      {isReadOnlyTrip ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <p>
            This trip is already <strong>{selectedTrip.tripStatus}</strong>. New pre-trip vehicle
            inspections are locked for historical trips.
          </p>
        </div>
      ) : (
        <form
          onSubmit={(e) => void handleSubmit(e, hasFailures ? 'problem_reported' : 'ready')}
          className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-navy-900">
                10-Point MSRTC Safety Inspection Checklist
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Inspect each item physically before departure. Any failed safety item blocks
                &ldquo;Vehicle Ready&rdquo; and requires reporting to Depot Operations.
              </p>
            </div>
            <button
              type="button"
              onClick={handleMarkAllPass}
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              Mark All Checked OK
            </button>
          </div>

          <div className="divide-y divide-slate-200">
            {CHECKLIST_ITEMS.map((item, idx) => {
              const value = checklist[item.key];
              return (
                <div
                  key={item.key}
                  className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-navy-900">
                      <span className="mr-2 font-mono text-xs text-slate-500">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      {item.label}
                    </p>
                    <p className="mt-0.5 pl-6 text-xs text-slate-600">{item.helper}</p>
                  </div>

                  <div className="flex items-center gap-2 pl-6 sm:pl-0 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setChecklist((prev) => ({ ...prev, [item.key]: true }))
                      }
                      aria-pressed={value === true}
                      className={`inline-flex min-h-11 min-w-[92px] items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        value === true
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      OK
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setChecklist((prev) => ({ ...prev, [item.key]: false }))
                      }
                      aria-pressed={value === false}
                      className={`inline-flex min-h-11 min-w-[92px] items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        value === false
                          ? 'border-red-700 bg-red-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <XCircle className="h-4 w-4" />
                      Issue
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {hasFailures && (
            <div
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-950"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
                <div>
                  <p className="font-bold">Safety Check Failed: {failedLabels.join(', ')}</p>
                  <p className="mt-1 text-xs text-red-900">
                    You cannot mark the vehicle as Ready while a safety item has an unresolved
                    issue. Submit &ldquo;Report Vehicle Problem&rdquo; below to notify Depot
                    Operations immediately.
                  </p>
                </div>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="driver-inspection-notes"
              className="block text-xs font-semibold text-navy-900"
            >
              Inspection Remarks (Optional, required if reporting a general fault)
            </label>
            <textarea
              id="driver-inspection-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Note any brake noise, tyre wear, lamp defect, or depot maintenance observation..."
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-navy-900 focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-900"
            >
              {error}
            </div>
          )}
          {successMessage && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
            >
              {successMessage}
            </div>
          )}

          <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={
                  isSubmitting || !allChecked || hasFailures || !selectedTrip.busId
                }
                onClick={(e) => void handleSubmit(e, 'ready')}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Vehicle Ready
              </button>

              <button
                type="button"
                disabled={isSubmitting || !allChecked || !selectedTrip.busId}
                onClick={(e) => void handleSubmit(e, 'problem_reported')}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-red-700 bg-white px-5 py-2.5 text-sm font-semibold text-red-800 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <ShieldAlert className="h-4 w-4" />
                Report Vehicle Problem
              </button>
            </div>

            {hasFailures && (
              <button
                type="button"
                onClick={() =>
                  onReportProblemWithContext(
                    `Pre-trip vehicle inspection failed for ${failedLabels.join(
                      ', '
                    )} on bus ${selectedTrip.busRegistrationNumber ?? 'assigned bus'}.${
                      notes.trim() ? ` Driver remarks: ${notes.trim()}` : ''
                    }`
                  )
                }
                className="text-xs font-semibold text-navy-900 hover:underline text-left sm:text-right"
              >
                Open Full Vehicle Problem Report Form →
              </button>
            )}
          </div>
        </form>
      )}

      {/* Saved Inspections for This Trip */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-base font-bold text-navy-900">
          Recorded Inspections for Trip {selectedTrip.tripCode} ({selectedTrip.inspections.length})
        </h2>

        {selectedTrip.inspections.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">
            No vehicle inspection has been recorded for this trip yet.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-slate-200">
            {selectedTrip.inspections.map((insp) => {
              const failedList = CHECKLIST_ITEMS.filter((item) => !insp[item.key]).map((item) =>
                item.label.replace(/ Checked$/, '')
              );
              return (
                <div key={insp.id} className="py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-block border px-2 py-0.5 text-xs font-semibold ${
                        insp.overallStatus === 'ready'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                          : 'border-red-300 bg-red-50 text-red-900'
                      }`}
                    >
                      {insp.overallStatus === 'ready'
                        ? 'Vehicle Ready'
                        : 'Vehicle Problem Reported'}
                    </span>
                    <span className="font-mono text-xs text-slate-500">
                      {formatDriverDateTime(insp.inspectedAt)}
                    </span>
                  </div>
                  {failedList.length > 0 && (
                    <p className="mt-1.5 text-xs font-semibold text-red-800">
                      Failed safety items: {failedList.join(', ')}
                    </p>
                  )}
                  {insp.notes && (
                    <p className="mt-1 text-xs text-slate-700">{insp.notes}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
