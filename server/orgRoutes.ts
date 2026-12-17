// =============================================================================
// WHERE IS MY LAL PARI — PHASE 1 ORGANIZATIONAL MANAGEMENT SERVER ROUTES
//
// Mounted under `/api/org/*` inside `server.ts`.
// Security invariants:
//   - Every route requires a valid Supabase Auth Bearer JWT verified via Auth server.
//   - Caller role, active status, division_id, and depot_id are always loaded from
//     PostgreSQL (`public.profiles` + `public.roles`) — NEVER trusted from client body.
//   - Corporation Admin (`corporation`) manages organization-wide configuration,
//     Setup Wizard completion, divisions, departments, designations, and global rules.
//   - Division Officer (`division`) is strictly scoped to their own division (can manage
//     depots, depot positions, depot officer assignments, depot approval rules, and
//     depot CSV imports strictly within their own division — never cross-division or
//     corporation scope).
//   - Depot Manager (`depot_manager`) and below have read-only scoped views only.
//   - CSV/Excel imports never silently overwrite existing records and log every batch.
// =============================================================================

import express, { Router, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ROLE_RANK: Record<string, number> = {
  corporation: 1,
  division: 2,
  depot_operations: 3,
  depot_manager: 4,
  traffic_operations: 5,
  traffic_controller: 6,
  driver: 7,
  conductor: 7,
};

export interface OrgRouteDependencies {
  getClients: () => { userAuthClient: SupabaseClient; adminClient: SupabaseClient } | null;
  extractBearerToken: (req: Request) => string;
}

interface VerifiedCaller {
  userId: string;
  roleId: string;
  roleCode: string;
  roleScope: string;
  divisionId: string | null;
  depotId: string | null;
  fullName: string;
  employeeCode: string;
}

function isMissingRelationError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    /does not exist|could not find the table|relation .* does not exist/i.test(err.message ?? '')
  );
}

