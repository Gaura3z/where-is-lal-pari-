import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { StaffProfile } from '../../types/auth';
import { DatabaseStaffRole } from '../../types/staff';
import { PermissionScope, ProfileStatus } from '../../types/database';
import {
  EligibleApproverOption,
  EmployeeAccountRequestView,
  OnboardingWorkspaceSnapshot,
  RequestFilterStatus,
  ScopedEmployeeView,
  StaffLifecycleAction,
} from '../../types/onboarding';
import {
  approveAndProvisionEmployeeRequest,
  executeEmployeeLifecycleAction,
  fetchEligibleApprovers,
  fetchOnboardingWorkspaceSnapshot,
  rejectEmployeeAccountRequest,
  rerouteUnassignedRegistrationRequest,
  submitEmployeeAccountRequest,
  upsertRoleApprovalPermission,
  upsertRoleCreationPermission,
} from '../../services/staffOnboardingService';
import { getRegistrationStatusLabel } from '../../services/staffSelfRegistrationService';
import {
  EmptyStateBlock,
  formatDateTime,
  humanizeCode,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';
import {
  formatApprovedModulesSummary,
  getRecommendedBasicModules,
  resolveEffectiveApprovedModules,
} from '../../config/staffModulePermissions';
import { RoleModulePermissionSelector } from './RoleModulePermissionSelector';

function generateUniqueOfficerPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!';
  const all = upper + lower + digits + symbols;

  const pick = (charset: string) => {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    return charset[buf[0] % charset.length];
  };

  const chars = [
    pick(upper),
    pick(upper),
    pick(lower),
    pick(lower),
    pick(digits),
    pick(digits),
    pick(symbols),
    pick(symbols),
  ];

  while (chars.length < length) {
    chars.push(pick(all));
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

export type OnboardingInitialTab = 'employees' | 'create' | 'approvals' | 'permissions';

interface StaffOnboardingWorkspaceProps {
  profile: StaffProfile;
  initialTab?: OnboardingInitialTab;
  onExternalRefresh?: () => Promise<void>;
}

export function StaffOnboardingWorkspace({
  profile,
  initialTab = 'employees',
  onExternalRefresh,
}: StaffOnboardingWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<OnboardingInitialTab>(initialTab);
  const [snapshot, setSnapshot] = useState<OnboardingWorkspaceSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Employee directory filters
  const [empSearch, setEmpSearch] = useState('');
  const [empStatusFilter, setEmpStatusFilter] = useState<'all' | ProfileStatus>('all');
  const [selectedEmployee, setSelectedEmployee] = useState<ScopedEmployeeView | null>(null);
  const [busyEmpId, setBusyEmpId] = useState<string | null>(null);
  const [destructiveTarget, setDestructiveTarget] = useState<{
    emp: ScopedEmployeeView;
    action: 'permanently_disable_employee' | 'remove_employee';
  } | null>(null);
  const [destructiveReason, setDestructiveReason] = useState('');
  const [passwordTarget, setPasswordTarget] = useState<ScopedEmployeeView | null>(null);
  const [officerNewPassword, setOfficerNewPassword] = useState('');
  const [officerConfirmPassword, setOfficerConfirmPassword] = useState('');
  const [showOfficerPassword, setShowOfficerPassword] = useState(true);
  const [copiedOfficerPassword, setCopiedOfficerPassword] = useState(false);
  const [permissionsTarget, setPermissionsTarget] = useState<ScopedEmployeeView | null>(null);
  const [editingApprovedModules, setEditingApprovedModules] = useState<string[]>([]);
  const [permissionsNote, setPermissionsNote] = useState('');

  // Create request form state
  const [employeeName, setEmployeeName] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [designation, setDesignation] = useState('');
  const [requestedRoleId, setRequestedRoleId] = useState('');
  const [divisionId, setDivisionId] = useState<string>(profile.divisionId ?? '');
  const [depotId, setDepotId] = useState<string>(profile.depotId ?? '');
  const [reportsTo, setReportsTo] = useState<string>('');
  const [preferredApproverId, setPreferredApproverId] = useState<string>('');
  const [eligibleApprovers, setEligibleApprovers] = useState<EligibleApproverOption[]>([]);
  const [loadingApprovers, setLoadingApprovers] = useState(false);
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);

  // Approvals queue state
  const [reqFilter, setReqFilter] = useState<RequestFilterStatus>('pending_approval');
  const [reqSearch, setReqSearch] = useState('');
  const [viewingRequest, setViewingRequest] = useState<EmployeeAccountRequestView | null>(null);
  const [approvingRequest, setApprovingRequest] = useState<EmployeeAccountRequestView | null>(null);
  const [approvalNote, setApprovalNote] = useState('');
  const [approvalPassword, setApprovalPassword] = useState('');
  const [approvalConfirmPassword, setApprovalConfirmPassword] = useState('');
  const [showApprovalPassword, setShowApprovalPassword] = useState(true);
  const [copiedApprovalPassword, setCopiedApprovalPassword] = useState(false);
  const [approvalSelectedModules, setApprovalSelectedModules] = useState<string[]>([]);
  const [rejectingRequest, setRejectingRequest] = useState<EmployeeAccountRequestView | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);

  // Corporation permission config state
  const [permBusyKey, setPermBusyKey] = useState<string | null>(null);
  const [newCreateCreatorRole, setNewCreateCreatorRole] = useState('');
  const [newCreateTargetRole, setNewCreateTargetRole] = useState('');
  const [newCreateScope, setNewCreateScope] = useState<PermissionScope>('depot');
  const [newCreateAllowSelfReport, setNewCreateAllowSelfReport] = useState(false);
  const [newCreateExtraApproval, setNewCreateExtraApproval] = useState(false);

  const [newApproveApproverRole, setNewApproveApproverRole] = useState('');
  const [newApproveTargetRole, setNewApproveTargetRole] = useState('');
  const [newApproveScope, setNewApproveScope] = useState<PermissionScope>('depot');
  const [newApprovePriority, setNewApprovePriority] = useState(20);

  const isCorporation = profile.databaseRole === DatabaseStaffRole.Corporation;

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const next = await fetchOnboardingWorkspaceSnapshot(profile);
      setSnapshot(next);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load hierarchical employee governance records.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Permitted target roles strictly derived from database `role_creation_permissions`
  const permittedCreationRules = useMemo(() => {
    if (!snapshot || !profile.roleId) return [];
    return snapshot.creationPermissions.filter(
      (p) => p.creator_role_id === profile.roleId && p.allowed
    );
  }, [snapshot, profile.roleId]);

  const permittedTargetRoles = useMemo(() => {
    if (!snapshot) return [];
    const allowedIds = new Set(permittedCreationRules.map((r) => r.target_role_id));
    return snapshot.roles.filter((r) => allowedIds.has(r.id));
  }, [snapshot, permittedCreationRules]);

  const selectedTargetRole = useMemo(
    () => snapshot?.roles.find((r) => r.id === requestedRoleId) ?? null,
    [snapshot, requestedRoleId]
  );

  const activeCreationRule = useMemo(
    () => permittedCreationRules.find((r) => r.target_role_id === requestedRoleId) ?? null,
    [permittedCreationRules, requestedRoleId]
  );

  // Scoped divisions and depots strictly bounded to creator's authorized scope
  const scopedDivisions = useMemo(() => {
    if (!snapshot) return [];
    const activeDivs = snapshot.divisions.filter((d) => d.status === 'active');
    if (isCorporation) return activeDivs;
    return activeDivs.filter((d) => d.id === profile.divisionId);
  }, [snapshot, isCorporation, profile.divisionId]);

  const scopedDepots = useMemo(() => {
    if (!snapshot) return [];
    const activeDeps = snapshot.depots.filter((d) => d.status === 'active');
    if (isCorporation) {
      return divisionId ? activeDeps.filter((d) => d.division_id === divisionId) : activeDeps;
    }
    if (profile.databaseRole === DatabaseStaffRole.Division) {
      return activeDeps.filter((d) => d.division_id === profile.divisionId);
    }
    return activeDeps.filter((d) => d.id === profile.depotId);
  }, [snapshot, isCorporation, profile.databaseRole, profile.divisionId, profile.depotId, divisionId]);

  // Auto-align scope fields when role selection changes
  useEffect(() => {
    if (!selectedTargetRole) return;
    if (selectedTargetRole.scope_level === 'corporation') {
      setDivisionId('');
      setDepotId('');
    } else if (selectedTargetRole.scope_level === 'division') {
      setDepotId('');
      if (!isCorporation && profile.divisionId) {
        setDivisionId(profile.divisionId);
      }
    } else {
      if (!isCorporation && profile.divisionId) {
        setDivisionId(profile.divisionId);
      }
      if (
        profile.databaseRole !== DatabaseStaffRole.Corporation &&
        profile.databaseRole !== DatabaseStaffRole.Division &&
        profile.depotId
      ) {
        setDepotId(profile.depotId);
      }
    }
  }, [selectedTargetRole, isCorporation, profile.divisionId, profile.depotId, profile.databaseRole]);

  // Resolve eligible designated superior approvers from trusted RPC
  useEffect(() => {
    let active = true;
    async function loadApprovers() {
      if (!requestedRoleId) {
        setEligibleApprovers([]);
        setPreferredApproverId('');
        return;
      }
      const effDiv =
        selectedTargetRole?.scope_level === 'corporation' ? null : divisionId || null;
      const effDep =
        selectedTargetRole?.scope_level === 'depot' ||
        selectedTargetRole?.scope_level === 'crew'
          ? depotId || null
          : null;

      if (selectedTargetRole?.scope_level === 'division' && !effDiv) {
        setEligibleApprovers([]);
        return;
      }
      if (
        (selectedTargetRole?.scope_level === 'depot' ||
          selectedTargetRole?.scope_level === 'crew') &&
        !effDep
      ) {
        setEligibleApprovers([]);
        return;
      }

      setLoadingApprovers(true);
      try {
        const list = await fetchEligibleApprovers(requestedRoleId, effDiv, effDep);
        if (active) {
          setEligibleApprovers(list);
          setPreferredApproverId((prev) =>
            list.some((a) => a.approver_id === prev) ? prev : (list[0]?.approver_id ?? '')
          );
        }
      } catch {
        if (active) setEligibleApprovers([]);
      } finally {
        if (active) setLoadingApprovers(false);
      }
    }
    void loadApprovers();
    return () => {
      active = false;
    };
  }, [requestedRoleId, divisionId, depotId, selectedTargetRole]);

  // Eligible reporting officers (exclude self unless explicitly allowed by policy)
  const eligibleReportingOfficers = useMemo(() => {
    if (!snapshot) return [];
    const allowSelf = Boolean(activeCreationRule?.allow_self_reporting_officer);
    return snapshot.employees.filter((emp) => {
      if (emp.status !== 'active') return false;
      if (!allowSelf && emp.id === profile.id) return false;
      if (divisionId && emp.divisionId && emp.divisionId !== divisionId) return false;
      if (depotId && emp.depotId && emp.depotId !== depotId) return false;
      return true;
    });
  }, [snapshot, activeCreationRule, profile.id, divisionId, depotId]);

  const filteredEmployees = useMemo(() => {
    if (!snapshot) return [];
    const q = empSearch.trim().toLowerCase();
    return snapshot.employees.filter((emp) => {
      if (empStatusFilter !== 'all' && emp.status !== empStatusFilter) return false;
      if (!q) return true;
      return (
        emp.fullName.toLowerCase().includes(q) ||
        emp.employeeCode.toLowerCase().includes(q) ||
        emp.roleName.toLowerCase().includes(q) ||
        (emp.divisionName ?? '').toLowerCase().includes(q) ||
        (emp.depotName ?? '').toLowerCase().includes(q)
      );
    });
  }, [snapshot, empSearch, empStatusFilter]);

  const filteredRequests = useMemo(() => {
    if (!snapshot) return [];
    const q = reqSearch.trim().toLowerCase();
    return snapshot.requests.filter((req) => {
      if (reqFilter === 'invited') {
        if (req.approval_status !== 'invited' && req.approval_status !== 'approved') return false;
      } else if (reqFilter !== 'all' && req.approval_status !== reqFilter) {
        return false;
      }
      if (!q) return true;
      return (
        req.employee_name.toLowerCase().includes(q) ||
        req.employee_code.toLowerCase().includes(q) ||
        req.email.toLowerCase().includes(q) ||
        (req.phone ?? '').toLowerCase().includes(q) ||
        req.requestedRoleName.toLowerCase().includes(q) ||
        (req.departmentLabel ?? '').toLowerCase().includes(q) ||
        (req.divisionName ?? '').toLowerCase().includes(q) ||
        (req.depotName ?? '').toLowerCase().includes(q) ||
        req.createdByLabel.toLowerCase().includes(q)
      );
    });
  }, [snapshot, reqFilter, reqSearch]);

  const refreshAll = async (successMessage: string) => {
    setNotice(successMessage);
    setError(null);
    await loadData();
    if (onExternalRefresh) {
      await onExternalRefresh();
    }
  };

  async function handleSubmitAccountRequest(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!employeeName.trim() || !employeeCode.trim() || !email.trim() || !requestedRoleId) {
      setError('Full name, Employee ID, official email, and requested role are required.');
      return;
    }

    const effDiv =
      selectedTargetRole?.scope_level === 'corporation' ? null : divisionId || null;
    const effDep =
      selectedTargetRole?.scope_level === 'depot' ||
      selectedTargetRole?.scope_level === 'crew'
        ? depotId || null
        : null;

    setIsSubmittingRequest(true);
    try {
      await submitEmployeeAccountRequest({
        employeeName,
        employeeCode,
        email,
        phone,
        designation,
        requestedRoleId,
        divisionId: effDiv,
        depotId: effDep,
        reportsTo: reportsTo || null,
        preferredApproverId: preferredApproverId || null,
      });

      setEmployeeName('');
      setEmployeeCode('');
      setEmail('');
      setPhone('');
      setDesignation('');
      setReportsTo('');
      await refreshAll(
        'Employee account request submitted for mandatory superior approval. No login credentials have been created yet.'
      );
      setActiveTab('approvals');
      setReqFilter('pending_approval');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to submit employee account request.'
      );
    } finally {
      setIsSubmittingRequest(false);
    }
  }

  function openApproveModal(req: EmployeeAccountRequestView) {
    setError(null);
    setApprovingRequest(req);
    setApprovalNote('');
    setApprovalPassword('');
    setApprovalConfirmPassword('');
    setShowApprovalPassword(true);
    setCopiedApprovalPassword(false);
    setApprovalSelectedModules(
      Array.isArray(req.approved_modules) && req.approved_modules.length > 0
        ? req.approved_modules
        : getRecommendedBasicModules(req.requestedRoleCode)
    );
  }

  function openEditPermissionsModal(emp: ScopedEmployeeView) {
    setError(null);
    setPermissionsTarget(emp);
    setEditingApprovedModules(
      resolveEffectiveApprovedModules(emp.roleCode, emp.approvedModules)
    );
    setPermissionsNote('');
  }

  async function handleConfirmApprove(event: FormEvent) {
    event.preventDefault();
    if (!approvingRequest) return;

    if (approvalSelectedModules.length === 0) {
      setError('Select at least one work option to approve for this staff member.');
      return;
    }

    if (approvalPassword.length < 8) {
      setError('Please enter a staff password of at least 8 characters.');
      return;
    }
    if (approvalPassword !== approvalConfirmPassword) {
      setError('Confirm password does not match the staff password.');
      return;
    }

    setBusyRequestId(approvingRequest.id);
    setError(null);
    try {
      const msg = await approveAndProvisionEmployeeRequest(
        approvingRequest.id,
        approvalPassword,
        approvalNote.trim() || undefined,
        approvalSelectedModules
      );
      setApprovingRequest(null);
      setApprovalNote('');
      setApprovalPassword('');
      setApprovalConfirmPassword('');
      setApprovalSelectedModules([]);
      setViewingRequest(null);
      await refreshAll(msg);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve account request.');
    } finally {
      setBusyRequestId(null);
    }
  }

  async function handleRerouteRequest(req: EmployeeAccountRequestView) {
    setBusyRequestId(req.id);
    setError(null);
    try {
      await rerouteUnassignedRegistrationRequest(req.id);
      setViewingRequest(null);
      await refreshAll(
        `Auto-routing completed for ${req.employee_code}. The request has been assigned to an active authorized approver.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No active authorized approver is available for this request scope yet.'
      );
    } finally {
      setBusyRequestId(null);
    }
  }

  async function handleConfirmReject(event: FormEvent) {
    event.preventDefault();
    if (!rejectingRequest) return;
    if (rejectionReason.trim().length < 8) {
      setError('Enter a clear rejection reason (minimum 8 characters).');
      return;
    }
    setBusyRequestId(rejectingRequest.id);
    setError(null);
    try {
      const msg = await rejectEmployeeAccountRequest(rejectingRequest.id, rejectionReason);
      setRejectingRequest(null);
      setRejectionReason('');
      setViewingRequest(null);
      await refreshAll(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reject account request.');
    } finally {
      setBusyRequestId(null);
    }
  }

  function handleDirectPasswordForRequest(req: EmployeeAccountRequestView) {
    setError(null);
    if (req.provisioned_user_id) {
      const matchedEmployee = snapshot?.employees.find((emp) => emp.id === req.provisioned_user_id);
      if (matchedEmployee) {
        setPasswordTarget(matchedEmployee);
        setOfficerNewPassword('');
        setOfficerConfirmPassword('');
        setShowOfficerPassword(false);
        setCopiedOfficerPassword(false);
        return;
      }
      setPasswordTarget({
        id: req.provisioned_user_id,
        fullName: req.employee_name,
        employeeCode: req.employee_code,
        phone: req.phone,
        designation: req.designation,
        roleId: req.requested_role_id,
        roleCode: req.requestedRoleCode,
        roleName: req.requestedRoleName,
        roleScope: req.requestedRoleScope,
        divisionId: req.division_id,
        divisionName: req.divisionName,
        depotId: req.depot_id,
        depotName: req.depotName,
        createdBy: req.created_by,
        createdByLabel: req.createdByLabel,
        reportsTo: req.reports_to,
        reportsToLabel: req.reportsToLabel,
        approvedBy: req.approved_by,
        approvedByLabel: req.approvedByLabel,
        approvedAt: req.approved_at,
        activatedAt: req.activated_at,
        status: 'invited',
        approvedModules: Array.isArray(req.approved_modules) ? req.approved_modules : null,
        createdAt: req.created_at,
        updatedAt: req.updated_at,
      });
      setOfficerNewPassword('');
      setOfficerConfirmPassword('');
      setShowOfficerPassword(false);
      setCopiedOfficerPassword(false);
      return;
    }

    openApproveModal(req);
  }

  async function handleLifecycleAction(
    emp: ScopedEmployeeView,
    action: StaffLifecycleAction,
    reason?: string,
    newPassword?: string,
    approvedModules?: string[] | null
  ) {
    setBusyEmpId(emp.id);
    setError(null);
    try {
      const msg = await executeEmployeeLifecycleAction(
        action,
        emp.id,
        reason,
        newPassword,
        approvedModules
      );
      await refreshAll(msg);
      if (selectedEmployee?.id === emp.id) {
        setSelectedEmployee(null);
      }
      if (destructiveTarget?.emp.id === emp.id) {
        setDestructiveTarget(null);
        setDestructiveReason('');
      }
      if (passwordTarget?.id === emp.id) {
        setPasswordTarget(null);
        setOfficerNewPassword('');
        setOfficerConfirmPassword('');
      }
      if (permissionsTarget?.id === emp.id) {
        setPermissionsTarget(null);
        setEditingApprovedModules([]);
        setPermissionsNote('');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to execute employee lifecycle action.'
      );
    } finally {
      setBusyEmpId(null);
    }
  }

  async function handleToggleCreationPerm(
    permId: string,
    creatorRoleId: string,
    targetRoleId: string,
    scope: PermissionScope,
    nextAllowed: boolean,
    allowSelf: boolean,
    reqExtra: boolean
  ) {
    setPermBusyKey(permId);
    setError(null);
    try {
      await upsertRoleCreationPermission({
        creator_role_id: creatorRoleId,
        target_role_id: targetRoleId,
        organizational_scope: scope,
        allowed: nextAllowed,
        allow_self_reporting_officer: allowSelf,
        requires_additional_approval: reqExtra,
      });
      await refreshAll('Updated role creation permission policy.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update creation permission.');
    } finally {
      setPermBusyKey(null);
    }
  }

  async function handleAddCreationRule(e: FormEvent) {
    e.preventDefault();
    if (!newCreateCreatorRole || !newCreateTargetRole) return;
    setPermBusyKey('new-create');
    setError(null);
    try {
      await upsertRoleCreationPermission({
        creator_role_id: newCreateCreatorRole,
        target_role_id: newCreateTargetRole,
        organizational_scope: newCreateScope,
        allowed: true,
        allow_self_reporting_officer: newCreateAllowSelfReport,
        requires_additional_approval: newCreateExtraApproval,
      });
      setNewCreateCreatorRole('');
      setNewCreateTargetRole('');
      await refreshAll('Saved role creation rule.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save creation rule.');
    } finally {
      setPermBusyKey(null);
    }
  }

  async function handleToggleApprovalPerm(
    permId: string,
    approverRoleId: string,
    targetRoleId: string,
    scope: PermissionScope,
    nextAllowed: boolean,
    priority: number
  ) {
    setPermBusyKey(permId);
    setError(null);
    try {
      await upsertRoleApprovalPermission({
        approver_role_id: approverRoleId,
        target_role_id: targetRoleId,
        organizational_scope: scope,
        allowed: nextAllowed,
        priority,
      });
      await refreshAll('Updated role approval permission policy.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update approval permission.');
    } finally {
      setPermBusyKey(null);
    }
  }

  async function handleAddApprovalRule(e: FormEvent) {
    e.preventDefault();
    if (!newApproveApproverRole || !newApproveTargetRole) return;
    setPermBusyKey('new-approve');
    setError(null);
    try {
      await upsertRoleApprovalPermission({
        approver_role_id: newApproveApproverRole,
        target_role_id: newApproveTargetRole,
        organizational_scope: newApproveScope,
        allowed: true,
        priority: newApprovePriority,
      });
      setNewApproveApproverRole('');
      setNewApproveTargetRole('');
      await refreshAll('Saved role approval rule.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save approval rule.');
    } finally {
      setPermBusyKey(null);
    }
  }

  const roleNameById = useMemo(
    () => new Map((snapshot?.roles ?? []).map((r) => [r.id, r.name])),
    [snapshot]
  );

  if (isLoading && !snapshot) {
    return (
      <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8">
        <Loader2 className="h-6 w-6 animate-spin text-navy-800" aria-hidden="true" />
        <p className="mt-3 text-sm font-semibold text-navy-900">
          Loading hierarchical employee management…
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Hierarchical Employee Management & Registration Requests"
        subtitle="Every officer-initiated request and employee self-registration requires mandatory superior approval before account provisioning and activation."
        action={
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void loadData()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Sync Records
          </button>
        }
      />

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Segmented Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('employees')}
          className={`inline-flex min-h-9 items-center gap-2 rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'employees'
              ? 'bg-white text-navy-900 shadow-xs'
              : 'text-slate-600 hover:text-navy-900'
          }`}
        >
          <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Employees ({snapshot?.employees.length ?? 0})
        </button>

        {snapshot?.canCreateAnyRole && (
          <button
            type="button"
            onClick={() => setActiveTab('create')}
            className={`inline-flex min-h-9 items-center gap-2 rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'create'
                ? 'bg-white text-navy-900 shadow-xs'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Create Employee Request
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('approvals')}
          className={`inline-flex min-h-9 items-center gap-2 rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'approvals'
              ? 'bg-white text-navy-900 shadow-xs'
              : 'text-slate-600 hover:text-navy-900'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Registration Requests
          {(snapshot?.pendingAssignedToMeCount ?? 0) > 0 && (
            <span className="font-mono font-bold text-red-700 tabular-nums">
              ({snapshot?.pendingAssignedToMeCount})
            </span>
          )}
          {isCorporation && (snapshot?.escalatedUnassignedCount ?? 0) > 0 && (
            <span className="font-mono font-bold text-amber-800 tabular-nums">
              · {snapshot?.escalatedUnassignedCount} Unassigned
            </span>
          )}
        </button>

        {isCorporation && (
          <button
            type="button"
            onClick={() => setActiveTab('permissions')}
            className={`inline-flex min-h-9 items-center gap-2 rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'permissions'
                ? 'bg-white text-navy-900 shadow-xs'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            Role Hierarchy Policies
          </button>
        )}
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: SCOPED EMPLOYEE DIRECTORY & LIFECYCLE MANAGEMENT              */}
      {/* ==================================================================== */}
      {activeTab === 'employees' && snapshot && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={empSearch}
                onChange={(e) => setEmpSearch(e.target.value)}
                placeholder="Search employee name, ID, role, depot…"
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
              {(['all', 'active', 'invited', 'suspended', 'inactive'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setEmpStatusFilter(st)}
                  className={`min-h-8 rounded-md px-2.5 text-xs font-semibold capitalize whitespace-nowrap ${
                    empStatusFilter === st
                      ? 'bg-white text-navy-900 shadow-xs'
                      : 'text-slate-600 hover:text-navy-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {filteredEmployees.length === 0 ? (
              <div className="p-6">
                <EmptyStateBlock
                  title="No employees match this view"
                  description="Only approved and invited/active employee profiles within your organizational scope appear here."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Role & Scope</th>
                      <th className="px-4 py-3">Reports To</th>
                      <th className="px-4 py-3">Approved By</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Authorized Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredEmployees.map((emp) => {
                      const isSelf = emp.id === profile.id;
                      const isBusy = busyEmpId === emp.id;

                      return (
                        <tr key={emp.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-navy-900">
                              {emp.fullName}
                              {isSelf && (
                                <span className="ml-1.5 font-mono text-[11px] font-medium text-blue-700">
                                  (You)
                                </span>
                              )}
                            </p>
                            <p className="font-mono text-xs text-slate-500">
                              {emp.employeeCode}
                              {emp.designation ? ` · ${emp.designation}` : ''}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-navy-900">{emp.roleName}</p>
                            <p className="text-xs text-slate-500">
                              {emp.depotName ?? emp.divisionName ?? 'Corporation-Wide'}
                            </p>
                            <p className="mt-0.5 text-[11px] font-medium text-blue-800">
                              {formatApprovedModulesSummary(emp.roleCode, emp.approvedModules)}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">
                            {emp.reportsToLabel ?? '—'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">
                            {emp.approvedByLabel ?? (emp.roleCode === 'corporation' ? 'Bootstrap / HQ' : '—')}
                          </td>
                          <td className="px-4 py-3">
                            <StatusText
                              status={emp.status}
                              label={emp.status === 'invited' ? 'Invited (Unactivated)' : undefined}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedEmployee(emp)}
                                title="View reporting & audit details"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>

                              {isSelf || emp.roleCode === 'corporation' ? (
                                <span className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-500 whitespace-nowrap">
                                  <Lock className="h-3 w-3" aria-hidden="true" />
                                  Protected
                                </span>
                              ) : (
                                <>
                                  {(emp.status === 'active' || emp.status === 'invited') && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => openEditPermissionsModal(emp)}
                                      title="Choose which particular work options this staff member can see and use"
                                      className="inline-flex h-8 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-navy-900 hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                      Work Access
                                    </button>
                                  )}

                                  {emp.status === 'invited' && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        setError(null);
                                        setOfficerNewPassword('');
                                        setOfficerConfirmPassword('');
                                        setCopiedOfficerPassword(false);
                                        setPasswordTarget(emp);
                                      }}
                                      className="inline-flex h-8 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                                      Set Password &amp; Activate
                                    </button>
                                  )}

                                  {emp.status === 'active' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => {
                                          setError(null);
                                          setOfficerNewPassword('');
                                          setOfficerConfirmPassword('');
                                          setCopiedOfficerPassword(false);
                                          setPasswordTarget(emp);
                                        }}
                                        title="Manually set a new login password for this staff member"
                                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
                                      >
                                        <KeyRound className="h-3 w-3" aria-hidden="true" />
                                        Set Password
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handleLifecycleAction(emp, 'suspend_employee')
                                        }
                                        className="inline-flex h-8 items-center gap-1 rounded-md border border-amber-200 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50 whitespace-nowrap"
                                      >
                                        <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                                        Suspend
                                      </button>
                                    </>
                                  )}

                                  {emp.status === 'suspended' && emp.activatedAt && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleLifecycleAction(emp, 'reactivate_employee')
                                      }
                                      className="inline-flex h-8 items-center gap-1 rounded-md border border-emerald-200 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                      Reactivate
                                    </button>
                                  )}

                                  {emp.status !== 'inactive' && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        setDestructiveReason('');
                                        setDestructiveTarget({
                                          emp,
                                          action: 'permanently_disable_employee',
                                        });
                                      }}
                                      title="Permanently disable this account"
                                      className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 px-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                      Disable
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setDestructiveReason('');
                                      setDestructiveTarget({
                                        emp,
                                        action: 'remove_employee',
                                      });
                                    }}
                                    title="Permanently remove staff account"
                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-red-300 bg-red-50 px-2 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    Remove
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: CREATE EMPLOYEE ACCOUNT REQUEST FORM                          */}
      {/* ==================================================================== */}
      {activeTab === 'create' && snapshot && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="border-b border-slate-200 pb-4">
            <h3 className="text-base font-bold text-navy-900">
              Submit New Employee Account Request
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Submitting this form creates a <code className="font-mono">pending_approval</code> request only. No Supabase Auth account or portal access is granted until a designated superior approves the request and the employee activates their invitation.
            </p>
          </div>

          {permittedTargetRoles.length === 0 ? (
            <div className="mt-5">
              <EmptyStateBlock
                title="No employee creation permissions assigned to your role"
                description="Your current MSRTC role is not configured in role_creation_permissions to request subordinate staff accounts."
              />
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmitAccountRequest(e)} className="mt-5 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-navy-900">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={employeeName}
                    onChange={(e) => setEmployeeName(e.target.value)}
                    placeholder="e.g. Rajesh Deshmukh"
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-navy-900">
                    Employee ID (Unique) *
                  </label>
                  <input
                    type="text"
                    required
                    value={employeeCode}
                    onChange={(e) => setEmployeeCode(e.target.value)}
                    placeholder="e.g. EMP-VJP-0108"
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase text-navy-900 focus:border-navy-800 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-navy-900">
                    Official Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="officer@msrtc.gov.in"
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-navy-900">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-navy-900">
                    Designation
                  </label>
                  <input
                    type="text"
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    placeholder="e.g. Depot Manager — Grade II"
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-navy-900">
                    Requested Role (Permitted by Policy) *
                  </label>
                  <select
                    required
                    value={requestedRoleId}
                    onChange={(e) => setRequestedRoleId(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                  >
                    <option value="">Select permitted role…</option>
                    {permittedTargetRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.scope_level} scope)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Scoped Division, Depot, Reporting Officer, and Designated Approver */}
              <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
                {selectedTargetRole && selectedTargetRole.scope_level !== 'corporation' && (
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">
                      Division (Restricted to Authorized Scope) *
                    </label>
                    <select
                      required
                      disabled={!isCorporation}
                      value={divisionId}
                      onChange={(e) => {
                        setDivisionId(e.target.value);
                        setDepotId('');
                      }}
                      className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 disabled:bg-slate-100 focus:border-navy-800 focus:outline-none"
                    >
                      <option value="">Select division…</option>
                      {scopedDivisions.map((div) => (
                        <option key={div.id} value={div.id}>
                          {div.name} ({div.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {selectedTargetRole &&
                  (selectedTargetRole.scope_level === 'depot' ||
                    selectedTargetRole.scope_level === 'crew') && (
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">
                        Depot (Restricted to Authorized Scope) *
                      </label>
                      <select
                        required
                        disabled={
                          profile.databaseRole !== DatabaseStaffRole.Corporation &&
                          profile.databaseRole !== DatabaseStaffRole.Division
                        }
                        value={depotId}
                        onChange={(e) => setDepotId(e.target.value)}
                        className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 disabled:bg-slate-100 focus:border-navy-800 focus:outline-none"
                      >
                        <option value="">Select depot…</option>
                        {scopedDepots.map((dep) => (
                          <option key={dep.id} value={dep.id}>
                            {dep.name} ({dep.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                <div>
                  <label className="block text-xs font-semibold text-navy-900">
                    Immediate Reporting Officer
                  </label>
                  <select
                    value={reportsTo}
                    onChange={(e) => setReportsTo(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                  >
                    <option value="">Unassigned / Select reporting officer…</option>
                    {eligibleReportingOfficers.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName} ({emp.employeeCode}) — {emp.roleName}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {activeCreationRule?.allow_self_reporting_officer
                      ? 'Self-assignment as reporting officer is permitted by policy for this role.'
                      : 'Policy prevents assigning yourself as immediate reporting officer.'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-navy-900">
                    Designated Superior Approver *
                  </label>
                  <select
                    required
                    disabled={loadingApprovers || eligibleApprovers.length === 0}
                    value={preferredApproverId}
                    onChange={(e) => setPreferredApproverId(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 disabled:bg-slate-100 focus:border-navy-800 focus:outline-none"
                  >
                    {loadingApprovers ? (
                      <option value="">Checking authorized approvers…</option>
                    ) : eligibleApprovers.length === 0 ? (
                      <option value="">
                        No eligible superior approver active in this scope
                      </option>
                    ) : (
                      eligibleApprovers.map((ap) => (
                        <option key={ap.approver_id} value={ap.approver_id}>
                          {ap.full_name} ({ap.employee_code}) — {ap.role_name}
                        </option>
                      ))
                    )}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Creators can never approve their own requests. Only active, policy-authorized superior officers appear here.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="submit"
                  disabled={isSubmittingRequest || eligibleApprovers.length === 0}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50"
                >
                  {isSubmittingRequest && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  )}
                  Submit Request for Approval
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: ACCOUNT APPROVALS QUEUE                                       */}
      {/* ==================================================================== */}
      {activeTab === 'approvals' && snapshot && (
        <div className="space-y-4">
          {/* Corporation Admin Escalation Alerts when no active approver exists */}
          {isCorporation &&
            (snapshot.governanceNotifications.length > 0 ||
              snapshot.escalatedUnassignedCount > 0) && (
              <div
                role="alert"
                className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-800"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-amber-950">
                        Approver Escalation Alert — {snapshot.escalatedUnassignedCount} Pending{' '}
                        {snapshot.escalatedUnassignedCount === 1 ? 'Request' : 'Requests'} Without
                        an Active Approver
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('permissions')}
                        className="font-semibold text-navy-900 underline underline-offset-2 hover:text-navy-800"
                      >
                        Review Role Hierarchy Policies
                      </button>
                    </div>
                    <p className="leading-relaxed text-amber-900">
                      Requests without an active designated approver are never auto-approved.
                      Activate or configure an authorized approver for the target division/depot,
                      then click <strong>Re-route</strong> on the escalated request below.
                    </p>
                    {snapshot.governanceNotifications.length > 0 && (
                      <ul className="space-y-1.5 border-t border-amber-200 pt-2">
                        {snapshot.governanceNotifications.slice(0, 4).map((note) => (
                          <li key={note.id} className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-medium text-amber-950">
                              {note.title} — {note.message}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-amber-800">
                              {formatDateTime(note.created_at)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={reqSearch}
                onChange={(e) => setReqSearch(e.target.value)}
                placeholder="Search employee name, ID, role, department, depot, email…"
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
              {(
                [
                  { id: 'pending_approval', label: 'Pending Approval' },
                  { id: 'invited', label: 'Account Activation Pending' },
                  { id: 'activated', label: 'Active' },
                  { id: 'rejected', label: 'Rejected' },
                  { id: 'all', label: 'All' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReqFilter(tab.id)}
                  className={`min-h-8 rounded-md px-3 text-xs font-semibold whitespace-nowrap ${
                    reqFilter === tab.id
                      ? 'bg-white text-navy-900 shadow-xs'
                      : 'text-slate-600 hover:text-navy-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {filteredRequests.length === 0 ? (
              <div className="p-6">
                <EmptyStateBlock
                  title="No registration requests in this queue"
                  description="Self-registration and officer-initiated employee account requests within your organizational scope appear here with server-enforced approval controls."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Designation</th>
                      <th className="px-4 py-3">Division / Depot</th>
                      <th className="px-4 py-3">Department</th>
                      <th className="px-4 py-3">Email &amp; Mobile</th>
                      <th className="px-4 py-3">Designated Approver</th>
                      <th className="px-4 py-3">Submission Date</th>
                      <th className="px-4 py-3">Approval Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRequests.map((req) => {
                      const canAct =
                        req.approval_status === 'pending_approval' &&
                        Boolean(req.assigned_approver_id) &&
                        req.assigned_approver_id === profile.id &&
                        req.created_by !== profile.id;
                      const canCompleteActivation =
                        req.approval_status === 'approved' &&
                        (isCorporation ||
                          (Boolean(req.assigned_approver_id) &&
                            req.assigned_approver_id === profile.id) ||
                          req.approved_by === profile.id);
                      const canResendInvited =
                        req.approval_status === 'invited' &&
                        (isCorporation ||
                          req.assigned_approver_id === profile.id ||
                          req.approved_by === profile.id);
                      const isEscalatedUnassigned =
                        req.approval_status === 'pending_approval' && !req.assigned_approver_id;
                      const canCorpRerouteOrReject = isCorporation && isEscalatedUnassigned;
                      const isBusy = busyRequestId === req.id;

                      return (
                        <tr key={req.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-navy-900">{req.employee_name}</p>
                            <p className="font-mono text-xs text-slate-500">
                              {req.employee_code}
                              {' · '}
                              <span className="font-sans text-[11px] font-medium text-slate-600">
                                {req.requestSource === 'self_registration'
                                  ? 'Self-Registration'
                                  : 'Officer Request'}
                              </span>
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-navy-900">{req.requestedRoleName}</p>
                            {req.designation &&
                              req.designation.toLowerCase() !==
                                req.requestedRoleName.toLowerCase() && (
                                <p className="text-xs text-slate-500">{req.designation}</p>
                              )}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">
                            <p className="font-medium text-navy-900">
                              {req.divisionName ?? 'Corporation'}
                            </p>
                            {req.depotName && (
                              <p className="text-slate-500">{req.depotName}</p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">
                            {req.departmentLabel ?? '—'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">
                            <p className="font-mono text-navy-900">{req.email}</p>
                            <p className="font-mono text-slate-500">{req.phone ?? '—'}</p>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">
                            {isEscalatedUnassigned ? (
                              <span className="font-semibold text-amber-800">
                                Escalated · No Active Approver
                              </span>
                            ) : (
                              req.assignedApproverLabel
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                            {formatDateTime(req.created_at)}
                          </td>
                          <td className="px-4 py-3">
                            <StatusText
                              status={
                                req.approval_status === 'activated'
                                  ? 'active'
                                  : req.approval_status === 'rejected'
                                    ? 'cancelled'
                                    : req.approval_status === 'invited'
                                      ? 'scheduled'
                                      : 'delayed'
                              }
                              label={getRegistrationStatusLabel(req.approval_status)}
                            />
                            {req.approval_status === 'rejected' && req.approval_reason && (
                              <p
                                className="mt-1 max-w-[220px] text-[11px] leading-snug text-red-700"
                                title={req.approval_reason}
                              >
                                Reason: {req.approval_reason}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setViewingRequest(req)}
                                title="View full registration details"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>

                              {canAct && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => openApproveModal(req)}
                                    className="inline-flex h-8 items-center rounded-md bg-emerald-700 px-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    {isBusy ? 'Processing…' : 'Approve'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setError(null);
                                      setRejectingRequest(req);
                                      setRejectionReason('');
                                    }}
                                    className="inline-flex h-8 items-center rounded-md border border-red-200 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}

                              {(canCompleteActivation || canResendInvited) && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleDirectPasswordForRequest(req)}
                                  className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                                >
                                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                                  Set Password &amp; Activate
                                </button>
                              )}

                              {canCorpRerouteOrReject && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleRerouteRequest(req)}
                                    className="inline-flex h-8 items-center rounded-md border border-navy-800 bg-navy-900 px-2.5 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    {isBusy ? 'Routing…' : 'Re-route'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setRejectingRequest(req);
                                      setRejectionReason('');
                                    }}
                                    className="inline-flex h-8 items-center rounded-md border border-red-200 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 4: CORPORATION CONFIGURABLE CREATION & APPROVAL PERMISSIONS      */}
      {/* ==================================================================== */}
      {activeTab === 'permissions' && isCorporation && snapshot && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {/* Creation Permissions Matrix */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-navy-900">
                Role Creation Permissions ({snapshot.creationPermissions.length})
              </h3>
              <p className="text-xs text-slate-600">
                Configures which officer role can request which employee role and under what organizational scope.
              </p>
            </div>

            <form
              onSubmit={(e) => void handleAddCreationRule(e)}
              className="grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2"
            >
              <select
                required
                value={newCreateCreatorRole}
                onChange={(e) => setNewCreateCreatorRole(e.target.value)}
                className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="">Creator role…</option>
                {snapshot.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <select
                required
                value={newCreateTargetRole}
                onChange={(e) => setNewCreateTargetRole(e.target.value)}
                className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="">Target employee role…</option>
                {snapshot.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <select
                value={newCreateScope}
                onChange={(e) => setNewCreateScope(e.target.value as PermissionScope)}
                className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="corporation">Scope: Corporation</option>
                <option value="division">Scope: Division</option>
                <option value="depot">Scope: Depot</option>
              </select>
              <button
                type="submit"
                disabled={permBusyKey === 'new-create'}
                className="min-h-9 rounded-md bg-navy-900 px-3 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                Add / Update Rule
              </button>
              <label className="flex items-center gap-2 text-[11px] text-slate-700">
                <input
                  type="checkbox"
                  checked={newCreateAllowSelfReport}
                  onChange={(e) => setNewCreateAllowSelfReport(e.target.checked)}
                />
                Allow self as reporting officer
              </label>
              <label className="flex items-center gap-2 text-[11px] text-slate-700">
                <input
                  type="checkbox"
                  checked={newCreateExtraApproval}
                  onChange={(e) => setNewCreateExtraApproval(e.target.checked)}
                />
                Requires additional approval
              </label>
            </form>

            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
              {snapshot.creationPermissions.map((perm) => (
                <div
                  key={perm.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-navy-900">
                      {roleNameById.get(perm.creator_role_id) ?? 'Role'} →{' '}
                      {roleNameById.get(perm.target_role_id) ?? 'Role'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Scope: {humanizeCode(perm.organizational_scope)}
                      {perm.requires_additional_approval ? ' · Extra approval' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={permBusyKey === perm.id}
                    onClick={() =>
                      void handleToggleCreationPerm(
                        perm.id,
                        perm.creator_role_id,
                        perm.target_role_id,
                        perm.organizational_scope,
                        !perm.allowed,
                        perm.allow_self_reporting_officer,
                        perm.requires_additional_approval
                      )
                    }
                    className={`min-h-8 rounded-md border px-2.5 text-xs font-semibold whitespace-nowrap ${
                      perm.allowed
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-slate-50 text-slate-600'
                    }`}
                  >
                    {perm.allowed ? 'Allowed' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Approval Permissions Matrix */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-navy-900">
                Role Approval Permissions ({snapshot.approvalPermissions.length})
              </h3>
              <p className="text-xs text-slate-600">
                Configures which superior officer role can approve requests for each requested role and priority order.
              </p>
            </div>

            <form
              onSubmit={(e) => void handleAddApprovalRule(e)}
              className="grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2"
            >
              <select
                required
                value={newApproveApproverRole}
                onChange={(e) => setNewApproveApproverRole(e.target.value)}
                className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="">Approver role…</option>
                {snapshot.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <select
                required
                value={newApproveTargetRole}
                onChange={(e) => setNewApproveTargetRole(e.target.value)}
                className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="">Target employee role…</option>
                {snapshot.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <select
                  value={newApproveScope}
                  onChange={(e) => setNewApproveScope(e.target.value as PermissionScope)}
                  className="min-h-9 flex-1 rounded-md border border-slate-300 bg-white px-2 text-xs"
                >
                  <option value="corporation">Corporation</option>
                  <option value="division">Division</option>
                  <option value="depot">Depot</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={newApprovePriority}
                  onChange={(e) => setNewApprovePriority(Number(e.target.value))}
                  title="Approver priority (lower = preferred)"
                  className="min-h-9 w-20 rounded-md border border-slate-300 bg-white px-2 font-mono text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={permBusyKey === 'new-approve'}
                className="min-h-9 rounded-md bg-navy-900 px-3 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                Add / Update Rule
              </button>
            </form>

            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
              {snapshot.approvalPermissions.map((perm) => (
                <div
                  key={perm.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-navy-900">
                      {roleNameById.get(perm.approver_role_id) ?? 'Role'} approves{' '}
                      {roleNameById.get(perm.target_role_id) ?? 'Role'}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      Scope: {humanizeCode(perm.organizational_scope)} · Priority {perm.priority}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={permBusyKey === perm.id}
                    onClick={() =>
                      void handleToggleApprovalPerm(
                        perm.id,
                        perm.approver_role_id,
                        perm.target_role_id,
                        perm.organizational_scope,
                        !perm.allowed,
                        perm.priority
                      )
                    }
                    className={`min-h-8 rounded-md border px-2.5 text-xs font-semibold whitespace-nowrap ${
                      perm.allowed
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-slate-50 text-slate-600'
                    }`}
                  >
                    {perm.allowed ? 'Allowed' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* View Request Details Modal */}
      {viewingRequest && (
        <ModalShell
          title={`Registration Request — ${viewingRequest.employee_name}`}
          subtitle={`${viewingRequest.employee_code} · ${viewingRequest.requestedRoleName}`}
          onClose={() => setViewingRequest(null)}
        >
          <div className="space-y-4 text-xs">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Official Email</dt>
                <dd className="mt-0.5 font-mono font-semibold text-navy-900">
                  {viewingRequest.email}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Mobile Number</dt>
                <dd className="mt-0.5 font-mono font-semibold text-navy-900">
                  {viewingRequest.phone ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Approval Status</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {getRegistrationStatusLabel(viewingRequest.approval_status)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Request Source</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {viewingRequest.requestSource === 'self_registration'
                    ? 'Employee Self-Registration'
                    : 'Officer-Initiated Request'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Division / Depot</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {viewingRequest.divisionName ?? 'Corporation'}
                  {viewingRequest.depotName ? ` / ${viewingRequest.depotName}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Department</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {viewingRequest.departmentLabel ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Reporting Officer</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {viewingRequest.reportsToLabel ?? 'Assigned by hierarchy'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Submission Date</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums text-navy-900">
                  {formatDateTime(viewingRequest.created_at)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Submitted By</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {viewingRequest.createdByLabel}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Designated Approver</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {viewingRequest.assignedApproverLabel}
                </dd>
              </div>
              {viewingRequest.approval_reason && (
                <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-slate-500">Decision / Rejection Reason</dt>
                  <dd className="mt-1 font-medium text-navy-900">
                    {viewingRequest.approval_reason}
                  </dd>
                </div>
              )}
            </dl>

            {viewingRequest.approval_status === 'pending_approval' &&
              !viewingRequest.assigned_approver_id && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    No active approver matched the configured hierarchy for this scope. This request
                    remains in <strong>Pending Approval</strong> and has been escalated to
                    Corporation Administration.
                  </span>
                </div>
              )}

            {viewingRequest.approval_status === 'pending_approval' &&
              viewingRequest.created_by === profile.id && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Self-approval is disabled. Only the designated superior approver (
                    <strong>{viewingRequest.assignedApproverLabel}</strong>) can approve or reject
                    this request.
                  </span>
                </div>
              )}

            {viewingRequest.approval_status === 'pending_approval' &&
              viewingRequest.assigned_approver_id === profile.id &&
              viewingRequest.created_by !== profile.id && (
                <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingRequest;
                      setViewingRequest(null);
                      setRejectingRequest(target);
                      setRejectionReason('');
                    }}
                    className="min-h-9 rounded-lg border border-red-200 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    Reject Request
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingRequest;
                      setViewingRequest(null);
                      openApproveModal(target);
                    }}
                    className="min-h-9 rounded-lg bg-emerald-700 px-3.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    Approve Request
                  </button>
                </div>
              )}
          </div>
        </ModalShell>
      )}

      {/* Mandatory Approval Confirmation Modal — Direct Senior Officer Password Setup */}
      {approvingRequest && (
        <ModalShell
          title={`Confirm Approval — ${approvingRequest.employee_code}`}
          subtitle="Verify employee identity and set their login password directly (no email sent)."
          onClose={() => {
            if (busyRequestId !== approvingRequest.id) {
              setApprovingRequest(null);
              setApprovalPassword('');
              setApprovalConfirmPassword('');
              setError(null);
            }
          }}
        >
          <form onSubmit={(e) => void handleConfirmApprove(e)} className="space-y-4 text-xs">
            <dl className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Employee Name</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {approvingRequest.employee_name}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">MSRTC Employee ID</dt>
                <dd className="mt-0.5 font-mono font-semibold text-navy-900">
                  {approvingRequest.employee_code}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Approved Role &amp; Designation</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {approvingRequest.requestedRoleName}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Division / Depot</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {approvingRequest.divisionName ?? 'Corporation'}
                  {approvingRequest.depotName ? ` / ${approvingRequest.depotName}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Department</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {approvingRequest.departmentLabel ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Official Email</dt>
                <dd className="mt-0.5 font-mono font-semibold text-navy-900">
                  {approvingRequest.email}
                </dd>
              </div>
            </dl>

            <RoleModulePermissionSelector
              roleCode={approvingRequest.requestedRoleCode}
              roleName={approvingRequest.requestedRoleName}
              selectedModules={approvalSelectedModules}
              onChange={(next) => {
                setApprovalSelectedModules(next);
                if (error) setError(null);
              }}
              disabled={busyRequestId === approvingRequest.id}
            />

            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-emerald-950">
              Type a login password for <strong>{approvingRequest.employee_name}</strong> below (or
              click <strong>Generate</strong>). Approving activates their account immediately with
              only the checked work options above—share their Employee ID (
              <strong>{approvingRequest.employee_code}</strong>) and password directly with the
              staff member.
            </div>

            <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="approval-staff-password"
                  className="block text-xs font-semibold text-navy-900"
                >
                  Staff Login Password <span className="text-red-600">*</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const pwd = generateUniqueOfficerPassword(12);
                      setApprovalPassword(pwd);
                      setApprovalConfirmPassword(pwd);
                      setShowApprovalPassword(true);
                      setCopiedApprovalPassword(false);
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-navy-900/20 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-navy-900 hover:bg-blue-100"
                  >
                    <KeyRound className="h-3 w-3" aria-hidden="true" />
                    Generate
                  </button>
                  {approvalPassword.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof navigator !== 'undefined' && navigator.clipboard) {
                          void navigator.clipboard.writeText(approvalPassword).then(() => {
                            setCopiedApprovalPassword(true);
                            window.setTimeout(() => setCopiedApprovalPassword(false), 2000);
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedApprovalPassword ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          Copy
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="relative">
                <input
                  id="approval-staff-password"
                  type={showApprovalPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={approvalPassword}
                  onChange={(e) => {
                    setApprovalPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter staff password (min 8 characters)…"
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-3 pr-10 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowApprovalPassword((prev) => !prev)}
                  aria-label={showApprovalPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-1 my-auto inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                >
                  {showApprovalPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div>
                <label
                  htmlFor="approval-staff-password-confirm"
                  className="block text-xs font-semibold text-navy-900"
                >
                  Confirm Staff Password <span className="text-red-600">*</span>
                </label>
                <input
                  id="approval-staff-password-confirm"
                  type={showApprovalPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={approvalConfirmPassword}
                  onChange={(e) => {
                    setApprovalConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Re-enter the password to confirm…"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="approval-note"
                className="block text-xs font-semibold text-navy-900"
              >
                Approval Remark (Optional)
              </label>
              <textarea
                id="approval-note"
                rows={2}
                value={approvalNote}
                onChange={(e) => setApprovalNote(e.target.value)}
                placeholder="Optional verification note for the official audit trail…"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={busyRequestId === approvingRequest.id}
                onClick={() => {
                  setError(null);
                  setApprovalPassword('');
                  setApprovalConfirmPassword('');
                  setApprovingRequest(null);
                }}
                className="min-h-10 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyRequestId === approvingRequest.id}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {busyRequestId === approvingRequest.id && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                {busyRequestId === approvingRequest.id
                  ? 'Activating Account…'
                  : 'Approve & Activate Staff Account'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Reject Request Modal */}
      {rejectingRequest && (
        <ModalShell
          title={`Reject Request — ${rejectingRequest.employee_code}`}
          subtitle="Rejected requests are permanently blocked from provisioning or activation."
          onClose={() => setRejectingRequest(null)}
        >
          <form onSubmit={(e) => void handleConfirmReject(e)} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Mandatory Rejection Reason *
              </label>
              <textarea
                required
                rows={3}
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Explain why this account request is rejected…"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setRejectingRequest(null);
                }}
                className="min-h-10 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyRequestId === rejectingRequest.id}
                className="min-h-10 rounded-lg bg-red-700 px-4 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
              >
                {busyRequestId === rejectingRequest.id ? 'Rejecting…' : 'Confirm Rejection'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Employee Details & Reporting Modal */}
      {selectedEmployee && (
        <ModalShell
          title={selectedEmployee.fullName}
          subtitle={`${selectedEmployee.employeeCode} · ${selectedEmployee.roleName}`}
          onClose={() => setSelectedEmployee(null)}
        >
          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">Account Status</dt>
              <dd className="mt-1">
                <StatusText status={selectedEmployee.status} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Designation</dt>
              <dd className="mt-1 font-semibold text-navy-900">
                {selectedEmployee.designation ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Division / Depot</dt>
              <dd className="mt-1 font-semibold text-navy-900">
                {selectedEmployee.divisionName ?? 'Corporation'}
                {selectedEmployee.depotName ? ` / ${selectedEmployee.depotName}` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Immediate Reporting Officer</dt>
              <dd className="mt-1 font-semibold text-navy-900">
                {selectedEmployee.reportsToLabel ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Requested By</dt>
              <dd className="mt-1 font-semibold text-navy-900">
                {selectedEmployee.createdByLabel ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Approved By</dt>
              <dd className="mt-1 font-semibold text-navy-900">
                {selectedEmployee.approvedByLabel ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Activated At</dt>
              <dd className="mt-1 font-mono text-slate-700">
                {selectedEmployee.activatedAt
                  ? formatDateTime(selectedEmployee.activatedAt)
                  : 'Pending password setup'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Official Phone</dt>
              <dd className="mt-1 font-mono text-slate-700">
                {selectedEmployee.phone ?? '—'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-slate-500">Approved Work Access</dt>
              <dd className="mt-1 font-semibold text-navy-900">
                {formatApprovedModulesSummary(
                  selectedEmployee.roleCode,
                  selectedEmployee.approvedModules
                )}
              </dd>
            </div>
          </dl>

          {selectedEmployee.id !== profile.id && selectedEmployee.roleCode !== 'corporation' && (
            <div className="mt-6 border-t border-slate-200 pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Senior Officer Account Controls
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {(selectedEmployee.status === 'invited' || selectedEmployee.status === 'active') && (
                  <button
                    type="button"
                    disabled={busyEmpId === selectedEmployee.id}
                    onClick={() => {
                      const emp = selectedEmployee;
                      setSelectedEmployee(null);
                      openEditPermissionsModal(emp);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-navy-900 hover:bg-blue-100 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit Work Access
                  </button>
                )}

                {(selectedEmployee.status === 'invited' || selectedEmployee.status === 'active') && (
                  <button
                    type="button"
                    disabled={busyEmpId === selectedEmployee.id}
                    onClick={() => {
                      const emp = selectedEmployee;
                      setSelectedEmployee(null);
                      setError(null);
                      setOfficerNewPassword('');
                      setOfficerConfirmPassword('');
                      setCopiedOfficerPassword(false);
                      setPasswordTarget(emp);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    {selectedEmployee.status === 'invited'
                      ? 'Set Password & Activate'
                      : 'Set New Password'}
                  </button>
                )}

                {selectedEmployee.status === 'active' && (
                  <button
                    type="button"
                    disabled={busyEmpId === selectedEmployee.id}
                    onClick={() =>
                      void handleLifecycleAction(selectedEmployee, 'suspend_employee')
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                    Suspend Temporarily
                  </button>
                )}

                {selectedEmployee.status === 'suspended' && selectedEmployee.activatedAt && (
                  <button
                    type="button"
                    disabled={busyEmpId === selectedEmployee.id}
                    onClick={() =>
                      void handleLifecycleAction(selectedEmployee, 'reactivate_employee')
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Reactivate Account
                  </button>
                )}

                {selectedEmployee.status !== 'inactive' && (
                  <button
                    type="button"
                    disabled={busyEmpId === selectedEmployee.id}
                    onClick={() => {
                      const emp = selectedEmployee;
                      setSelectedEmployee(null);
                      setDestructiveReason('');
                      setDestructiveTarget({ emp, action: 'permanently_disable_employee' });
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                    Permanently Disable
                  </button>
                )}

                <button
                  type="button"
                  disabled={busyEmpId === selectedEmployee.id}
                  onClick={() => {
                    const emp = selectedEmployee;
                    setSelectedEmployee(null);
                    setDestructiveReason('');
                    setDestructiveTarget({ emp, action: 'remove_employee' });
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-700 px-3 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Remove Account
                </button>
              </div>
            </div>
          )}
        </ModalShell>
      )}

      {/* Set Password / Direct Activate Modal for Existing Staff */}
      {passwordTarget && (
        <ModalShell
          title={
            passwordTarget.status === 'invited'
              ? `Set Password & Activate — ${passwordTarget.employeeCode}`
              : `Set Staff Password — ${passwordTarget.employeeCode}`
          }
          subtitle={`${passwordTarget.fullName} · ${passwordTarget.roleName}`}
          onClose={() => {
            if (busyEmpId !== passwordTarget.id) {
              setPasswordTarget(null);
              setOfficerNewPassword('');
              setOfficerConfirmPassword('');
              setError(null);
            }
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (officerNewPassword.length < 8) {
                setError('Please enter a password of at least 8 characters.');
                return;
              }
              if (officerNewPassword !== officerConfirmPassword) {
                setError('Confirm password does not match.');
                return;
              }
              void handleLifecycleAction(
                passwordTarget,
                'set_employee_password',
                undefined,
                officerNewPassword
              );
            }}
            className="space-y-4 text-xs"
          >
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-950">
              {passwordTarget.status === 'invited'
                ? 'Setting a password here immediately activates this staff account without needing any email link. Share their Employee ID and password directly with the employee.'
                : 'Enter a new login password below and share it directly with the staff member (no email will be sent).'}
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="officer-set-password"
                  className="block text-xs font-semibold text-navy-900"
                >
                  New Login Password <span className="text-red-600">*</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const pwd = generateUniqueOfficerPassword(12);
                      setOfficerNewPassword(pwd);
                      setOfficerConfirmPassword(pwd);
                      setShowOfficerPassword(true);
                      setCopiedOfficerPassword(false);
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-navy-900/20 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-navy-900 hover:bg-blue-100"
                  >
                    <KeyRound className="h-3 w-3" aria-hidden="true" />
                    Generate
                  </button>
                  {officerNewPassword.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof navigator !== 'undefined' && navigator.clipboard) {
                          void navigator.clipboard.writeText(officerNewPassword).then(() => {
                            setCopiedOfficerPassword(true);
                            window.setTimeout(() => setCopiedOfficerPassword(false), 2000);
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedOfficerPassword ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          Copy
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="relative">
                <input
                  id="officer-set-password"
                  type={showOfficerPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={officerNewPassword}
                  onChange={(e) => {
                    setOfficerNewPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter password (min 8 characters)…"
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-3 pr-10 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowOfficerPassword((prev) => !prev)}
                  aria-label={showOfficerPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-1 my-auto inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                >
                  {showOfficerPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div>
                <label
                  htmlFor="officer-confirm-password"
                  className="block text-xs font-semibold text-navy-900"
                >
                  Confirm Password <span className="text-red-600">*</span>
                </label>
                <input
                  id="officer-confirm-password"
                  type={showOfficerPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={officerConfirmPassword}
                  onChange={(e) => {
                    setOfficerConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Re-enter password…"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-800"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyEmpId === passwordTarget.id}
                onClick={() => {
                  setPasswordTarget(null);
                  setOfficerNewPassword('');
                  setOfficerConfirmPassword('');
                  setError(null);
                }}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyEmpId === passwordTarget.id}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {busyEmpId === passwordTarget.id ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Saving…
                  </>
                ) : passwordTarget.status === 'invited' ? (
                  'Save Password & Activate Account'
                ) : (
                  'Save New Password'
                )}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Confirmation Modal for Permanently Disable / Remove Account */}
      {destructiveTarget && (
        <ModalShell
          title={
            destructiveTarget.action === 'remove_employee'
              ? `Remove Staff Account — ${destructiveTarget.emp.employeeCode}`
              : `Permanently Disable — ${destructiveTarget.emp.employeeCode}`
          }
          subtitle={`${destructiveTarget.emp.fullName} · ${destructiveTarget.emp.roleName}`}
          onClose={() => {
            if (!busyEmpId) {
              setDestructiveTarget(null);
              setDestructiveReason('');
            }
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleLifecycleAction(
                destructiveTarget.emp,
                destructiveTarget.action,
                destructiveReason.trim() || undefined
              );
            }}
            className="space-y-4"
          >
            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs leading-relaxed text-red-900">
              {destructiveTarget.action === 'remove_employee' ? (
                <>
                  <strong>Permanent Removal:</strong> This will delete{' '}
                  <strong>{destructiveTarget.emp.fullName}</strong> (
                  {destructiveTarget.emp.employeeCode}) from MSRTC staff accounts and revoke their
                  login identity completely. An immutable entry will remain in the audit log.
                </>
              ) : (
                <>
                  <strong>Permanent Disable:</strong> This will permanently lock{' '}
                  <strong>{destructiveTarget.emp.fullName}</strong> (
                  {destructiveTarget.emp.employeeCode}) out of the Staff Portal and mark the
                  account as <strong>Inactive / Disabled</strong> while preserving all historical
                  records.
                </>
              )}
            </div>

            <div>
              <label
                htmlFor="destructive-action-reason"
                className="block text-xs font-semibold text-navy-900"
              >
                Official Reason / Remark (Optional)
              </label>
              <textarea
                id="destructive-action-reason"
                rows={3}
                value={destructiveReason}
                onChange={(e) => setDestructiveReason(e.target.value)}
                placeholder={
                  destructiveTarget.action === 'remove_employee'
                    ? 'e.g., Duplicate registration, resigned before joining, wrong depot entry...'
                    : 'e.g., Retired, transferred out of MSRTC, disciplinary permanent deactivation...'
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-navy-800"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-800"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyEmpId === destructiveTarget.emp.id}
                onClick={() => {
                  setDestructiveTarget(null);
                  setDestructiveReason('');
                }}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyEmpId === destructiveTarget.emp.id}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-red-700 px-4 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
              >
                {busyEmpId === destructiveTarget.emp.id ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Processing…
                  </>
                ) : destructiveTarget.action === 'remove_employee' ? (
                  <>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Confirm Remove Account
                  </>
                ) : (
                  <>
                    <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                    Confirm Permanent Disable
                  </>
                )}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
      {/* Edit Approved Work Options Modal for Existing Staff */}
      {permissionsTarget && (
        <ModalShell
          title={`Approved Work Options — ${permissionsTarget.employeeCode}`}
          subtitle={`${permissionsTarget.fullName} · ${permissionsTarget.roleName}`}
          onClose={() => {
            if (busyEmpId !== permissionsTarget.id) {
              setPermissionsTarget(null);
              setEditingApprovedModules([]);
              setPermissionsNote('');
              setError(null);
            }
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (editingApprovedModules.length === 0) {
                setError('Select at least one work option before saving permissions.');
                return;
              }
              void handleLifecycleAction(
                permissionsTarget,
                'update_module_permissions',
                permissionsNote.trim() || undefined,
                undefined,
                editingApprovedModules
              );
            }}
            className="space-y-4 text-xs"
          >
            <RoleModulePermissionSelector
              roleCode={permissionsTarget.roleCode}
              roleName={permissionsTarget.roleName}
              selectedModules={editingApprovedModules}
              onChange={(next) => {
                setEditingApprovedModules(next);
                if (error) setError(null);
              }}
              disabled={busyEmpId === permissionsTarget.id}
            />

            <div>
              <label
                htmlFor="permissions-update-note"
                className="block text-xs font-semibold text-navy-900"
              >
                Audit Remark (Optional)
              </label>
              <input
                id="permissions-update-note"
                type="text"
                value={permissionsNote}
                onChange={(e) => setPermissionsNote(e.target.value)}
                placeholder="e.g., Enabled Live GPS & Vehicle Inspection only for Vaijapur duty..."
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-800"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                disabled={busyEmpId === permissionsTarget.id}
                onClick={() => {
                  setPermissionsTarget(null);
                  setEditingApprovedModules([]);
                  setPermissionsNote('');
                  setError(null);
                }}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  busyEmpId === permissionsTarget.id || editingApprovedModules.length === 0
                }
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {busyEmpId === permissionsTarget.id ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Saving Access…
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Save Approved Options
                  </>
                )}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
