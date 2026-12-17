import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  MessageSquare,
  Plus,
  X,
} from 'lucide-react';
import type {
  PilotFeedbackCategory,
  PilotFeedbackRecord,
  PilotFeedbackTriageStatus,
  PilotIncidentCategory,
  PilotIncidentRecord,
  PilotIncidentSeverity,
  PilotIncidentStatus,
  PilotOfficerOption,
} from '../../types/pilot';
import {
  createPilotIncident,
  triagePilotFeedback,
  updatePilotIncident,
} from '../../services/pilotService';
import { formatDateTime } from '../corporation/corporationUi';

interface PilotFeedbackIncidentsTabProps {
  feedback: PilotFeedbackRecord[];
  incidents: PilotIncidentRecord[];
  officers: PilotOfficerOption[];
  schemaPending: boolean;
  onDataChanged: (notice: string) => void;
}

const FEEDBACK_CATEGORY_LABELS: Record<PilotFeedbackCategory, string> = {
  incorrect_timetable: 'Incorrect Timetable',
  incorrect_bus_location: 'Incorrect Bus Location',
  incorrect_eta: 'Incorrect ETA',
  gps_problem: 'GPS Problem',
  booking_problem: 'Booking Problem',
  application_error: 'Application Error',
  general_suggestion: 'General Suggestion',
};

const INCIDENT_CATEGORY_LABELS: Record<PilotIncidentCategory, string> = {
  incorrect_timetable: 'Incorrect Timetable',
  incorrect_bus_location: 'Incorrect Bus Location',
  incorrect_eta: 'Incorrect ETA',
  gps_problem: 'GPS Problem',
  booking_problem: 'Booking Problem',
  application_error: 'Application Error',
  staff_onboarding: 'Staff Onboarding',
  data_sync: 'Data Sync / Timetable',
  security_or_access: 'Security / Access',
  other: 'Other',
};