function cleanText(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function cleanNullableText(val: unknown, maxLen = 400): string | null {
  const s = cleanText(val, maxLen);
  return s.length > 0 ? s : null;
}

function cleanCode(val: unknown, maxLen = 64): string {
  return cleanText(val, maxLen).toUpperCase().replace(/\s+/g, '_');
}

function isValidStatus(val: unknown): val is 'active' | 'inactive' {
  return val === 'active' || val === 'inactive';
}

function isValidUuid(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

async function verifyActiveStaffCaller(
  req: Request,
  res: Response,
  deps: OrgRouteDependencies
): Promise<{ caller: VerifiedCaller; adminClient: SupabaseClient } | null> {
  const clients = deps.getClients();
  if (!clients) {
    res.status(503).json({
      code: 'SERVER_NOT_CONFIGURED',
      error: 'Server-side Supabase credentials are not configured.',
    });
    return null;
  }

  const token = deps.extractBearerToken(req);
  if (!token) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Staff authentication token is required.' });
    return null;
  }

  const { userAuthClient, adminClient } = clients;
  const { data: authData, error: authErr } = await userAuthClient.auth.getUser(token);
  if (authErr || !authData.user) {
    res.status(401).json({
      code: 'INVALID_SESSION',
      error: 'Invalid or expired staff session. Please sign in again.',
    });
    return null;
  }

  const userId = authData.user.id;
  const { data: prof, error: profErr } = await adminClient
    .from('profiles')
    .select('id, full_name, employee_code, role_id, division_id, depot_id, status')
    .eq('id', userId)
    .maybeSingle();

  if (profErr || !prof || prof.status !== 'active') {
    res.status(403).json({
      code: 'INACTIVE_OR_MISSING_STAFF',
      error: 'Only active verified MSRTC staff may access organizational management.',
    });
    return null;
  }

  const { data: roleRow, error: roleErr } = await adminClient
    .from('roles')
    .select('id, code, scope_level')
    .eq('id', prof.role_id)
    .maybeSingle();

  if (roleErr || !roleRow) {
    res.status(403).json({ code: 'INVALID_ROLE', error: 'Unable to verify staff role.' });
    return null;
  }

  return {
    adminClient,
    caller: {
      userId,
      roleId: roleRow.id,
      roleCode: roleRow.code,
      roleScope: roleRow.scope_level,
      divisionId: prof.division_id ?? null,
      depotId: prof.depot_id ?? null,
      fullName: prof.full_name,
      employeeCode: prof.employee_code,
    },
  };
}

function computeReadiness(params: {
  orgSettings: Record<string, unknown> | null;
  divisions: Array<{ id: string; status: string }>;
  depots: Array<{ id: string; division_id: string; status: string }>;
  departments: Array<{ id: string; status: string }>;
  designations: Array<{ id: string; role_id: string; status: string }>;
  roles: Array<{ id: string; code: string }>;
  approvalRules: Array<{ id: string; status: string }>;
  roleApprovalPermissions: Array<{ id: string; allowed: boolean }>;
}) {
  const activeDivIds = new Set(
    params.divisions.filter((d) => d.status === 'active').map((d) => d.id)
  );
  const corpRoleId = params.roles.find((r) => r.code === 'corporation')?.id ?? '';

  const hasOrganizationDetails = Boolean(
    params.orgSettings &&
      typeof params.orgSettings.organization_name === 'string' &&
      params.orgSettings.organization_name.trim().length >= 2
  );
  const hasActiveDivision = activeDivIds.size > 0;
  const hasActiveDepot = params.depots.some(
    (dep) => dep.status === 'active' && activeDivIds.has(dep.division_id)
  );
  const hasActiveDepartment = params.departments.some((d) => d.status === 'active');
  const hasActiveDesignation = params.designations.some(
    (des) => des.status === 'active' && des.role_id !== corpRoleId
  );
  const hasActiveApprovalRule =
    params.approvalRules.some((r) => r.status === 'active') ||
    params.roleApprovalPermissions.some((p) => p.allowed);

  const missingItems: string[] = [];
  if (!hasOrganizationDetails) missingItems.push('Organization details (official name)');
  if (!hasActiveDivision) missingItems.push('At least 1 active MSRTC Division');
  if (!hasActiveDepot) missingItems.push('At least 1 active Depot assigned to an active Division');
  if (!hasActiveDepartment) missingItems.push('At least 1 active Department');
  if (!hasActiveDesignation) missingItems.push('At least 1 active staff Designation');
  if (!hasActiveApprovalRule) missingItems.push('At least 1 active Approval Hierarchy rule');

  return {
    hasOrganizationDetails,
    hasActiveDivision,
    hasActiveDepot,
    hasActiveDepartment,
    hasActiveDesignation,
    hasActiveApprovalRule,
    canComplete: missingItems.length === 0,
    missingItems,
  };
}

export function createOrgManagementRouter(deps: OrgRouteDependencies): Router {
  const router = Router();

  // ---------------------------------------------------------------------------
  // 1. GET /api/org/bootstrap — Scoped organizational snapshot + readiness state
  // ---------------------------------------------------------------------------
  router.get('/bootstrap', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode === 'driver' || caller.roleCode === 'conductor') {
        res.status(403).json({
          code: 'INSUFFICIENT_AUTHORITY',
          error: 'Organizational management is restricted to administrative and operational officers.',
        });
        return;
      }

      const isCorp = caller.roleCode === 'corporation';
      const isDivision = caller.roleCode === 'division';

      // Build scoped queries so Division/Depot officers strictly receive only their own scope
      let divisionsQuery = adminClient.from('divisions').select('*').order('name', { ascending: true });
      let depotsQuery = adminClient.from('depots').select('*').order('name', { ascending: true });
      let profilesQuery = adminClient
        .from('profiles')
        .select('id, full_name, employee_code, phone, designation, role_id, division_id, depot_id, reports_to, status')
        .order('full_name', { ascending: true });

      if (isDivision && caller.divisionId) {
        divisionsQuery = divisionsQuery.eq('id', caller.divisionId);
        depotsQuery = depotsQuery.eq('division_id', caller.divisionId);
        profilesQuery = profilesQuery.eq('division_id', caller.divisionId);
      } else if (!isCorp) {
        if (caller.divisionId) divisionsQuery = divisionsQuery.eq('id', caller.divisionId);
        if (caller.depotId) {
          depotsQuery = depotsQuery.eq('id', caller.depotId);
          profilesQuery = profilesQuery.eq('depot_id', caller.depotId);
        }
      }

      const [
        rolesRes,
        divisionsRes,
        depotsRes,
        profilesRes,
        roleApprovalRes,
        roleCreationRes,
        orgSettingsRes,
        departmentsRes,
        designationsRes,
        positionsRes,
        assignmentsRes,
        approvalRulesRes,
        importLogsRes,
      ] = await Promise.all([
        adminClient.from('roles').select('*').order('code', { ascending: true }),
        divisionsQuery,
        depotsQuery,
        profilesQuery,
        adminClient.from('role_approval_permissions').select('*').order('priority', { ascending: true }),
        adminClient.from('role_creation_permissions').select('*'),
        adminClient
          .from('organization_settings')
          .select('*')
          .eq('singleton_key', 'MSRTC_PRIMARY')
          .maybeSingle(),
        adminClient.from('departments').select('*').order('name', { ascending: true }),
        adminClient.from('designations').select('*').order('name', { ascending: true }),
        adminClient.from('organizational_positions').select('*').order('title', { ascending: true }),
        adminClient
          .from('officer_assignments')
          .select('*')
          .order('assigned_at', { ascending: false }),
        adminClient
          .from('approval_hierarchy_rules')
          .select('*')
          .order('priority', { ascending: true }),
        adminClient
          .from('organization_import_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      const schemaMissing = [
        orgSettingsRes.error,
        departmentsRes.error,
        designationsRes.error,
        positionsRes.error,
        assignmentsRes.error,
        approvalRulesRes.error,
        importLogsRes.error,
      ].some((e) => isMissingRelationError(e));

      const roles = (rolesRes.data ?? []) as Array<{
        id: string;
        code: string;
        name: string;
        scope_level: string;
        portal_group: string;
        description: string;
      }>;
      const roleMap = new Map(roles.map((r) => [r.id, r]));

      const divisions = (divisionsRes.data ?? []) as Array<{ id: string; status: string }>;
      const depots = (depotsRes.data ?? []) as Array<{ id: string; division_id: string; status: string }>;
      const departments = schemaMissing ? [] : ((departmentsRes.data ?? []) as Array<{ id: string; status: string }>);
      const designations = schemaMissing
        ? []
        : ((designationsRes.data ?? []) as Array<{ id: string; role_id: string; status: string }>);

      const allPositions = schemaMissing
        ? []
        : ((positionsRes.data ?? []) as Array<{
            id: string;
            organizational_scope: string;
            division_id: string | null;
            depot_id: string | null;
          }>);
      const positions = isCorp
        ? allPositions
        : isDivision
          ? allPositions.filter(
              (p) => p.organizational_scope === 'corporation' || p.division_id === caller.divisionId
            )
          : allPositions.filter(
              (p) =>
                p.organizational_scope === 'corporation' ||
                (p.organizational_scope === 'division' && p.division_id === caller.divisionId) ||
                p.depot_id === caller.depotId
            );

      const allAssignments = schemaMissing
        ? []
        : ((assignmentsRes.data ?? []) as Array<{
            id: string;
            profile_id: string;
            division_id: string | null;
            depot_id: string | null;
          }>);
      const officerAssignments = isCorp
        ? allAssignments
        : isDivision
          ? allAssignments.filter((a) => a.division_id === caller.divisionId || a.profile_id === caller.userId)
          : allAssignments.filter((a) => a.depot_id === caller.depotId || a.profile_id === caller.userId);

      const allApprovalRules = schemaMissing
        ? []
        : ((approvalRulesRes.data ?? []) as Array<{
            id: string;
            division_id: string | null;
            depot_id: string | null;
            status: string;
          }>);
      const approvalRules = isCorp
        ? allApprovalRules
        : isDivision
          ? allApprovalRules.filter(
              (r) =>
                (r.division_id === null && r.depot_id === null) ||
                r.division_id === caller.divisionId
            )
          : allApprovalRules.filter(
              (r) =>
                (r.division_id === null && r.depot_id === null) ||
                (r.depot_id === null && r.division_id === caller.divisionId) ||
                r.depot_id === caller.depotId
            );

      const allImportLogs = schemaMissing
        ? []
        : ((importLogsRes.data ?? []) as Array<{
            id: string;
            uploaded_by: string | null;
            division_id: string | null;
          }>);
      const importLogs = isCorp
        ? allImportLogs
        : isDivision
          ? allImportLogs.filter(
              (l) => l.uploaded_by === caller.userId || l.division_id === caller.divisionId
            )
          : allImportLogs.filter((l) => l.uploaded_by === caller.userId);

      const staffProfiles = ((profilesRes.data ?? []) as Array<Record<string, unknown>>).map((p) => {
        const role = roleMap.get(String(p.role_id ?? ''));
        return {
          id: p.id,
          full_name: p.full_name,
          employee_code: p.employee_code,
          phone: p.phone ?? null,
          designation: p.designation ?? null,
          role_id: p.role_id,
          role_code: role?.code ?? 'unknown',
          role_name: role?.name ?? 'Unknown Role',
          role_scope: role?.scope_level ?? 'depot',
          division_id: p.division_id ?? null,
          depot_id: p.depot_id ?? null,
          department_id: p.department_id ?? null,
          designation_id: p.designation_id ?? null,
          reports_to: p.reports_to ?? null,
          status: p.status,
        };
      });

      const orgSettings = schemaMissing
        ? null
        : ((orgSettingsRes.data ?? null) as Record<string, unknown> | null);

      const readiness = computeReadiness({
        orgSettings,
        divisions,
        depots,
        departments,
        designations,
        roles,
        approvalRules,
        roleApprovalPermissions: (roleApprovalRes.data ?? []) as Array<{ id: string; allowed: boolean }>,
      });

      res.status(200).json({
        schemaReady: !schemaMissing,
        schemaNotice: schemaMissing
          ? 'Phase 1 organizational tables are not yet applied in Supabase. Run supabase/migrations/20261205000100_phase1_organizational_management.sql in the Supabase SQL Editor and refresh.'
          : null,
        callerScope: {
          userId: caller.userId,
          roleCode: caller.roleCode,
          divisionId: caller.divisionId,
          depotId: caller.depotId,
          canManageCorporation: isCorp,
          canManageDivision: isCorp || isDivision,
          canImport: isCorp || isDivision,
        },
        organizationSettings: orgSettings,
        roles,
        divisions,
        depots,
        departments,
        designations,
        positions,
        officerAssignments,
        approvalRules,
        roleApprovalPermissions: roleApprovalRes.data ?? [],
        roleCreationPermissions: roleCreationRes.data ?? [],
        staffProfiles,
        importLogs,
        readiness,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load organizational management data.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. POST /api/org/setup-progress — Save Organization Details & Wizard Progress
  //    Strictly Corporation Admin only
  // ---------------------------------------------------------------------------
  router.post('/setup-progress', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation') {
        res.status(403).json({
          code: 'CORPORATION_ONLY',
          error: 'Only an active Corporation Administrator may configure organization setup.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const organizationName = cleanText(body.organization_name, 160);
      if (organizationName.length < 2) {
        res.status(400).json({ error: 'Official organization name is required (min 2 characters).' });
        return;
      }

      const stepRaw = Number(body.setup_current_step);
      const setupCurrentStep =
        Number.isInteger(stepRaw) && stepRaw >= 1 && stepRaw <= 8 ? stepRaw : 1;

      const officialEmail = cleanNullableText(body.official_email, 160);
      if (officialEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(officialEmail)) {
        res.status(400).json({ error: 'Enter a valid official contact email address.' });
        return;
      }

      const officialWebsite = cleanNullableText(body.official_website, 200);
      if (officialWebsite && !/^https?:\/\//i.test(officialWebsite)) {
        res.status(400).json({ error: 'Official website must begin with https:// or http://' });
        return;
      }

      const progressObj =
        body.setup_progress && typeof body.setup_progress === 'object' && !Array.isArray(body.setup_progress)
          ? (body.setup_progress as Record<string, unknown>)
          : undefined;

      const upsertPayload: Record<string, unknown> = {
        singleton_key: 'MSRTC_PRIMARY',
        organization_name: organizationName,
        organization_short_name: cleanNullableText(body.organization_short_name, 40),
        organization_description: cleanNullableText(body.organization_description, 1000),
        official_email: officialEmail,
        official_phone: cleanNullableText(body.official_phone, 40),
        official_website: officialWebsite,
        headquarters_address: cleanNullableText(body.headquarters_address, 300),
        setup_current_step: setupCurrentStep,
        updated_by: caller.userId,
      };

      if (progressObj) {
        upsertPayload.setup_progress = progressObj;
      }

      const { data, error } = await adminClient
        .from('organization_settings')
        .upsert(upsertPayload, { onConflict: 'singleton_key' })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: null,
        depot_id: null,
        action: 'setup_wizard_updated',
        entity_type: 'organization',
        entity_id: data.id,
        metadata: {
          organization_name: organizationName,
          setup_current_step: setupCurrentStep,
        },
      });

      res.status(200).json({ organizationSettings: data });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save organization progress.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. POST /api/org/complete-setup — Validate All Requirements & Mark Complete
  //    Strictly Corporation Admin only; never falsely marks setup complete!
  // ---------------------------------------------------------------------------
  router.post('/complete-setup', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation') {
        res.status(403).json({
          code: 'CORPORATION_ONLY',
          error: 'Only an active Corporation Administrator may complete organization setup.',
        });
        return;
      }

      const [orgRes, divRes, depRes, deptRes, desRes, rolesRes, rulesRes, roleApprovalRes] =
        await Promise.all([
          adminClient
            .from('organization_settings')
            .select('*')
            .eq('singleton_key', 'MSRTC_PRIMARY')
            .maybeSingle(),
          adminClient.from('divisions').select('id, status'),
          adminClient.from('depots').select('id, division_id, status'),
          adminClient.from('departments').select('id, status'),
          adminClient.from('designations').select('id, role_id, status'),
          adminClient.from('roles').select('id, code'),
          adminClient.from('approval_hierarchy_rules').select('id, status'),
          adminClient.from('role_approval_permissions').select('id, allowed'),
        ]);

      const readiness = computeReadiness({
        orgSettings: (orgRes.data ?? null) as Record<string, unknown> | null,
        divisions: (divRes.data ?? []) as Array<{ id: string; status: string }>,
        depots: (depRes.data ?? []) as Array<{ id: string; division_id: string; status: string }>,
        departments: (deptRes.data ?? []) as Array<{ id: string; status: string }>,
        designations: (desRes.data ?? []) as Array<{ id: string; role_id: string; status: string }>,
        roles: (rolesRes.data ?? []) as Array<{ id: string; code: string }>,
        approvalRules: (rulesRes.data ?? []) as Array<{ id: string; status: string }>,
        roleApprovalPermissions: (roleApprovalRes.data ?? []) as Array<{ id: string; allowed: boolean }>,
      });

      if (!readiness.canComplete || !orgRes.data) {
        res.status(422).json({
          code: 'SETUP_INCOMPLETE',
          error: `Cannot mark organization setup complete. Missing required configuration: ${readiness.missingItems.join('; ')}.`,
          missingItems: readiness.missingItems,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const { data: updated, error: updateErr } = await adminClient
        .from('organization_settings')
        .update({
          setup_completed: true,
          setup_current_step: 8,
          setup_completed_at: nowIso,
          setup_completed_by: caller.userId,
          updated_by: caller.userId,
        })
        .eq('id', orgRes.data.id)
        .select('*')
        .single();

      if (updateErr) {
        res.status(500).json({ error: updateErr.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: null,
        depot_id: null,
        action: 'setup_wizard_completed',
        entity_type: 'organization',
        entity_id: updated.id,
        metadata: {
          organization_name: updated.organization_name,
          divisions_count: (divRes.data ?? []).length,
          depots_count: (depRes.data ?? []).length,
          departments_count: (deptRes.data ?? []).length,
          designations_count: (desRes.data ?? []).length,
        },
      });

      res.status(200).json({
        organizationSettings: updated,
        message: 'MSRTC organizational setup verified and marked complete.',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to complete organization setup.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Divisions CRUD (Soft deactivation only; Corporation Admin only)
  // ---------------------------------------------------------------------------
  router.post('/divisions', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation') {
        res.status(403).json({ error: 'Only Corporation Administrators can create divisions.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const code = cleanCode(body.code, 40);
      const name = cleanText(body.name, 140);
      const region = cleanNullableText(body.region, 120);
      const status = isValidStatus(body.status) ? body.status : 'active';

      if (code.length < 2 || name.length < 2) {
        res.status(400).json({ error: 'Division code and division name are required (min 2 chars).' });
        return;
      }

      const [dupCodeRes, dupNameRes] = await Promise.all([
        adminClient.from('divisions').select('id').ilike('code', code).limit(1).maybeSingle(),
        adminClient.from('divisions').select('id').ilike('name', name).limit(1).maybeSingle(),
      ]);

      if (dupCodeRes.data || dupNameRes.data) {
        res.status(409).json({
          error: `A division with code "${code}" or name "${name}" already exists.`,
        });
        return;
      }

      const { data, error } = await adminClient
        .from('divisions')
        .insert({ code, name, region, status })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: data.id,
        depot_id: null,
        action: 'division_created',
        entity_type: 'division',
        entity_id: data.id,
        metadata: { code, name, status },
      });

      res.status(201).json({ division: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create division.' });
    }
  });

  router.patch('/divisions/:id', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation') {
        res.status(403).json({ error: 'Only Corporation Administrators can update divisions.' });
        return;
      }

      const id = req.params.id;
      if (!isValidUuid(id)) {
        res.status(400).json({ error: 'Invalid division ID.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const updates: Record<string, unknown> = {};
      if (body.code !== undefined) {
        const code = cleanCode(body.code, 40);
        if (code.length < 2) {
          res.status(400).json({ error: 'Division code must be at least 2 characters.' });
          return;
        }
        updates.code = code;
      }
      if (body.name !== undefined) {
        const name = cleanText(body.name, 140);
        if (name.length < 2) {
          res.status(400).json({ error: 'Division name must be at least 2 characters.' });
          return;
        }
        updates.name = name;
      }
      if (body.region !== undefined) {
        updates.region = cleanNullableText(body.region, 120);
      }
      if (body.status !== undefined) {
        if (!isValidStatus(body.status)) {
          res.status(400).json({ error: 'Invalid division status.' });
          return;
        }
        updates.status = body.status;
      }

      const { data, error } = await adminClient
        .from('divisions')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: data.id,
        depot_id: null,
        action: 'division_updated',
        entity_type: 'division',
        entity_id: data.id,
        metadata: updates,
      });

      res.status(200).json({ division: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update division.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 5. Depots CRUD (Corporation Admin globally; Division Officer strictly own division)
  // ---------------------------------------------------------------------------
  router.post('/depots', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation' && caller.roleCode !== 'division') {
        res.status(403).json({ error: 'Only Corporation Administrators or Division Officers can add depots.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const divisionId = caller.roleCode === 'division' ? caller.divisionId : cleanText(body.division_id, 64);

      if (!isValidUuid(divisionId)) {
        res.status(400).json({ error: 'A valid parent division is required.' });
        return;
      }
      if (caller.roleCode === 'division' && body.division_id && body.division_id !== caller.divisionId) {
        res.status(403).json({ error: 'Division Officers cannot create depots in another division.' });
        return;
      }

      const code = cleanCode(body.code, 40);
      const name = cleanText(body.name, 140);
      const city = cleanText(body.city, 120);
      const district = cleanNullableText(body.district, 120);
      const state = cleanText(body.state, 80) || 'Maharashtra';
      const status = isValidStatus(body.status) ? body.status : 'active';

      if (code.length < 2 || name.length < 2 || city.length < 2) {
        res.status(400).json({ error: 'Depot code, depot name, and city/location are required.' });
        return;
      }

      const { data: parentDiv } = await adminClient
        .from('divisions')
        .select('id')
        .eq('id', divisionId)
        .maybeSingle();

      if (!parentDiv) {
        res.status(400).json({ error: 'Selected parent division does not exist.' });
        return;
      }

      const { data: dupCode } = await adminClient
        .from('depots')
        .select('id')
        .ilike('code', code)
        .maybeSingle();

      if (dupCode) {
        res.status(409).json({ error: `Depot code "${code}" is already registered.` });
        return;
      }

      const { data, error } = await adminClient
        .from('depots')
        .insert({ division_id: divisionId, code, name, city, district, state, status })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: divisionId,
        depot_id: data.id,
        action: 'depot_created',
        entity_type: 'depot',
        entity_id: data.id,
        metadata: { code, name, city, status },
      });

      res.status(201).json({ depot: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create depot.' });
    }
  });

  router.patch('/depots/:id', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation' && caller.roleCode !== 'division') {
        res.status(403).json({ error: 'Only Corporation Administrators or Division Officers can edit depots.' });
        return;
      }

      const id = req.params.id;
      if (!isValidUuid(id)) {
        res.status(400).json({ error: 'Invalid depot ID.' });
        return;
      }

      const { data: existing } = await adminClient
        .from('depots')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (!existing) {
        res.status(404).json({ error: 'Depot not found.' });
        return;
      }

      if (caller.roleCode === 'division' && existing.division_id !== caller.divisionId) {
        res.status(403).json({ error: 'Division Officers cannot modify depots outside their assigned division.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const updates: Record<string, unknown> = {};
      if (body.division_id !== undefined) {
        if (!isValidUuid(body.division_id)) {
          res.status(400).json({ error: 'Invalid parent division ID.' });
          return;
        }
        if (caller.roleCode === 'division' && body.division_id !== caller.divisionId) {
          res.status(403).json({ error: 'Division Officers cannot reassign depots to another division.' });
          return;
        }
        updates.division_id = body.division_id;
      }
      if (body.code !== undefined) updates.code = cleanCode(body.code, 40);
      if (body.name !== undefined) updates.name = cleanText(body.name, 140);
      if (body.city !== undefined) updates.city = cleanText(body.city, 120);
      if (body.district !== undefined) updates.district = cleanNullableText(body.district, 120);
      if (body.state !== undefined) updates.state = cleanText(body.state, 80) || 'Maharashtra';
      if (body.status !== undefined) {
        if (!isValidStatus(body.status)) {
          res.status(400).json({ error: 'Invalid depot status.' });
          return;
        }
        updates.status = body.status;
      }

      const { data, error } = await adminClient
        .from('depots')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: data.division_id,
        depot_id: data.id,
        action: 'depot_updated',
        entity_type: 'depot',
        entity_id: data.id,
        metadata: updates,
      });

      res.status(200).json({ depot: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update depot.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 6. Departments CRUD (Corporation Admin only)
  // ---------------------------------------------------------------------------
  router.post('/departments', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation') {
        res.status(403).json({ error: 'Only Corporation Administrators can manage departments.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const code = cleanCode(body.code, 40);
      const name = cleanText(body.name, 120);
      const description = cleanNullableText(body.description, 400);
      const scope = cleanText(body.organizational_scope, 20);
      const status = isValidStatus(body.status) ? body.status : 'active';

      if (code.length < 2 || name.length < 2) {
        res.status(400).json({ error: 'Department code and name are required (min 2 chars).' });
        return;
      }
      if (!['corporation', 'division', 'depot', 'all'].includes(scope)) {
        res.status(400).json({ error: 'Select a valid organizational scope (corporation, division, depot, or all).' });
        return;
      }

      const [dupCodeRes, dupNameRes] = await Promise.all([
        adminClient.from('departments').select('id').ilike('code', code).limit(1).maybeSingle(),
        adminClient.from('departments').select('id').ilike('name', name).limit(1).maybeSingle(),
      ]);

      if (dupCodeRes.data || dupNameRes.data) {
        res.status(409).json({ error: `Department "${code}" / "${name}" already exists.` });
        return;
      }

      const { data, error } = await adminClient
        .from('departments')
        .insert({
          code,
          name,
          description,
          organizational_scope: scope,
          status,
          created_by: caller.userId,
        })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: null,
        depot_id: null,
        action: 'department_created',
        entity_type: 'department',
        entity_id: data.id,
        metadata: { code, name, organizational_scope: scope, status },
      });

      res.status(201).json({ department: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create department.' });
    }
  });

  router.patch('/departments/:id', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation') {
        res.status(403).json({ error: 'Only Corporation Administrators can update departments.' });
        return;
      }

      const id = req.params.id;
      if (!isValidUuid(id)) {
        res.status(400).json({ error: 'Invalid department ID.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const updates: Record<string, unknown> = {};
      if (body.code !== undefined) updates.code = cleanCode(body.code, 40);
      if (body.name !== undefined) updates.name = cleanText(body.name, 120);
      if (body.description !== undefined) updates.description = cleanNullableText(body.description, 400);
      if (body.organizational_scope !== undefined) {
        const scope = cleanText(body.organizational_scope, 20);
        if (!['corporation', 'division', 'depot', 'all'].includes(scope)) {
          res.status(400).json({ error: 'Invalid organizational scope.' });
          return;
        }
        updates.organizational_scope = scope;
      }
      if (body.status !== undefined) {
        if (!isValidStatus(body.status)) {
          res.status(400).json({ error: 'Invalid status.' });
          return;
        }
        updates.status = body.status;
      }

      const { data, error } = await adminClient
        .from('departments')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: null,
        depot_id: null,
        action: 'department_updated',
        entity_type: 'department',
        entity_id: data.id,
        metadata: updates,
      });

      res.status(200).json({ department: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update department.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 7. Designations CRUD (Corporation Admin only; Corp Admin always non-public)
  // ---------------------------------------------------------------------------
  router.post('/designations', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation') {
        res.status(403).json({ error: 'Only Corporation Administrators can manage designations.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const code = cleanCode(body.code, 48);
      const name = cleanText(body.name, 120);
      const roleId = cleanText(body.role_id, 64);
      const departmentId = isValidUuid(body.department_id) ? body.department_id.trim() : null;
      const description = cleanNullableText(body.description, 400);
      const status = isValidStatus(body.status) ? body.status : 'active';

      if (code.length < 2 || name.length < 2 || !isValidUuid(roleId)) {
        res.status(400).json({ error: 'Designation code, name, and canonical role mapping are required.' });
        return;
      }

      const { data: roleRow } = await adminClient
        .from('roles')
        .select('id, code, scope_level')
        .eq('id', roleId)
        .maybeSingle();

      if (!roleRow) {
        res.status(400).json({ error: 'Selected MSRTC role does not exist.' });
        return;
      }

      const allowPublic = roleRow.code === 'corporation' ? false : Boolean(body.allow_public_registration ?? true);

      const [dupCodeRes, dupNameRes] = await Promise.all([
        adminClient.from('designations').select('id').ilike('code', code).limit(1).maybeSingle(),
        adminClient.from('designations').select('id').ilike('name', name).limit(1).maybeSingle(),
      ]);

      if (dupCodeRes.data || dupNameRes.data) {
        res.status(409).json({ error: `Designation "${code}" / "${name}" already exists.` });
        return;
      }

      const { data, error } = await adminClient
        .from('designations')
        .insert({
          code,
          name,
          role_id: roleRow.id,
          department_id: departmentId,
          organizational_level: roleRow.scope_level,
          description,
          allow_public_registration: allowPublic,
          status,
          created_by: caller.userId,
        })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: null,
        depot_id: null,
        action: 'designation_created',
        entity_type: 'designation',
        entity_id: data.id,
        metadata: { code, name, role_code: roleRow.code, allow_public_registration: allowPublic },
      });

      res.status(201).json({ designation: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create designation.' });
    }
  });

  router.patch('/designations/:id', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation') {
        res.status(403).json({ error: 'Only Corporation Administrators can update designations.' });
        return;
      }

      const id = req.params.id;
      if (!isValidUuid(id)) {
        res.status(400).json({ error: 'Invalid designation ID.' });
        return;
      }

      const { data: existing } = await adminClient
        .from('designations')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (!existing) {
        res.status(404).json({ error: 'Designation not found.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetRoleId = isValidUuid(body.role_id) ? body.role_id.trim() : existing.role_id;
      const { data: roleRow } = await adminClient
        .from('roles')
        .select('id, code, scope_level')
        .eq('id', targetRoleId)
        .maybeSingle();

      if (!roleRow) {
        res.status(400).json({ error: 'Invalid role mapping.' });
        return;
      }

      const updates: Record<string, unknown> = {
        role_id: roleRow.id,
        organizational_level: roleRow.scope_level,
      };
      if (body.code !== undefined) updates.code = cleanCode(body.code, 48);
      if (body.name !== undefined) updates.name = cleanText(body.name, 120);
      if (body.department_id !== undefined) {
        updates.department_id = isValidUuid(body.department_id) ? body.department_id.trim() : null;
      }
      if (body.description !== undefined) updates.description = cleanNullableText(body.description, 400);
      if (body.allow_public_registration !== undefined) {
        updates.allow_public_registration =
          roleRow.code === 'corporation' ? false : Boolean(body.allow_public_registration);
      }
      if (body.status !== undefined) {
        if (!isValidStatus(body.status)) {
          res.status(400).json({ error: 'Invalid status.' });
          return;
        }
        updates.status = body.status;
      }

      const { data, error } = await adminClient
        .from('designations')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: null,
        depot_id: null,
        action: 'designation_updated',
        entity_type: 'designation',
        entity_id: data.id,
        metadata: updates,
      });

      res.status(200).json({ designation: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update designation.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 8. Organizational Positions CRUD (Corp globally; Division strictly own depot positions)
  // ---------------------------------------------------------------------------
  router.post('/positions', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation' && caller.roleCode !== 'division') {
        res.status(403).json({ error: 'Only Corporation Administrators or Division Officers can create positions.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const code = cleanCode(body.code, 48);
      const title = cleanText(body.title, 140);
      const roleId = cleanText(body.role_id, 64);
      const scope = cleanText(body.organizational_scope, 20);

      if (code.length < 2 || title.length < 2 || !isValidUuid(roleId)) {
        res.status(400).json({ error: 'Position code, title, and role are required.' });
        return;
      }
      if (!['corporation', 'division', 'depot'].includes(scope)) {
        res.status(400).json({ error: 'Invalid organizational scope.' });
        return;
      }

      let divisionId = isValidUuid(body.division_id) ? body.division_id.trim() : null;
      let depotId = isValidUuid(body.depot_id) ? body.depot_id.trim() : null;

      if (caller.roleCode === 'division') {
        if (scope !== 'depot') {
          res.status(403).json({
            error: 'Division Officers may only create depot-level positions within their own division.',
          });
          return;
        }
        divisionId = caller.divisionId;
        if (!depotId) {
          res.status(400).json({ error: 'Select a depot within your division.' });
          return;
        }
        const { data: dep } = await adminClient
          .from('depots')
          .select('id, division_id')
          .eq('id', depotId)
          .maybeSingle();
        if (!dep || dep.division_id !== caller.divisionId) {
          res.status(403).json({ error: 'Selected depot does not belong to your assigned division.' });
          return;
        }
      }

      const { data: dup } = await adminClient
        .from('organizational_positions')
        .select('id')
        .ilike('code', code)
        .maybeSingle();

      if (dup) {
        res.status(409).json({ error: `Position code "${code}" already exists.` });
        return;
      }

      const { data, error } = await adminClient
        .from('organizational_positions')
        .insert({
          code,
          title,
          role_id: roleId,
          department_id: isValidUuid(body.department_id) ? body.department_id.trim() : null,
          designation_id: isValidUuid(body.designation_id) ? body.designation_id.trim() : null,
          organizational_scope: scope,
          division_id: scope === 'corporation' ? null : divisionId,
          depot_id: scope === 'depot' ? depotId : null,
          reports_to_position_id: isValidUuid(body.reports_to_position_id)
            ? body.reports_to_position_id.trim()
            : null,
          can_approve_registrations: Boolean(body.can_approve_registrations ?? true),
          status: isValidStatus(body.status) ? body.status : 'active',
          created_by: caller.userId,
        })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: data.division_id,
        depot_id: data.depot_id,
        action: 'position_created',
        entity_type: 'position',
        entity_id: data.id,
        metadata: { code, title, organizational_scope: scope },
      });

      res.status(201).json({ position: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create position.' });
    }
  });

  router.patch('/positions/:id', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation' && caller.roleCode !== 'division') {
        res.status(403).json({ error: 'Insufficient authority to update positions.' });
        return;
      }

      const id = req.params.id;
      if (!isValidUuid(id)) {
        res.status(400).json({ error: 'Invalid position ID.' });
        return;
      }

      const { data: existing } = await adminClient
        .from('organizational_positions')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (!existing) {
        res.status(404).json({ error: 'Organizational position not found.' });
        return;
      }

      if (
        caller.roleCode === 'division' &&
        (existing.organizational_scope !== 'depot' || existing.division_id !== caller.divisionId)
      ) {
        res.status(403).json({ error: 'Division Officers cannot modify positions outside their depot scope.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const updates: Record<string, unknown> = {};
      if (body.title !== undefined) updates.title = cleanText(body.title, 140);
      if (body.department_id !== undefined) {
        updates.department_id = isValidUuid(body.department_id) ? body.department_id.trim() : null;
      }
      if (body.designation_id !== undefined) {
        updates.designation_id = isValidUuid(body.designation_id) ? body.designation_id.trim() : null;
      }
      if (body.reports_to_position_id !== undefined) {
        updates.reports_to_position_id = isValidUuid(body.reports_to_position_id)
          ? body.reports_to_position_id.trim()
          : null;
      }
      if (body.can_approve_registrations !== undefined) {
        updates.can_approve_registrations = Boolean(body.can_approve_registrations);
      }
      if (body.status !== undefined) {
        if (!isValidStatus(body.status)) {
          res.status(400).json({ error: 'Invalid status.' });
          return;
        }
        updates.status = body.status;
      }

      const { data, error } = await adminClient
        .from('organizational_positions')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: data.division_id,
        depot_id: data.depot_id,
        action: 'position_updated',
        entity_type: 'position',
        entity_id: data.id,
        metadata: updates,
      });

      res.status(200).json({ position: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update position.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 9. Officer Assignments (Assign / Replace / Deactivate Verified Active Staff)
  //    Never creates fake officers; strictly validates active profile & org scope.
  // ---------------------------------------------------------------------------
  router.post('/officer-assignments', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation' && caller.roleCode !== 'division') {
        res.status(403).json({ error: 'Only Corporation Administrators or Division Officers can assign officers.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const positionId = cleanText(body.position_id, 64);
      const profileId = cleanText(body.profile_id, 64);
      const reportsToId = isValidUuid(body.reports_to_profile_id)
        ? body.reports_to_profile_id.trim()
        : null;
      const isPrimary = Boolean(body.is_primary ?? true);
      const replaceExisting = Boolean(body.replace_existing_active ?? false);
      const notes = cleanNullableText(body.notes, 400);

      if (!isValidUuid(positionId) || !isValidUuid(profileId)) {
        res.status(400).json({ error: 'Select both a valid organizational position and a verified staff account.' });
        return;
      }

      if (reportsToId && reportsToId === profileId) {
        res.status(400).json({ error: 'An officer cannot report to themselves.' });
        return;
      }

      const [posRes, profRes] = await Promise.all([
        adminClient.from('organizational_positions').select('*').eq('id', positionId).maybeSingle(),
        adminClient
          .from('profiles')
          .select('id, full_name, employee_code, role_id, division_id, depot_id, status')
          .eq('id', profileId)
          .maybeSingle(),
      ]);

      if (!posRes.data || posRes.data.status !== 'active') {
        res.status(400).json({ error: 'Selected organizational position does not exist or is inactive.' });
        return;
      }
      if (!profRes.data || profRes.data.status !== 'active') {
        res.status(400).json({
          error: 'Only verified, active MSRTC staff accounts may be assigned to an officer position.',
        });
        return;
      }

      const pos = posRes.data;
      const targetProf = profRes.data;

      // Division officer restrictions: strictly subordinate depot positions within own division, never self-escalation
      if (caller.roleCode === 'division') {
        if (profileId === caller.userId) {
          res.status(403).json({ error: 'Officers cannot modify their own organizational assignment.' });
          return;
        }
        if (pos.organizational_scope !== 'depot' || pos.division_id !== caller.divisionId) {
          res.status(403).json({
            error: 'Division Officers may only assign officers to depot positions within their own division.',
          });
          return;
        }
        if (targetProf.division_id !== caller.divisionId) {
          res.status(403).json({ error: 'Selected staff account belongs to a different division.' });
          return;
        }
      }

      // Verify officer role matches scope compatibility
      if (pos.organizational_scope === 'division' && targetProf.division_id !== pos.division_id) {
        res.status(400).json({
          error: 'This staff account is not assigned to the division required by this position.',
        });
        return;
      }
      if (pos.organizational_scope === 'depot' && targetProf.depot_id !== pos.depot_id) {
        res.status(400).json({
          error: 'This staff account is not assigned to the depot required by this position.',
        });
        return;
      }

      // Check existing active primary assignment on this position
      const { data: existingPrimary } = await adminClient
        .from('officer_assignments')
        .select('id, profile_id')
        .eq('position_id', positionId)
        .eq('assignment_status', 'active')
        .eq('is_primary', true)
        .maybeSingle();

      if (existingPrimary && isPrimary) {
        if (!replaceExisting) {
          res.status(409).json({
            code: 'POSITION_OCCUPIED',
            error:
              'This position already has an active primary officer. Choose "Replace existing officer" to safely archive the previous assignment.',
          });
          return;
        }

        await adminClient
          .from('officer_assignments')
          .update({
            assignment_status: 'replaced',
            ended_at: new Date().toISOString(),
            ended_by: caller.userId,
          })
          .eq('id', existingPrimary.id);
      }

      const { data: created, error: insertErr } = await adminClient
        .from('officer_assignments')
        .insert({
          position_id: positionId,
          profile_id: profileId,
          division_id: pos.division_id,
          depot_id: pos.depot_id,
          reports_to_profile_id: reportsToId,
          is_primary: isPrimary,
          assignment_status: 'active',
          assigned_by: caller.userId,
          notes,
        })
        .select('*')
        .single();

      if (insertErr) {
        res.status(400).json({ error: insertErr.message });
        return;
      }

      // Keep profiles.reports_to and optional department/designation links in sync (never escalating role)
      const profileSync: Record<string, unknown> = {};
      if (reportsToId && profileId !== caller.userId) profileSync.reports_to = reportsToId;
      if (pos.department_id) profileSync.department_id = pos.department_id;
      if (pos.designation_id) profileSync.designation_id = pos.designation_id;
      if (Object.keys(profileSync).length > 0) {
        await adminClient.from('profiles').update(profileSync).eq('id', profileId);
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: pos.division_id,
        depot_id: pos.depot_id,
        action: existingPrimary && replaceExisting ? 'officer_replaced' : 'officer_assigned',
        entity_type: 'officer_assignment',
        entity_id: created.id,
        metadata: {
          position_code: pos.code,
          employee_code: targetProf.employee_code,
          replaced_assignment_id: existingPrimary?.id ?? null,
        },
      });

      res.status(201).json({ assignment: created });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to assign officer.' });
    }
  });

  router.patch('/officer-assignments/:id', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation' && caller.roleCode !== 'division') {
        res.status(403).json({ error: 'Insufficient authority to update officer assignments.' });
        return;
      }

      const id = req.params.id;
      if (!isValidUuid(id)) {
        res.status(400).json({ error: 'Invalid assignment ID.' });
        return;
      }

      const { data: existing } = await adminClient
        .from('officer_assignments')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (!existing) {
        res.status(404).json({ error: 'Officer assignment not found.' });
        return;
      }

      if (caller.roleCode === 'division') {
        if (existing.profile_id === caller.userId) {
          res.status(403).json({ error: 'Officers cannot alter their own assignment.' });
          return;
        }
        if (existing.division_id !== caller.divisionId || !existing.depot_id) {
          res.status(403).json({ error: 'Division Officers may only manage depot assignments within their division.' });
          return;
        }
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const updates: Record<string, unknown> = {};
      if (body.reports_to_profile_id !== undefined) {
        const repId = isValidUuid(body.reports_to_profile_id) ? body.reports_to_profile_id.trim() : null;
        if (repId === existing.profile_id) {
          res.status(400).json({ error: 'An officer cannot report to themselves.' });
          return;
        }
        updates.reports_to_profile_id = repId;
      }
      if (body.notes !== undefined) updates.notes = cleanNullableText(body.notes, 400);
      if (body.assignment_status !== undefined) {
        const st = cleanText(body.assignment_status, 20);
        if (!['active', 'inactive', 'replaced'].includes(st)) {
          res.status(400).json({ error: 'Invalid assignment status.' });
          return;
        }
        updates.assignment_status = st;
        if (st !== 'active') {
          updates.ended_at = new Date().toISOString();
          updates.ended_by = caller.userId;
        } else {
          updates.ended_at = null;
          updates.ended_by = null;
        }
      }

      const { data, error } = await adminClient
        .from('officer_assignments')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      if (updates.reports_to_profile_id !== undefined && existing.profile_id !== caller.userId) {
        await adminClient
          .from('profiles')
          .update({ reports_to: updates.reports_to_profile_id })
          .eq('id', existing.profile_id);
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: data.division_id,
        depot_id: data.depot_id,
        action: updates.assignment_status === 'inactive' ? 'officer_deactivated' : 'officer_assigned',
        entity_type: 'officer_assignment',
        entity_id: data.id,
        metadata: updates,
      });

      res.status(200).json({ assignment: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update officer assignment.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 10. Approval Hierarchy Rules CRUD (Corp globally; Division strictly own depot rules)
  // ---------------------------------------------------------------------------
  router.post('/approval-rules', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation' && caller.roleCode !== 'division') {
        res.status(403).json({
          error: 'Only Corporation Administrators or Division Officers may configure approval rules.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const ruleName = cleanText(body.rule_name, 140);
      const targetRoleId = cleanText(body.target_role_id, 64);
      const approverRoleId = cleanText(body.approver_role_id, 64);
      const scope = cleanText(body.organizational_scope, 20);
      const priorityRaw = Number(body.priority ?? 10);
      const priority = Number.isInteger(priorityRaw) && priorityRaw >= 1 && priorityRaw <= 100 ? priorityRaw : 10;
      const status = isValidStatus(body.status) ? body.status : 'active';

      if (ruleName.length < 2 || !isValidUuid(targetRoleId) || !isValidUuid(approverRoleId)) {
        res.status(400).json({ error: 'Rule name, target role, and approver role are required.' });
        return;
      }
      if (!['corporation', 'division', 'depot'].includes(scope)) {
        res.status(400).json({ error: 'Invalid approval rule scope.' });
        return;
      }

      const { data: roleRows } = await adminClient
        .from('roles')
        .select('id, code, scope_level')
        .in('id', [targetRoleId, approverRoleId]);

      const targetRole = roleRows?.find((r) => r.id === targetRoleId);
      const approverRole = roleRows?.find((r) => r.id === approverRoleId);

      if (!targetRole || !approverRole) {
        res.status(400).json({ error: 'Invalid target or approver role.' });
        return;
      }

      if (approverRole.code === 'driver' || approverRole.code === 'conductor') {
        res.status(400).json({ error: 'Drivers and Conductors cannot be configured as approving roles.' });
        return;
      }

      const approverRank = ROLE_RANK[approverRole.code] ?? 99;
      const targetRank = ROLE_RANK[targetRole.code] ?? 99;
      if (approverRank > targetRank) {
        res.status(400).json({
          error: `Approver role (${approverRole.code}) cannot be lower in authority than target role (${targetRole.code}).`,
        });
        return;
      }

      let divisionId = isValidUuid(body.division_id) ? body.division_id.trim() : null;
      let depotId = isValidUuid(body.depot_id) ? body.depot_id.trim() : null;
      const assignedApproverProfileId = isValidUuid(body.assigned_approver_profile_id)
        ? body.assigned_approver_profile_id.trim()
        : null;

      if (caller.roleCode === 'division') {
        if (scope !== 'depot') {
          res.status(403).json({
            error: 'Division Officers may only configure depot-level approval rules within their division.',
          });
          return;
        }
        if (targetRole.code === 'corporation' || targetRole.code === 'division') {
          res.status(403).json({
            error: 'Division Officers cannot configure approval rules for Corporation or Division roles.',
          });
          return;
        }
        divisionId = caller.divisionId;
        if (depotId) {
          const { data: dep } = await adminClient
            .from('depots')
            .select('id, division_id')
            .eq('id', depotId)
            .maybeSingle();
          if (!dep || dep.division_id !== caller.divisionId) {
            res.status(403).json({ error: 'Selected depot does not belong to your assigned division.' });
            return;
          }
        }
      }

      const { data, error } = await adminClient
        .from('approval_hierarchy_rules')
        .insert({
          rule_name: ruleName,
          target_role_id: targetRoleId,
          approver_role_id: approverRoleId,
          organizational_scope: scope,
          division_id: scope === 'corporation' ? null : divisionId,
          depot_id: scope === 'depot' ? depotId : null,
          assigned_approver_profile_id: assignedApproverProfileId,
          priority,
          status,
          created_by: caller.userId,
        })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: data.division_id,
        depot_id: data.depot_id,
        action: 'approval_rule_updated',
        entity_type: 'approval_hierarchy',
        entity_id: data.id,
        metadata: {
          rule_name: ruleName,
          target_role: targetRole.code,
          approver_role: approverRole.code,
          scope,
          priority,
        },
      });

      res.status(201).json({ rule: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create approval rule.' });
    }
  });

  router.patch('/approval-rules/:id', async (req: Request, res: Response) => {
    try {
      const auth = await verifyActiveStaffCaller(req, res, deps);
      if (!auth) return;
      const { caller, adminClient } = auth;

      if (caller.roleCode !== 'corporation' && caller.roleCode !== 'division') {
        res.status(403).json({ error: 'Insufficient authority to update approval rules.' });
        return;
      }

      const id = req.params.id;
      if (!isValidUuid(id)) {
        res.status(400).json({ error: 'Invalid approval rule ID.' });
        return;
      }

      const { data: existing } = await adminClient
        .from('approval_hierarchy_rules')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (!existing) {
        res.status(404).json({ error: 'Approval rule not found.' });
        return;
      }

      if (
        caller.roleCode === 'division' &&
        (existing.organizational_scope !== 'depot' || existing.division_id !== caller.divisionId)
      ) {
        res.status(403).json({
          error: 'Division Officers cannot modify approval rules outside their division depot scope.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const updates: Record<string, unknown> = {};
      if (body.rule_name !== undefined) updates.rule_name = cleanText(body.rule_name, 140);
      if (body.assigned_approver_profile_id !== undefined) {
        updates.assigned_approver_profile_id = isValidUuid(body.assigned_approver_profile_id)
          ? body.assigned_approver_profile_id.trim()
          : null;
      }
      if (body.priority !== undefined) {
        const p = Number(body.priority);
        if (!Number.isInteger(p) || p < 1 || p > 100) {
          res.status(400).json({ error: 'Priority must be an integer between 1 and 100.' });
          return;
        }
        updates.priority = p;
      }
      if (body.status !== undefined) {
        if (!isValidStatus(body.status)) {
          res.status(400).json({ error: 'Invalid status.' });
          return;
        }
        updates.status = body.status;
      }

      const { data, error } = await adminClient
        .from('approval_hierarchy_rules')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: caller.userId,
        division_id: data.division_id,
        depot_id: data.depot_id,
        action: 'approval_rule_updated',
        entity_type: 'approval_hierarchy',
        entity_id: data.id,
        metadata: updates,
      });

      res.status(200).json({ rule: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update approval rule.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 11. POST /api/org/import — Safe CSV / Excel Batch Import (Up to 2MB JSON payload)
  //     - Respects uploader's organizational permissions strictly on the server.
  //     - Never silently overwrites existing records; skips duplicates safely so
  //       retries never create duplicates.
  //     - Persists import summary to `organization_import_logs` + `audit_logs`.
  // ---------------------------------------------------------------------------
  router.post(
    '/import',
    express.json({ limit: '2mb' }),
    async (req: Request, res: Response) => {
      try {
        const auth = await verifyActiveStaffCaller(req, res, deps);
        if (!auth) return;
        const { caller, adminClient } = auth;

        const isCorp = caller.roleCode === 'corporation';
        const isDivision = caller.roleCode === 'division';

        if (!isCorp && !isDivision) {
          res.status(403).json({
            error: 'Only Corporation Administrators or Division Officers can import organizational data.',
          });
          return;
        }

        const body = (req.body ?? {}) as {
          importType?: unknown;
          fileName?: unknown;
          rows?: unknown;
        };

        const importType = cleanText(body.importType, 32);
        const fileName = cleanText(body.fileName, 200) || 'upload.csv';
        const rows = Array.isArray(body.rows) ? (body.rows as Array<Record<string, unknown>>) : [];

        if (!['divisions', 'depots', 'departments', 'designations', 'positions'].includes(importType)) {
          res.status(400).json({ error: 'Unsupported import entity type.' });
          return;
        }

        if (isDivision && importType !== 'depots' && importType !== 'positions') {
          res.status(403).json({
            error: 'Division Officers are authorized to import only Depots or Depot Positions within their own division.',
          });
          return;
        }

        if (rows.length === 0) {
          res.status(400).json({ error: 'No rows provided for import.' });
          return;
        }
        if (rows.length > 500) {
          res.status(400).json({ error: 'Import batch exceeds maximum 500 rows per upload. Split into smaller files.' });
          return;
        }

        // Preload existing lookup maps to detect duplicates and parent relationships cleanly
        const [existingDivsRes, existingDepsRes, existingDeptsRes, existingDesRes, existingRolesRes, existingPosRes] =
          await Promise.all([
            adminClient.from('divisions').select('id, code, name'),
            adminClient.from('depots').select('id, division_id, code, name'),
            adminClient.from('departments').select('id, code, name'),
            adminClient.from('designations').select('id, code, name'),
            adminClient.from('roles').select('id, code, scope_level'),
            adminClient.from('organizational_positions').select('id, code'),
          ]);

        const divByCode = new Map(
          (existingDivsRes.data ?? []).map((d) => [d.code.toUpperCase(), d])
        );
        const divNameSet = new Set(
          (existingDivsRes.data ?? []).map((d) => d.name.trim().toLowerCase())
        );
        const depCodeSet = new Set(
          (existingDepsRes.data ?? []).map((d) => d.code.toUpperCase())
        );
        const depByCode = new Map(
          (existingDepsRes.data ?? []).map((d) => [d.code.toUpperCase(), d])
        );
        const deptCodeSet = new Set(
          (existingDeptsRes.data ?? []).map((d) => d.code.toUpperCase())
        );
        const deptNameSet = new Set(
          (existingDeptsRes.data ?? []).map((d) => d.name.trim().toLowerCase())
        );
        const desCodeSet = new Set(
          (existingDesRes.data ?? []).map((d) => d.code.toUpperCase())
        );
        const desNameSet = new Set(
          (existingDesRes.data ?? []).map((d) => d.name.trim().toLowerCase())
        );
        const roleByCode = new Map(
          (existingRolesRes.data ?? []).map((r) => [r.code.toLowerCase(), r])
        );
        const posCodeSet = new Set(
          (existingPosRes.data ?? []).map((p) => p.code.toUpperCase())
        );

        const rowResults: Array<{
          rowNumber: number;
          code: string;
          status: 'inserted' | 'skipped_duplicate' | 'error';
          reason?: string;
        }> = [];
        let insertedRows = 0;
        let skippedDuplicates = 0;
        let failedRows = 0;
        let validRows = 0;

        for (let idx = 0; idx < rows.length; idx++) {
          const row = rows[idx] ?? {};
          const rowNumber = idx + 2; // 1-based CSV line assuming row 1 is header

          if (importType === 'divisions') {
            const code = cleanCode(row.code, 40);
            const name = cleanText(row.name, 140);
            const region = cleanNullableText(row.region, 120);
            const rawStatus = cleanText(row.status, 20).toLowerCase() || 'active';

            if (code.length < 2 || name.length < 2) {
              failedRows += 1;
              rowResults.push({ rowNumber, code: code || '—', status: 'error', reason: 'Division code and name are required.' });
              continue;
            }
            if (!isValidStatus(rawStatus)) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: `Invalid status "${rawStatus}". Use active or inactive.` });
              continue;
            }
            if (divByCode.has(code) || divNameSet.has(name.toLowerCase())) {
              skippedDuplicates += 1;
              rowResults.push({ rowNumber, code, status: 'skipped_duplicate', reason: 'Division code or name already exists (not overwritten).' });
              continue;
            }

            validRows += 1;
            const { data: ins, error: insErr } = await adminClient
              .from('divisions')
              .insert({ code, name, region, status: rawStatus })
              .select('id, code, name')
              .single();

            if (insErr || !ins) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: insErr?.message ?? 'Insert failed.' });
            } else {
              insertedRows += 1;
              divByCode.set(code, ins);
              divNameSet.add(name.toLowerCase());
              rowResults.push({ rowNumber, code, status: 'inserted' });
            }
          } else if (importType === 'depots') {
            const code = cleanCode(row.code, 40);
            const name = cleanText(row.name, 140);
            const divisionCode = cleanCode(row.division_code, 40);
            const city = cleanText(row.city, 120);
            const district = cleanNullableText(row.district, 120);
            const state = cleanText(row.state, 80) || 'Maharashtra';
            const rawStatus = cleanText(row.status, 20).toLowerCase() || 'active';

            if (code.length < 2 || name.length < 2 || !divisionCode || city.length < 2) {
              failedRows += 1;
              rowResults.push({
                rowNumber,
                code: code || '—',
                status: 'error',
                reason: 'code, name, division_code, and city are required.',
              });
              continue;
            }
            if (!isValidStatus(rawStatus)) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: `Invalid status "${rawStatus}".` });
              continue;
            }
            const parentDiv = divByCode.get(divisionCode);
            if (!parentDiv) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: `Parent division code "${divisionCode}" not found.` });
              continue;
            }
            if (isDivision && parentDiv.id !== caller.divisionId) {
              failedRows += 1;
              rowResults.push({
                rowNumber,
                code,
                status: 'error',
                reason: `Unauthorized division "${divisionCode}". You may import depots only into your own division.`,
              });
              continue;
            }
            if (depCodeSet.has(code)) {
              skippedDuplicates += 1;
              rowResults.push({ rowNumber, code, status: 'skipped_duplicate', reason: 'Depot code already exists (not overwritten).' });
              continue;
            }

            validRows += 1;
            const { data: ins, error: insErr } = await adminClient
              .from('depots')
              .insert({
                division_id: parentDiv.id,
                code,
                name,
                city,
                district,
                state,
                status: rawStatus,
              })
              .select('id, division_id, code, name')
              .single();

            if (insErr || !ins) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: insErr?.message ?? 'Insert failed.' });
            } else {
              insertedRows += 1;
              depCodeSet.add(code);
              depByCode.set(code, ins);
              rowResults.push({ rowNumber, code, status: 'inserted' });
            }
          } else if (importType === 'departments') {
            const code = cleanCode(row.code, 40);
            const name = cleanText(row.name, 120);
            const description = cleanNullableText(row.description, 400);
            const scope = cleanText(row.organizational_scope, 20).toLowerCase() || 'all';
            const rawStatus = cleanText(row.status, 20).toLowerCase() || 'active';

            if (code.length < 2 || name.length < 2) {
              failedRows += 1;
              rowResults.push({ rowNumber, code: code || '—', status: 'error', reason: 'Department code and name are required.' });
              continue;
            }
            if (!['corporation', 'division', 'depot', 'all'].includes(scope)) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: `Invalid scope "${scope}".` });
              continue;
            }
            if (!isValidStatus(rawStatus)) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: `Invalid status "${rawStatus}".` });
              continue;
            }
            if (deptCodeSet.has(code) || deptNameSet.has(name.toLowerCase())) {
              skippedDuplicates += 1;
              rowResults.push({ rowNumber, code, status: 'skipped_duplicate', reason: 'Department code or name already exists (not overwritten).' });
              continue;
            }

            validRows += 1;
            const { error: insErr } = await adminClient.from('departments').insert({
              code,
              name,
              description,
              organizational_scope: scope,
              status: rawStatus,
              created_by: caller.userId,
            });
            if (insErr) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: insErr.message });
            } else {
              insertedRows += 1;
              deptCodeSet.add(code);
              deptNameSet.add(name.toLowerCase());
              rowResults.push({ rowNumber, code, status: 'inserted' });
            }
          } else if (importType === 'designations') {
            const code = cleanCode(row.code, 48);
            const name = cleanText(row.name, 120);
            const roleCode = cleanText(row.role_code, 40).toLowerCase();
            const description = cleanNullableText(row.description, 400);
            const rawPublic = cleanText(row.allow_public_registration, 12).toLowerCase();
            const rawStatus = cleanText(row.status, 20).toLowerCase() || 'active';

            if (code.length < 2 || name.length < 2 || !roleCode) {
              failedRows += 1;
              rowResults.push({ rowNumber, code: code || '—', status: 'error', reason: 'code, name, and role_code are required.' });
              continue;
            }
            const role = roleByCode.get(roleCode);
            if (!role) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: `Unknown canonical role_code "${roleCode}".` });
              continue;
            }
            if (!isValidStatus(rawStatus)) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: `Invalid status "${rawStatus}".` });
              continue;
            }
            if (desCodeSet.has(code) || desNameSet.has(name.toLowerCase())) {
              skippedDuplicates += 1;
              rowResults.push({ rowNumber, code, status: 'skipped_duplicate', reason: 'Designation code or name already exists (not overwritten).' });
              continue;
            }

            const allowPublic =
              role.code === 'corporation'
                ? false
                : rawPublic === 'false' || rawPublic === 'no' || rawPublic === '0'
                  ? false
                  : true;

            validRows += 1;
            const { error: insErr } = await adminClient.from('designations').insert({
              code,
              name,
              role_id: role.id,
              organizational_level: role.scope_level,
              description,
              allow_public_registration: allowPublic,
              status: rawStatus,
              created_by: caller.userId,
            });
            if (insErr) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: insErr.message });
            } else {
              insertedRows += 1;
              desCodeSet.add(code);
              desNameSet.add(name.toLowerCase());
              rowResults.push({ rowNumber, code, status: 'inserted' });
            }
          } else if (importType === 'positions') {
            const code = cleanCode(row.code, 48);
            const title = cleanText(row.title, 140);
            const roleCode = cleanText(row.role_code, 40).toLowerCase();
            const scope = cleanText(row.organizational_scope, 20).toLowerCase();
            const divisionCode = cleanCode(row.division_code, 40);
            const depotCode = cleanCode(row.depot_code, 40);
            const rawStatus = cleanText(row.status, 20).toLowerCase() || 'active';

            if (code.length < 2 || title.length < 2 || !roleCode || !['corporation', 'division', 'depot'].includes(scope)) {
              failedRows += 1;
              rowResults.push({ rowNumber, code: code || '—', status: 'error', reason: 'code, title, role_code, and organizational_scope are required.' });
              continue;
            }
            const role = roleByCode.get(roleCode);
            if (!role) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: `Unknown role_code "${roleCode}".` });
              continue;
            }
            if (!isValidStatus(rawStatus)) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: `Invalid status "${rawStatus}".` });
              continue;
            }
            if (isDivision && scope !== 'depot') {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: 'Division Officers can import only depot-scoped positions.' });
              continue;
            }

            let resolvedDivisionId: string | null = null;
            let resolvedDepotId: string | null = null;

            if (scope === 'division') {
              const div = divByCode.get(divisionCode);
              if (!div) {
                failedRows += 1;
                rowResults.push({ rowNumber, code, status: 'error', reason: `Division code "${divisionCode}" not found.` });
                continue;
              }
              resolvedDivisionId = div.id;
            } else if (scope === 'depot') {
              const dep = depByCode.get(depotCode);
              if (!dep) {
                failedRows += 1;
                rowResults.push({ rowNumber, code, status: 'error', reason: `Depot code "${depotCode}" not found.` });
                continue;
              }
              if (isDivision && dep.division_id !== caller.divisionId) {
                failedRows += 1;
                rowResults.push({ rowNumber, code, status: 'error', reason: `Depot "${depotCode}" is outside your division.` });
                continue;
              }
              resolvedDepotId = dep.id;
              resolvedDivisionId = dep.division_id;
            }

            if (posCodeSet.has(code)) {
              skippedDuplicates += 1;
              rowResults.push({ rowNumber, code, status: 'skipped_duplicate', reason: 'Position code already exists (not overwritten).' });
              continue;
            }

            validRows += 1;
            const { error: insErr } = await adminClient.from('organizational_positions').insert({
              code,
              title,
              role_id: role.id,
              organizational_scope: scope,
              division_id: resolvedDivisionId,
              depot_id: resolvedDepotId,
              can_approve_registrations: role.code !== 'driver' && role.code !== 'conductor',
              status: rawStatus,
              created_by: caller.userId,
            });
            if (insErr) {
              failedRows += 1;
              rowResults.push({ rowNumber, code, status: 'error', reason: insErr.message });
            } else {
              insertedRows += 1;
              posCodeSet.add(code);
              rowResults.push({ rowNumber, code, status: 'inserted' });
            }
          }
        }

        const importStatus: 'completed' | 'completed_with_errors' | 'failed' =
          failedRows === 0
            ? 'completed'
            : insertedRows > 0 || skippedDuplicates > 0
              ? 'completed_with_errors'
              : 'failed';

        const errorSummary = rowResults
          .filter((r) => r.status !== 'inserted')
          .slice(0, 100)
          .map((r) => ({ rowNumber: r.rowNumber, code: r.code, reason: r.reason ?? r.status }));

        const { data: logRow } = await adminClient
          .from('organization_import_logs')
          .insert({
            import_type: importType,
            file_name: fileName,
            uploaded_by: caller.userId,
            division_id: caller.divisionId,
            depot_id: caller.depotId,
            total_rows: rows.length,
            valid_rows: validRows,
            inserted_rows: insertedRows,
            skipped_duplicates: skippedDuplicates,
            failed_rows: failedRows,
            status: importStatus,
            error_summary: errorSummary,
          })
          .select('id')
          .maybeSingle();

        await adminClient.from('audit_logs').insert({
          user_id: caller.userId,
          division_id: caller.divisionId,
          depot_id: caller.depotId,
          action: 'csv_import_completed',
          entity_type: 'import_job',
          entity_id: logRow?.id ?? null,
          metadata: {
            import_type: importType,
            file_name: fileName,
            total_rows: rows.length,
            inserted_rows: insertedRows,
            skipped_duplicates: skippedDuplicates,
            failed_rows: failedRows,
          },
        });

        res.status(200).json({
          importLogId: logRow?.id ?? null,
          importType,
          fileName,
          totalRows: rows.length,
          validRows,
          insertedRows,
          skippedDuplicates,
          failedRows,
          status: importStatus,
          rowResults,
          message: `Import processed ${rows.length} row(s): ${insertedRows} inserted, ${skippedDuplicates} duplicate(s) skipped safely, ${failedRows} invalid.`,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to process import batch.',
        });
      }
    }
  );

  return router;
}
