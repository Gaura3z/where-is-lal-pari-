import { useState, type FormEvent } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';
import { BusTypeInput, CorporationSnapshot } from '../../types/corporation';
import { StaffProfile } from '../../types/auth';
import { createBusType } from '../../services/corporationService';
import { SupabaseSetupNotice } from '../common/SupabaseSetupNotice';
import {
  EmptyStateBlock,
  ModalShell,
  SectionHeader,
  StatusText,
} from './corporationUi';

interface SettingsSectionProps {
  snapshot: CorporationSnapshot;
  profile: StaffProfile;
  onDataChanged: (notice: string) => Promise<void>;
}

const EMPTY_BUS_TYPE: BusTypeInput = {
  code: '',
  name: '',
  description: '',
  default_capacity: 45,
  is_active: true,
};

export function SettingsSection({
  snapshot,
  profile,
  onDataChanged,
}: SettingsSectionProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<BusTypeInput>(EMPTY_BUS_TYPE);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleCreateBusType = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim()) {
      setFormError('Bus type code and name are required.');
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      await createBusType(form);
      setForm(EMPTY_BUS_TYPE);
      setFormOpen(false);
      await onDataChanged(`Added configurable bus type "${form.name.trim()}".`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create bus type.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Corporation Settings & Master Configuration"
        subtitle="Manage database-driven fleet categories, inspect authorized Corporation session metadata, and verify Supabase connectivity."
      />

      {/* Officer Access & Security Governance */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-navy-900" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-navy-900">
              Verified Corporation Officer Session
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Access to <code className="font-mono">/staff/corporation</code> is authorized via your Supabase Auth JWT and verified active profile in <code className="font-mono">public.profiles</code>, enforced at the database layer by PostgreSQL Row Level Security.
            </p>
            <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-slate-500">Officer Name</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {profile.fullName ?? 'Corporation Officer'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Employee Code</dt>
                <dd className="mt-0.5 font-mono font-semibold text-navy-900">
                  {profile.employeeCode ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Database Role & Scope</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {profile.roleLabel ?? 'MSRTC Corporation'} (All Divisions)
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* Configurable Bus Types Catalog */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-navy-900">
              Configurable Bus Types ({snapshot.busTypes.length})
            </h3>
            <p className="text-xs text-slate-600">
              Stored in <code className="font-mono">public.bus_types</code> rather than hardcoded in frontend code.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setForm(EMPTY_BUS_TYPE);
              setFormError(null);
              setFormOpen(true);
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap self-start sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Bus Type
          </button>
        </div>

        {snapshot.busTypes.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No bus types configured yet"
              description="Add configurable MSRTC vehicle types (for example Ordinary Lal Pari, Shivshahi, or Hirkani) before registering fleet buses."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-white text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Bus Type Name</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 text-right">Default Capacity</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.busTypes.map((bt) => (
                  <tr key={bt.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-navy-900">
                      {bt.code}
                    </td>
                    <td className="px-4 py-3 font-semibold text-navy-900">{bt.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {bt.description ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-navy-900">
                      {bt.default_capacity}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={bt.is_active ? 'active' : 'inactive'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Supabase Health Verification */}
      <SupabaseSetupNotice />

      {/* Add Bus Type Modal */}
      {formOpen && (
        <ModalShell
          title="Add Configurable Bus Type"
          subtitle="Adds a fleet category to public.bus_types for depot vehicle registration."
          onClose={() => setFormOpen(false)}
        >
          <form onSubmit={(e) => void handleCreateBusType(e)} className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Type Code *</label>
                <input
                  type="text"
                  required
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="e.g. ORDINARY_LAL_PARI"
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Default Capacity *
                </label>
                <input
                  type="number"
                  min={10}
                  max={120}
                  required
                  value={form.default_capacity}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, default_capacity: Number(e.target.value) }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">Display Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Ordinary (Lal Pari)"
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">Description</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Optional seating or service category notes…"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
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
                {isSaving ? 'Saving…' : 'Create Bus Type'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