export function PilotFeedbackIncidentsTab({
  feedback,
  incidents,
  officers,
  schemaPending,
  onDataChanged,
}: PilotFeedbackIncidentsTabProps) {
  const [subView, setSubView] = useState<'feedback' | 'incidents'>('feedback');
  const [feedbackFilter, setFeedbackFilter] = useState<string>('all');
  const [incidentFilter, setIncidentFilter] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Create incident modal state
  const [showNewIncident, setShowNewIncident] = useState(false);
  const [newIncCategory, setNewIncCategory] = useState<PilotIncidentCategory>('gps_problem');
  const [newIncTitle, setNewIncTitle] = useState('');
  const [newIncDescription, setNewIncDescription] = useState('');
  const [newIncBusNumber, setNewIncBusNumber] = useState('');
  const [newIncSeverity, setNewIncSeverity] = useState<PilotIncidentSeverity>('medium');
  const [newIncAssignee, setNewIncAssignee] = useState('');

  // Inline edit state for an incident
  const [editingIncident, setEditingIncident] = useState<PilotIncidentRecord | null>(null);
  const [editStatus, setEditStatus] = useState<PilotIncidentStatus>('open');
  const [editSeverity, setEditSeverity] = useState<PilotIncidentSeverity>('medium');
  const [editAssignee, setEditAssignee] = useState('');
  const [editResolutionNotes, setEditResolutionNotes] = useState('');

  const filteredFeedback = feedback.filter((f) =>
    feedbackFilter === 'all' ? true : f.triageStatus === feedbackFilter
  );

  const filteredIncidents = incidents.filter((i) =>
    incidentFilter === 'all' ? true : i.status === incidentFilter
  );

  async function handleTriageFeedback(
    item: PilotFeedbackRecord,
    nextStatus: PilotFeedbackTriageStatus,
    convertToIncident = false
  ) {
    setBusyId(item.id);
    setActionError(null);
    try {
      const res = await triagePilotFeedback(item.id, {
        triageStatus: nextStatus,
        convertToIncident,
      });
      onDataChanged(
        convertToIncident && res.createdIncidentCode
          ? `Feedback ${item.feedbackCode} escalated to incident ${res.createdIncidentCode}.`
          : `Feedback ${item.feedbackCode} marked as ${nextStatus.replace(/_/g, ' ')}.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update feedback.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateIncident(e: React.FormEvent) {
    e.preventDefault();
    setBusyId('create-incident');
    setActionError(null);
    try {
      const created = await createPilotIncident({
        category: newIncCategory,
        title: newIncTitle,
        description: newIncDescription,
        relatedBusNumber: newIncBusNumber || undefined,
        severity: newIncSeverity,
        assignedOfficerId: newIncAssignee || undefined,
      });
      setShowNewIncident(false);
      setNewIncTitle('');
      setNewIncDescription('');
      setNewIncBusNumber('');
      setSubView('incidents');
      onDataChanged(`Created pilot incident ${created.incidentCode} and logged to audit trail.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to create incident.');
    } finally {
      setBusyId(null);
    }
  }

  function openIncidentEditor(inc: PilotIncidentRecord) {
    setEditingIncident(inc);
    setEditStatus(inc.status);
    setEditSeverity(inc.severity);
    setEditAssignee(inc.assignedOfficerId ?? '');
    setEditResolutionNotes(inc.resolutionNotes ?? '');
    setActionError(null);
  }

  async function handleSaveIncidentUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editingIncident) return;
    setBusyId(editingIncident.id);
    setActionError(null);
    try {
      await updatePilotIncident(editingIncident.id, {
        status: editStatus,
        severity: editSeverity,
        assignedOfficerId: editAssignee || null,
        resolutionNotes: editResolutionNotes,
      });
      const code = editingIncident.incidentCode;
      setEditingIncident(null);
      onDataChanged(`Updated incident ${code} (status: ${editStatus}) and recorded audit entry.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update incident.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('feedback')}
            className={`inline-flex min-h-9 items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors ${
              subView === 'feedback'
                ? 'border-navy-900 bg-navy-900 text-white'
                : 'border-slate-300 bg-white text-navy-900 hover:bg-slate-50'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            Pilot Feedback Queue
            <span className="font-mono tabular-nums">({feedback.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('incidents')}
            className={`inline-flex min-h-9 items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors ${
              subView === 'incidents'
                ? 'border-navy-900 bg-navy-900 text-white'
                : 'border-slate-300 bg-white text-navy-900 hover:bg-slate-50'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Incident &amp; Error Register
            <span className="font-mono tabular-nums">({incidents.length})</span>
          </button>
        </div>

        <button
          type="button"
          disabled={schemaPending}
          onClick={() => {
            setActionError(null);
            setShowNewIncident(true);
          }}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-red-700 px-3.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Log Pilot Incident
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800"
        >
          {actionError}
        </div>
      )}

      {subView === 'feedback' ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900">
                Passenger &amp; Staff Pilot Feedback
              </h3>
              <p className="text-xs text-slate-600">
                Review timetable, GPS, ETA, booking, or app error reports and escalate operational issues into tracked incidents.
              </p>
            </div>
            <select
              aria-label="Filter feedback by triage status"
              value={feedbackFilter}
              onChange={(e) => setFeedbackFilter(e.target.value)}
              className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-navy-900"
            >
              <option value="all">All Statuses</option>
              <option value="new">New</option>
              <option value="reviewing">Reviewing</option>
              <option value="categorized">Categorized</option>
              <option value="converted_to_incident">Converted to Incident</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </div>

          {filteredFeedback.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-600">
              No pilot feedback reports match this filter yet. Passenger and staff submissions from the Pilot Feedback form appear here automatically.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3">Category &amp; Source</th>
                    <th className="px-4 py-3">Report Details</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Officer Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredFeedback.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 align-top">
                        <p className="font-mono font-semibold text-navy-900 tabular-nums">
                          {item.feedbackCode}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatDateTime(item.createdAt)}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-navy-900">
                          {FEEDBACK_CATEGORY_LABELS[item.category]}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {item.submittedByRole === 'staff' ? 'Staff Member' : 'Passenger'} · Lang:{' '}
                          <span className="font-mono uppercase">{item.languageCode}</span>
                        </p>
                        {item.relatedBusNumber && (
                          <p className="mt-0.5 font-mono text-[11px] text-navy-800">
                            Bus: {item.relatedBusNumber}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top max-w-md">
                        <p className="text-slate-800 whitespace-pre-wrap">{item.description}</p>
                        {item.routeLabel && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            Route: {item.routeLabel}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-block rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                            item.triageStatus === 'resolved'
                              ? 'bg-emerald-50 text-emerald-800'
                              : item.triageStatus === 'converted_to_incident'
                                ? 'bg-red-50 text-red-800'
                                : 'bg-slate-100 text-navy-900'
                          }`}
                        >
                          {item.triageStatus.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {item.triageStatus !== 'converted_to_incident' &&
                            item.triageStatus !== 'resolved' && (
                              <button
                                type="button"
                                disabled={busyId === item.id || schemaPending}
                                onClick={() =>
                                  void handleTriageFeedback(item, 'converted_to_incident', true)
                                }
                                className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                Escalate
                              </button>
                            )}
                          {item.triageStatus !== 'resolved' && (
                            <button
                              type="button"
                              disabled={busyId === item.id || schemaPending}
                              onClick={() => void handleTriageFeedback(item, 'resolved', false)}
                              className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              Resolve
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
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900">
                Pilot Incident &amp; Error Register
              </h3>
              <p className="text-xs text-slate-600">
                Every incident status, severity, and assignment update is permanently logged in the MSRTC audit trail.
              </p>
            </div>
            <select
              aria-label="Filter incidents by status"
              value={incidentFilter}
              onChange={(e) => setIncidentFilter(e.target.value)}
              className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-navy-900"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open</option>
              <option value="investigating">Investigating</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </select>
          </div>

          {filteredIncidents.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-600">
              No pilot incidents recorded for this filter. Use &ldquo;Log Pilot Incident&rdquo; or escalate a feedback report to open a tracked incident.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Incident ID</th>
                    <th className="px-4 py-3">Issue &amp; Bus</th>
                    <th className="px-4 py-3">Severity</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Assigned Officer</th>
                    <th className="px-4 py-3 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredIncidents.map((inc) => (
                    <tr key={inc.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 align-top">
                        <p className="font-mono font-semibold text-navy-900 tabular-nums">
                          {inc.incidentCode}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatDateTime(inc.reportedAt)}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top max-w-md">
                        <p className="font-semibold text-navy-900">{inc.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {INCIDENT_CATEGORY_LABELS[inc.category]}
                          {inc.relatedBusNumber ? ` · Bus ${inc.relatedBusNumber}` : ''}
                        </p>
                        <p className="mt-1 text-slate-700">{inc.description}</p>
                        {inc.resolutionNotes && (
                          <p className="mt-1 rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-700">
                            Resolution: {inc.resolutionNotes}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-block rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${
                            inc.severity === 'critical' || inc.severity === 'high'
                              ? 'bg-red-50 text-red-800'
                              : inc.severity === 'medium'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {inc.severity}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-block rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${
                            inc.status === 'resolved' || inc.status === 'closed'
                              ? 'bg-emerald-50 text-emerald-800'
                              : inc.status === 'investigating'
                                ? 'bg-blue-50 text-navy-900'
                                : 'bg-amber-50 text-amber-900'
                          }`}
                        >
                          {inc.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top text-slate-700">
                        {inc.assignedOfficerName ?? 'Unassigned'}
                      </td>
                      <td className="px-4 py-3 align-top text-right">
                        <button
                          type="button"
                          disabled={schemaPending}
                          onClick={() => openIncidentEditor(inc)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-navy-900 hover:bg-slate-50"
                        >
                          Update
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Create Incident Modal */}
      {showNewIncident && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Log new pilot incident"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-navy-900">Log Pilot Incident</h3>
              <button
                type="button"
                onClick={() => setShowNewIncident(false)}
                aria-label="Close modal"
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateIncident(e)} className="space-y-4 p-5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-navy-900">Category</label>
                  <select
                    value={newIncCategory}
                    onChange={(e) => setNewIncCategory(e.target.value as PilotIncidentCategory)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3"
                  >
                    {Object.entries(INCIDENT_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-navy-900">Severity</label>
                  <select
                    value={newIncSeverity}
                    onChange={(e) => setNewIncSeverity(e.target.value as PilotIncidentSeverity)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-navy-900">Incident Title</label>
                <input
                  type="text"
                  required
                  minLength={4}
                  maxLength={200}
                  value={newIncTitle}
                  onChange={(e) => setNewIncTitle(e.target.value)}
                  placeholder="e.g., Driver GPS lock delayed on 07:30 Vaijapur–Pune trip"
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3"
                />
              </div>
              <div>
                <label className="block font-semibold text-navy-900">Description</label>
                <textarea
                  required
                  minLength={5}
                  maxLength={3000}
                  rows={3}
                  value={newIncDescription}
                  onChange={(e) => setNewIncDescription(e.target.value)}
                  placeholder="Describe observed issue, affected stand/route, and device details..."
                  className="mt-1 w-full rounded-lg border border-slate-300 p-3"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-navy-900">
                    Related Bus Number (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={newIncBusNumber}
                    onChange={(e) => setNewIncBusNumber(e.target.value)}
                    placeholder="MH-20-BL-1234"
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-navy-900">Assign Officer</label>
                  <select
                    value={newIncAssignee}
                    onChange={(e) => setNewIncAssignee(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3"
                  >
                    <option value="">Assign to myself</option>
                    {officers.map((off) => (
                      <option key={off.id} value={off.id}>
                        {off.fullName} ({off.roleName})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setShowNewIncident(false)}
                  className="min-h-9 rounded-lg border border-slate-300 px-4 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === 'create-incident'}
                  className="min-h-9 rounded-lg bg-navy-900 px-4 font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
                >
                  {busyId === 'create-incident' ? 'Saving…' : 'Create Incident'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Incident Modal */}
      {editingIncident && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Update incident ${editingIncident.incidentCode}`}
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-navy-900">
                Update {editingIncident.incidentCode}
              </h3>
              <button
                type="button"
                onClick={() => setEditingIncident(null)}
                aria-label="Close modal"
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveIncidentUpdate(e)} className="space-y-4 p-5 text-xs">
              <p className="font-semibold text-navy-900">{editingIncident.title}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-navy-900">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as PilotIncidentStatus)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3"
                  >
                    <option value="open">Open</option>
                    <option value="investigating">Investigating</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-navy-900">Severity</label>
                  <select
                    value={editSeverity}
                    onChange={(e) => setEditSeverity(e.target.value as PilotIncidentSeverity)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-navy-900">Assigned Officer</label>
                <select
                  value={editAssignee}
                  onChange={(e) => setEditAssignee(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3"
                >
                  <option value="">Unassigned</option>
                  {officers.map((off) => (
                    <option key={off.id} value={off.id}>
                      {off.fullName} ({off.roleName})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-navy-900">Resolution Notes</label>
                <textarea
                  rows={3}
                  maxLength={3000}
                  value={editResolutionNotes}
                  onChange={(e) => setEditResolutionNotes(e.target.value)}
                  placeholder="Document root cause, fix applied, and verification result..."
                  className="mt-1 w-full rounded-lg border border-slate-300 p-3"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingIncident(null)}
                  className="min-h-9 rounded-lg border border-slate-300 px-4 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === editingIncident.id}
                  className="min-h-9 rounded-lg bg-navy-900 px-4 font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
                >
                  {busyId === editingIncident.id ? 'Updating…' : 'Save & Log Audit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
