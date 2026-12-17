/**
 * Canonical Per-Role Work Module & Option Permission Registry
 *
 * Used by BOTH the Express backend (server-side validation & API enforcement)
 * and the React frontend (approval modal checklists & dashboard sidebar/section filtering).
 *
 * Security & Backward-Compatibility Contract:
 * - Every role has a strict allowlist of valid work module IDs matching its dashboard sections.
 * - Cross-role or unknown module keys are always rejected server-side.
 * - `approvedModules === null` (or `undefined`) means unrestricted default role access
 *   for legacy/pre-existing accounts so no existing admin or staff account is locked out.
 * - `approvedModules: string[]` restricts the staff member exclusively to the listed options.
 */

export interface RoleModuleOption {
  id: string;
  label: string;
  group: string;
  description: string;
  recommendedBasic?: boolean;
}

export const ROLE_MODULE_CATALOG: Record<string, RoleModuleOption[]> = {
  corporation: [
    {
      id: 'overview',
      label: 'Executive Overview',
      group: 'Executive',
      description: 'View statewide KPI metrics, service totals, and executive status cards.',
      recommendedBasic: true,
    },
    {
      id: 'divisions',
      label: 'Divisions',
      group: 'Organization & People',
      description: 'View and manage MSRTC regional divisions.',
      recommendedBasic: true,
    },
    {
      id: 'depots',
      label: 'Depots',
      group: 'Organization & People',
      description: 'View and manage MSRTC bus depots across divisions.',
      recommendedBasic: true,
    },
    {
      id: 'employees',
      label: 'Employees & Approvals',
      group: 'Organization & People',
      description: 'Review staff registrations, approve accounts, and manage employee lifecycle.',
      recommendedBasic: true,
    },
    {
      id: 'role_permissions',
      label: 'Role Permissions',
      group: 'Organization & People',
      description: 'Configure who can create and approve subordinate staff roles.',
    },
    {
      id: 'organization_management',
      label: 'Organization Setup',
      group: 'Organization & People',
      description: 'Manage departments, designations, and organizational positions.',
    },
    {
      id: 'approval_hierarchy',
      label: 'Approval Hierarchy',
      group: 'Organization & People',
      description: 'Configure reporting officers and multi-level approval routing rules.',
    },
    {
      id: 'bus_fleet',
      label: 'Bus Fleet',
      group: 'Fleet & Network',
      description: 'Inspect and update MSRTC fleet inventory and operational status.',
    },
    {
      id: 'bus_stands',
      label: 'Bus Stands',
      group: 'Fleet & Network',
      description: 'Manage bus stands, GPS coordinates, and stand codes.',
    },
    {
      id: 'routes',
      label: 'Routes & Stops',
      group: 'Fleet & Network',
      description: 'Define bus corridors, route stops, and travel distances.',
    },
    {
      id: 'trips_and_services',
      label: 'Trips & Services',
      group: 'Operations & Reports',
      description: 'Inspect and supervise scheduled statewide bus trips.',
    },
    {
      id: 'reservations',
      label: 'Seat Reservations',
      group: 'Operations & Reports',
      description: 'Monitor passenger bookings, PNR tickets, and reservation occupancy.',
    },
    {
      id: 'delays_and_incidents',
      label: 'Delays & Incidents',
      group: 'Operations & Reports',
      description: 'Monitor delayed buses and reported operational incidents.',
    },
    {
      id: 'reports_and_analytics',
      label: 'Reports & Analytics',
      group: 'Operations & Reports',
      description: 'View statewide performance summaries and operational reports.',
    },
    {
      id: 'ai_analytics',
      label: 'AI Bus Analytics',
      group: 'Operations & Reports',
      description: 'Access AI demand insights and passenger search recommendations.',
    },
    {
      id: 'audit_logs',
      label: 'Audit Logs',
      group: 'Governance & System',
      description: 'Inspect immutable staff security and governance audit trails.',
    },
    {
      id: 'notifications',
      label: 'Notifications',
      group: 'Governance & System',
      description: 'Monitor system notification delivery logs and alerts.',
    },
    {
      id: 'official_data',
      label: 'Official MSRTC Data',
      group: 'Governance & System',
      description: 'Manage verified timetables and official MSRTC reference datasets.',
    },
    {
      id: 'pilot_deployment',
      label: 'Pilot Deployment',
      group: 'Governance & System',
      description: 'Configure and monitor Vaijapur Depot pilot deployment settings.',
    },
    {
      id: 'data_import',
      label: 'CSV Data Import',
      group: 'Governance & System',
      description: 'Bulk import organizational records via CSV.',
    },
    {
      id: 'settings',
      label: 'Settings',
      group: 'Governance & System',
      description: 'Update corporation-wide system configuration.',
    },
  ],

  division: [
    {
      id: 'overview',
      label: 'Division Overview',
      group: 'Overview',
      description: 'View division-level KPIs, fleet counts, and daily summary.',
      recommendedBasic: true,
    },
    {
      id: 'depots',
      label: 'Depots',
      group: 'Organization & Staff',
      description: 'Monitor depots belonging to the assigned division.',
      recommendedBasic: true,
    },
    {
      id: 'employees',
      label: 'Employees',
      group: 'Organization & Staff',
      description: 'View division staff roster and manage subordinate accounts.',
      recommendedBasic: true,
    },
    {
      id: 'approvals',
      label: 'Registration Approvals',
      group: 'Organization & Staff',
      description: 'Approve or reject staff registration requests in the division.',
      recommendedBasic: true,
    },
    {
      id: 'bus_fleet',
      label: 'Bus Fleet',
      group: 'Fleet & Operations',
      description: 'Review bus availability and operational status across division depots.',
    },
    {
      id: 'routes_and_trips',
      label: 'Routes & Trips',
      group: 'Fleet & Operations',
      description: 'Supervise routes, stops, and scheduled trips within the division.',
    },
    {
      id: 'reservations',
      label: 'Seat Reservations',
      group: 'Fleet & Operations',
      description: 'Review passenger seat bookings across division services.',
    },
    {
      id: 'live_operations',
      label: 'Live Operations',
      group: 'Fleet & Operations',
      description: 'Monitor active buses, delays, and real-time GPS tracking status.',
    },
    {
      id: 'reports',
      label: 'Reports',
      group: 'Analytics',
      description: 'View division operational performance and punctuality reports.',
    },
    {
      id: 'ai_analytics',
      label: 'AI Bus Analytics',
      group: 'Analytics',
      description: 'View AI-assisted route demand and passenger analytics.',
    },
    {
      id: 'pilot_deployment',
      label: 'Pilot Deployment',
      group: 'Analytics',
      description: 'Review pilot depot rollout metrics and checklists.',
    },
  ],

  depot_manager: [
    {
      id: 'overview',
      label: 'Depot Overview',
      group: 'Overview',
      description: 'View depot operational summary, fleet readiness, and daily metrics.',
      recommendedBasic: true,
    },
    {
      id: 'employees',
      label: 'Employee Supervision',
      group: 'Personnel & Approvals',
      description: 'Supervise depot staff accounts, passwords, and active status.',
      recommendedBasic: true,
    },
    {
      id: 'approvals',
      label: 'Registration Approvals',
      group: 'Personnel & Approvals',
      description: 'Approve or reject pending depot staff registration requests.',
      recommendedBasic: true,
    },
    {
      id: 'crew_monitoring',
      label: 'Driver & Conductor Monitor',
      group: 'Personnel & Approvals',
      description: 'Track driver and conductor duty availability and trip load.',
      recommendedBasic: true,
    },
    {
      id: 'buses',
      label: 'Bus Supervision',
      group: 'Fleet & Service',
      description: 'Inspect depot buses and approve fleet status updates.',
    },
    {
      id: 'daily_service',
      label: 'Daily Service Monitor',
      group: 'Fleet & Service',
      description: 'Monitor daily departures, delays, and completed trips.',
    },
    {
      id: 'reservations',
      label: 'Seat Reservations',
      group: 'Fleet & Service',
      description: 'Review passenger bookings and ticket status for depot trips.',
    },
    {
      id: 'maintenance',
      label: 'Maintenance Monitoring',
      group: 'Fleet & Service',
      description: 'Track buses under maintenance and reported mechanical defects.',
    },
    {
      id: 'live_monitoring',
      label: 'Live Bus Monitoring',
      group: 'Monitoring & Reports',
      description: 'Monitor live GPS positions and ETA accuracy for depot buses.',
    },
    {
      id: 'official_data',
      label: 'Official MSRTC Data',
      group: 'Monitoring & Reports',
      description: 'Review and verify official depot timetables and stand schedules.',
    },
    {
      id: 'reports',
      label: 'Performance Reports',
      group: 'Monitoring & Reports',
      description: 'View depot punctuality, trip completion, and crew reports.',
    },
    {
      id: 'ai_analytics',
      label: 'AI Bus Analytics',
      group: 'Monitoring & Reports',
      description: 'Access AI demand insights for depot corridors.',
    },
    {
      id: 'pilot_deployment',
      label: 'Pilot Deployment',
      group: 'Monitoring & Reports',
      description: 'Manage pilot readiness and field verification for the depot.',
    },
  ],

  depot_operations: [
    {
      id: 'overview',
      label: 'Depot Overview',
      group: 'Overview',
      description: 'View today’s depot dispatch summary and pending operational alerts.',
      recommendedBasic: true,
    },
    {
      id: 'bus_management',
      label: 'Bus Management',
      group: 'Fleet & Personnel',
      description: 'Register depot buses and manage bus operational readiness.',
      recommendedBasic: true,
    },
    {
      id: 'crew_management',
      label: 'Drivers & Conductors',
      group: 'Fleet & Personnel',
      description: 'View available drivers and conductors and monitor crew duty load.',
      recommendedBasic: true,
    },
    {
      id: 'maintenance',
      label: 'Maintenance',
      group: 'Fleet & Personnel',
      description: 'Mark buses for maintenance and track repair completion.',
    },
    {
      id: 'route_management',
      label: 'Routes & Stops',
      group: 'Routes & Scheduling',
      description: 'Create and update depot routes, intermediate bus stands, and timings.',
    },
    {
      id: 'trip_scheduling',
      label: 'Daily Trip Scheduling',
      group: 'Routes & Scheduling',
      description: 'Schedule date-specific trips with departure and arrival times.',
      recommendedBasic: true,
    },
    {
      id: 'trip_assignments',
      label: 'Trip Assignments',
      group: 'Routes & Scheduling',
      description: 'Assign buses, drivers, and conductors to daily scheduled trips.',
      recommendedBasic: true,
    },
    {
      id: 'reservations',
      label: 'Seat Reservations',
      group: 'Routes & Scheduling',
      description: 'Monitor passenger seat reservations and boarding lists.',
    },
    {
      id: 'daily_operations',
      label: 'Daily Operations',
      group: 'Live & Reports',
      description: 'Update live trip statuses, departures, delays, and completions.',
      recommendedBasic: true,
    },
    {
      id: 'gps_monitoring',
      label: 'GPS Monitoring',
      group: 'Live & Reports',
      description: 'Monitor real-time GPS broadcasts from depot drivers and conductors.',
    },
    {
      id: 'reports',
      label: 'Reports',
      group: 'Live & Reports',
      description: 'View depot operational performance and trip logs.',
    },
    {
      id: 'ai_analytics',
      label: 'AI Bus Analytics',
      group: 'Live & Reports',
      description: 'View AI demand insights for depot routes.',
    },
    {
      id: 'official_data',
      label: 'Official MSRTC Data',
      group: 'Governance',
      description: 'Manage verified depot timetables and official bus stand schedules.',
    },
    {
      id: 'pilot_deployment',
      label: 'Pilot Deployment',
      group: 'Governance',
      description: 'Configure and track depot pilot operations.',
    },
    {
      id: 'approvals',
      label: 'Registration Approvals',
      group: 'Governance',
      description: 'Review and approve eligible depot crew registration requests.',
    },
  ],

  traffic_operations: [
    {
      id: 'overview',
      label: 'Overview',
      group: 'Workspace',
      description: 'View authenticated Traffic Operations summary and depot scope.',
      recommendedBasic: true,
    },
    {
      id: 'employee-management',
      label: 'Employee Management',
      group: 'Personnel',
      description: 'View depot operational crew and submit permitted staff requests.',
      recommendedBasic: true,
    },
    {
      id: 'account-approvals',
      label: 'Registration Requests',
      group: 'Personnel',
      description: 'Review pending driver, conductor, or controller requests assigned to you.',
    },
    {
      id: 'route-planning',
      label: 'Route Master',
      group: 'Traffic Control',
      description: 'Coordinate route plans, intermediate stops, and duration estimates.',
      recommendedBasic: true,
    },
    {
      id: 'trip-rosters',
      label: 'Trip Rosters',
      group: 'Traffic Control',
      description: 'Coordinate date-specific services and driver/conductor rosters.',
      recommendedBasic: true,
    },
  ],

  traffic_controller: [
    {
      id: 'overview',
      label: 'Overview',
      group: 'Workspace',
      description: 'View authenticated Traffic Controller summary and stand scope.',
      recommendedBasic: true,
    },
    {
      id: 'employee-management',
      label: 'Employee Management',
      group: 'Personnel',
      description: 'Submit permitted driver and conductor account requests.',
    },
    {
      id: 'account-approvals',
      label: 'Registration Requests',
      group: 'Personnel',
      description: 'Track approval status of employee registration requests.',
    },
    {
      id: 'stand-dispatch',
      label: 'Stand Dispatch',
      group: 'Dispatch Control',
      description: 'Monitor boarding, departure, delay, and arrival statuses at stands.',
      recommendedBasic: true,
    },
    {
      id: 'active-trips',
      label: 'Daily Trips',
      group: 'Dispatch Control',
      description: 'Update operational trip statuses for date-specific depot trips.',
      recommendedBasic: true,
    },
  ],

  driver: [
    {
      id: 'dashboard',
      label: 'Dashboard Home',
      group: 'Trip Duty',
      description: 'View today’s assigned trip summary, bus info, and quick status.',
      recommendedBasic: true,
    },
    {
      id: 'my-trips',
      label: 'My Assigned Trips',
      group: 'Trip Duty',
      description: 'View assigned trips and start or complete trips.',
      recommendedBasic: true,
    },
    {
      id: 'trip-details',
      label: 'Trip Details',
      group: 'Trip Duty',
      description: 'Inspect route stops, scheduled timings, and conductor details.',
      recommendedBasic: true,
    },
    {
      id: 'live-gps',
      label: 'Live GPS Tracking',
      group: 'Field Operations',
      description: 'Start and broadcast real-time bus GPS location to passengers.',
      recommendedBasic: true,
    },
    {
      id: 'vehicle-inspection',
      label: 'Vehicle Inspection',
      group: 'Field Operations',
      description: 'Submit mandatory pre-trip brake, tyre, light, and safety checks.',
    },
    {
      id: 'report-problem',
      label: 'Report Vehicle Problem',
      group: 'Field Operations',
      description: 'Report mechanical breakdowns, delays, or road emergencies to depot.',
    },
    {
      id: 'route-info',
      label: 'Route Information',
      group: 'Reference & Account',
      description: 'View full ordered bus stands, distances, and expected arrival times.',
    },
    {
      id: 'notifications',
      label: 'Notifications',
      group: 'Reference & Account',
      description: 'Read trip assignment notices and depot alerts.',
    },
    {
      id: 'profile',
      label: 'My Profile',
      group: 'Reference & Account',
      description: 'View Driver ID, depot assignment, and update contact phone.',
      recommendedBasic: true,
    },
  ],

  conductor: [
    {
      id: 'dashboard',
      label: 'Dashboard Home',
      group: 'Trip Duty',
      description: 'View active trip overview, bus number, and duty summary.',
      recommendedBasic: true,
    },
    {
      id: 'my-trips',
      label: 'My Trips',
      group: 'Trip Duty',
      description: 'View assigned trips and start or complete trip duties.',
      recommendedBasic: true,
    },
    {
      id: 'trip-details',
      label: 'Trip Details',
      group: 'Trip Duty',
      description: 'Inspect complete trip schedule, bus details, and assigned driver.',
      recommendedBasic: true,
    },
    {
      id: 'live-location',
      label: 'Live Location',
      group: 'Field Operations',
      description: 'Share live bus GPS coordinates from the conductor device.',
    },
    {
      id: 'passenger-boarding',
      label: 'Passenger Boarding & Tickets',
      group: 'Field Operations',
      description: 'Verify PNR/QR tickets and mark passengers boarded or no-show.',
      recommendedBasic: true,
    },
    {
      id: 'bus-stands',
      label: 'Bus Stands',
      group: 'Field Operations',
      description: 'Confirm arrival and departure at each intermediate bus stand.',
      recommendedBasic: true,
    },
    {
      id: 'report-issue',
      label: 'Report Issue',
      group: 'Field Operations',
      description: 'Log traffic delays, breakdowns, or passenger emergencies.',
    },
    {
      id: 'notifications',
      label: 'Notifications',
      group: 'Reference & Account',
      description: 'Receive depot messages and trip updates.',
    },
    {
      id: 'profile',
      label: 'My Profile',
      group: 'Reference & Account',
      description: 'View Conductor ID, depot assignment, and update phone number.',
      recommendedBasic: true,
    },
  ],
};

