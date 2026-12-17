import { FormEvent, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Lock, Save } from 'lucide-react';
import type { ConductorProfileInfo } from '../../types/conductor';
import { updateConductorProfilePhone } from '../../services/conductorService';
import { formatConductorDateTime } from './conductorUi';

interface ConductorProfileSectionProps {
  profile: ConductorProfileInfo;
  onProfileUpdated: () => Promise<void>;
}

export function ConductorProfileSection({
  profile,
  onProfileUpdated,
}: ConductorProfileSectionProps) {
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    setPhone(profile.phone ?? '');
  }, [profile.phone]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setIsSaving(true);
    try {
      const res = await updateConductorProfilePhone(phone.trim() || null);
      setPhone(res.phone ?? '');
      setSuccessMessage(res.message);
      await onProfileUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update mobile number.'
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h1 className="text-2xl font-bold text-navy-900">My Profile</h1>
        <p className="mt-1 text-sm text-slate-600">
          Verified MSRTC Conductor account details and permitted contact update.
        </p>
      </div>

      {/* Read-Only Official Employment Record */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-base font-bold text-navy-900">
          Official Staff Record
        </h2>

        <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs font-medium text-slate-500">Conductor Name</dt>
            <dd className="mt-1 text-sm font-bold text-navy-900">
              {profile.fullName}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Staff ID</dt>
            <dd className="mt-1 font-mono text-sm font-bold text-navy-900">
              {profile.employeeCode}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Assigned Role</dt>
            <dd className="mt-1 text-sm font-semibold text-navy-900">
              {profile.roleName}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Assigned Depot</dt>
            <dd className="mt-1 text-sm font-semibold text-navy-900">
              {profile.depotName}
              {profile.depotCode ? ` (${profile.depotCode})` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Division</dt>
            <dd className="mt-1 text-sm font-semibold text-navy-900">
              {profile.divisionName ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Account Status</dt>
            <dd className="mt-1 text-sm font-semibold capitalize text-emerald-800">
              {profile.status}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Official Email</dt>
            <dd className="mt-1 text-sm text-slate-800">{profile.email || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Approved Date</dt>
            <dd className="mt-1 font-mono text-xs text-slate-700 tabular-nums">
              {formatConductorDateTime(profile.approvedAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Activated Date</dt>
            <dd className="mt-1 font-mono text-xs text-slate-700 tabular-nums">
              {formatConductorDateTime(profile.activatedAt)}
            </dd>
          </div>
        </dl>

        <div className="mt-5 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <p>
            Staff role, Staff ID, assigned depot, and account approval status are locked
            and managed exclusively by authorized MSRTC Depot &amp; Division Officers.
          </p>
        </div>
      </section>

      {/* Permitted Contact Number Update */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
      >
        <div>
          <h2 className="text-base font-bold text-navy-900">
            Update Registered Mobile Number
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Used by Depot Operations and your assigned Driver for duty coordination.
          </p>
        </div>

        <div className="max-w-sm">
          <label
            htmlFor="conductor-profile-phone"
            className="block text-sm font-semibold text-navy-900"
          >
            Mobile Number (10 digits)
          </label>
          <input
            id="conductor-profile-phone"
            type="tel"
            inputMode="numeric"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="e.g. 9876543210"
            className="mt-1.5 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 tabular-nums focus:border-navy-800"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
        >
          {isSaving ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="h-4 w-4" aria-hidden="true" />
          )}
          Save Mobile Number
        </button>
      </form>
    </div>
  );
}
