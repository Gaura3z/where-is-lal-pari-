import { FormEvent, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Lock, Save } from 'lucide-react';
import type { DriverProfileInfo } from '../../types/driver';
import { updateDriverProfilePhone } from '../../services/driverService';
import { formatDriverDateTime } from './driverUi';

interface DriverProfileSectionProps {
  profile: DriverProfileInfo;
  onProfileUpdated: () => Promise<void>;
}

export function DriverProfileSection({
  profile,
  onProfileUpdated,
}: DriverProfileSectionProps) {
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
      const res = await updateDriverProfilePhone(phone.trim() || null);
      setPhone(res.phone ?? '');
      setSuccessMessage(res.message);
      await onProfileUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update registered mobile number.'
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
          Verified MSRTC Driver account record and permitted contact number update.
        </p>
      </div>

      {/* Official Read-Only Driver Employment Record */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-base font-bold text-navy-900">Official Driver Record</h2>

        <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs text-slate-500">Full Name</dt>
            <dd className="mt-0.5 text-sm font-bold text-navy-900">{profile.fullName}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Driver ID / Employee Code</dt>
            <dd className="mt-0.5 font-mono text-sm font-bold text-navy-900">
              {profile.employeeCode}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Role &amp; Designation</dt>
            <dd className="mt-0.5 text-sm font-semibold text-slate-900">
              {profile.roleName} ({profile.designation ?? 'Bus Driver'})
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Assigned Depot</dt>
            <dd className="mt-0.5 text-sm font-semibold text-slate-900">
              {profile.depotName}
              {profile.depotCode ? ` (${profile.depotCode})` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Division</dt>
            <dd className="mt-0.5 text-sm font-semibold text-slate-900">
              {profile.divisionName ?? 'MSRTC Maharashtra'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Account Status</dt>
            <dd className="mt-0.5 text-sm font-bold capitalize text-emerald-800">
              {profile.status}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Official Email</dt>
            <dd className="mt-0.5 break-all text-sm text-slate-800">{profile.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Approved At</dt>
            <dd className="mt-0.5 font-mono text-xs text-slate-700">
              {formatDriverDateTime(profile.approvedAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Activated At</dt>
            <dd className="mt-0.5 font-mono text-xs text-slate-700">
              {formatDriverDateTime(profile.activatedAt)}
            </dd>
          </div>
        </dl>

        <div className="mt-5 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
          <p>
            Driver ID, Role, Assigned Depot, and Account Status are protected MSRTC fields and
            cannot be edited from the driver portal. Contact your Depot Manager for official
            transfer or record updates.
          </p>
        </div>
      </section>

      {/* Permitted Mobile Number Update */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
      >
        <div>
          <h2 className="text-base font-bold text-navy-900">Registered Mobile Number</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Used by Depot Operations and your assigned Conductor for duty coordination. Never
            exposed publicly on the passenger portal.
          </p>
        </div>

        <div className="max-w-sm">
          <label
            htmlFor="driver-profile-phone"
            className="block text-xs font-semibold text-navy-900"
          >
            10-Digit Mobile Number
          </label>
          <input
            id="driver-profile-phone"
            type="tel"
            inputMode="numeric"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="e.g., 9823456789"
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm text-navy-900 focus:border-navy-900 focus:outline-none"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <p>{error}</p>
          </div>
        )}
        {successMessage && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <p>{successMessage}</p>
          </div>
        )}

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
        >
          {isSaving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Save Mobile Number
        </button>
      </form>
    </div>
  );
}