export function getRoleModuleCatalog(roleCode: string | null | undefined): RoleModuleOption[] {
  if (!roleCode) return [];
  return ROLE_MODULE_CATALOG[roleCode] ?? [];
}

export function getRoleModuleIds(roleCode: string | null | undefined): string[] {
  return getRoleModuleCatalog(roleCode).map((m) => m.id);
}

export function getRecommendedBasicModules(roleCode: string | null | undefined): string[] {
  const catalog = getRoleModuleCatalog(roleCode);
  const basic = catalog.filter((m) => m.recommendedBasic).map((m) => m.id);
  return basic.length > 0 ? basic : catalog.slice(0, 1).map((m) => m.id);
}

export interface SanitizeApprovedModulesResult {
  valid: boolean;
  modules: string[] | null;
  invalidKeys: string[];
  error?: string;
}

/**
 * Strictly validates and sanitizes an `approvedModules` payload for a given role.
 * - `undefined` or `null` -> returns `{ valid: true, modules: null }` (full role access).
 * - Non-empty array of strings -> verifies every key belongs to the target role's catalog
 *   (prevents cross-role injection / privilege escalation) and preserves canonical order.
 * - Empty array -> rejected so an approved staff member is never left with zero usable screens.
 */
export function sanitizeApprovedModules(
  roleCode: string | null | undefined,
  requestedModules: unknown
): SanitizeApprovedModulesResult {
  if (requestedModules === undefined || requestedModules === null) {
    return { valid: true, modules: null, invalidKeys: [] };
  }

  if (!Array.isArray(requestedModules)) {
    return {
      valid: false,
      modules: null,
      invalidKeys: [],
      error: 'Approved work options must be provided as a list of valid module IDs.',
    };
  }

  const catalog = getRoleModuleCatalog(roleCode);
  if (catalog.length === 0) {
    return {
      valid: false,
      modules: null,
      invalidKeys: [],
      error: `No module permission catalog is defined for role "${String(roleCode ?? '')}".`,
    };
  }

  const allowedSet = new Set(catalog.map((item) => item.id));
  const requestedSet = new Set<string>();
  const invalidKeys: string[] = [];

  for (const raw of requestedModules) {
    if (typeof raw !== 'string') {
      invalidKeys.push(String(raw));
      continue;
    }
    const key = raw.trim();
    if (!allowedSet.has(key)) {
      invalidKeys.push(key);
    } else {
      requestedSet.add(key);
    }
  }

  if (invalidKeys.length > 0) {
    return {
      valid: false,
      modules: null,
      invalidKeys,
      error: `Invalid or unauthorized work options for this role: ${invalidKeys.slice(0, 5).join(', ')}.`,
    };
  }

  if (requestedSet.size === 0) {
    return {
      valid: false,
      modules: null,
      invalidKeys: [],
      error: 'Select at least one approved work option before saving or approving this staff account.',
    };
  }

  // Return deduplicated list in canonical catalog order
  const canonical = catalog.filter((item) => requestedSet.has(item.id)).map((item) => item.id);
  return { valid: true, modules: canonical, invalidKeys: [] };
}

/**
 * Resolves the effective list of allowed module IDs for an authenticated staff user.
 * - If `approvedModules` is `null` or `undefined`, returns all modules for that role
 *   (backward compatibility for legacy accounts).
 * - Otherwise, returns only the allowlisted intersection of `approvedModules` and the role catalog.
 */
export function resolveEffectiveApprovedModules(
  roleCode: string | null | undefined,
  approvedModules: string[] | null | undefined
): string[] {
  const catalog = getRoleModuleCatalog(roleCode);
  if (catalog.length === 0) return [];
  if (approvedModules === null || approvedModules === undefined) {
    return catalog.map((item) => item.id);
  }
  const allowedSet = new Set(approvedModules);
  return catalog.filter((item) => allowedSet.has(item.id)).map((item) => item.id);
}

export function isModuleAllowed(
  roleCode: string | null | undefined,
  approvedModules: string[] | null | undefined,
  moduleId: string
): boolean {
  const catalog = getRoleModuleCatalog(roleCode);
  if (catalog.length === 0) return true;
  if (approvedModules === null || approvedModules === undefined) {
    return catalog.some((item) => item.id === moduleId);
  }
  return approvedModules.includes(moduleId) && catalog.some((item) => item.id === moduleId);
}

export function hasRestrictedModuleAccess(
  roleCode: string | null | undefined,
  approvedModules: string[] | null | undefined
): boolean {
  if (!Array.isArray(approvedModules)) return false;
  const catalog = getRoleModuleCatalog(roleCode);
  if (catalog.length === 0) return false;
  const effective = resolveEffectiveApprovedModules(roleCode, approvedModules);
  return effective.length < catalog.length;
}

export function getModuleLabel(roleCode: string | null | undefined, moduleId: string): string {
  const match = getRoleModuleCatalog(roleCode).find((m) => m.id === moduleId);
  return match?.label ?? moduleId;
}

export function formatApprovedModulesSummary(
  roleCode: string | null | undefined,
  approvedModules: string[] | null | undefined
): string {
  const catalog = getRoleModuleCatalog(roleCode);
  if (catalog.length === 0) return 'Standard Role Access';
  if (!Array.isArray(approvedModules)) {
    return `All ${catalog.length} Role Options`;
  }
  const effective = resolveEffectiveApprovedModules(roleCode, approvedModules);
  if (effective.length === catalog.length) {
    return `All ${catalog.length} Role Options`;
  }
  return `${effective.length} of ${catalog.length} Options Approved`;
}
