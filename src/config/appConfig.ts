import { LanguageOption, PassengerNavItem, SupportedLanguage } from '../types/navigation';
import {
  DatabaseStaffRole,
  StaffPortalDefinition,
  StaffRole,
} from '../types/staff';

export const APP_CONFIG = {
  appName: 'Where Is My Lal Pari',
  organization: 'Maharashtra State Road Transport Corporation (MSRTC)',
  pilotLocation: 'Vaijapur Depot, Maharashtra, India',
  pilotDivision: 'Chhatrapati Sambhajinagar Division',
  phaseLabel: 'Phase 3 · Staff Authentication & Authorization',
  depotHeroImage: '/src/assets/images/msrtc_lal_pari_depot_1796145349920.jpg',
} as const;

export const PASSENGER_NAV_ITEMS: PassengerNavItem[] = [
  { id: 'home', label: 'Home', to: '/' },
  { id: 'search', label: 'Search Bus', to: '/#journey-search' },
  { id: 'book', label: 'Book Ticket', to: '/book' },
  { id: 'ai-assistant', label: 'Smart Advisor', to: '/assistant' },
  { id: 'my-bookings', label: 'My Bookings', to: '/my-bookings' },
  { id: 'about', label: 'About', to: '/about' },
  { id: 'contact', label: 'Contact', to: '/contact' },
];

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    code: SupportedLanguage.English,
    label: 'English',
    nativeLabel: 'English',
    bcp47: 'en-IN',
    scriptFamily: 'latin',
    available: true,
  },
  {
    code: SupportedLanguage.Marathi,
    label: 'Marathi',
    nativeLabel: 'मराठी',
    bcp47: 'mr-IN',
    scriptFamily: 'indic',
    available: true,
  },
  {
    code: SupportedLanguage.Hindi,
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    bcp47: 'hi-IN',
    scriptFamily: 'indic',
    available: true,
  },
  {
    code: SupportedLanguage.Gujarati,
    label: 'Gujarati',
    nativeLabel: 'ગુજરાતી',
    bcp47: 'gu-IN',
    scriptFamily: 'indic',
    available: true,
  },
  {
    code: SupportedLanguage.Kannada,
    label: 'Kannada',
    nativeLabel: 'ಕನ್ನಡ',
    bcp47: 'kn-IN',
    scriptFamily: 'indic',
    available: true,
  },
  {
    code: SupportedLanguage.Telugu,
    label: 'Telugu',
    nativeLabel: 'తెలుగు',
    bcp47: 'te-IN',
    scriptFamily: 'indic',
    available: true,
  },
];

/**
 * Role-specific workspace definitions for all 8 canonical MSRTC staff roles.
 * Protected by both ProtectedStaffRoute and PostgreSQL Row Level Security.
 */
export const STAFF_ROLE_WORKSPACES: Record<DatabaseStaffRole, StaffPortalDefinition> = {
  [DatabaseStaffRole.Corporation]: {
    role: StaffRole.Admin,
    databaseRole: DatabaseStaffRole.Corporation,
    title: 'Corporation Administration',
    shortTitle: 'Corporation',
    route: '/staff/corporation',
    department: 'MSRTC Corporation Headquarters',
    scopeSummary: 'Authorized corporation-wide organizational visibility across divisions and depots.',
    summary:
      'Corporation-level governance workspace authorized for state-wide division configuration, bus type catalogs, and corporation audit oversight.',
    sidebarItems: [
      {
        id: 'overview',
        label: 'Overview',
        plannedPhase: 'Phase 3 Active Shell',
        description: 'Authenticated Corporation session, scope validation, and Supabase status.',
      },
      {
        id: 'divisions',
        label: 'Divisions',
        plannedPhase: 'Upcoming Phase',
        description: 'MSRTC division directory and operational status management.',
      },
      {
        id: 'depots',
        label: 'Depots',
        plannedPhase: 'Upcoming Phase',
        description: 'Corporation-wide depot oversight across divisions.',
      },
      {
        id: 'staff-directory',
        label: 'Staff Directory',
        plannedPhase: 'Upcoming Phase',
        description: 'Authorized staff registry and role governance.',
      },
      {
        id: 'audit-logs',
        label: 'Audit Logs',
        plannedPhase: 'Upcoming Phase',
        description: 'Immutable corporation-wide operational and authentication audit records.',
      },
    ],
    plannedModules: [
      {
        id: 'corp-divisions',
        title: 'Division & Depot Governance',
        summary: 'Corporation-scoped administration of divisions, depots, and configurable bus types.',
        phaseLabel: 'Scheduled for Later Phase',
      },
      {
        id: 'corp-staff',
        title: 'Employee Provisioning & Role Governance',
        summary: 'Server-verified staff account administration without exposing client credentials.',
        phaseLabel: 'Scheduled for Later Phase',
      },
      {
        id: 'corp-audit',
        title: 'Corporation Audit Oversight',
        summary: 'Review immutable audit trails across authentication, fleet, and trip records.',
        phaseLabel: 'Scheduled for Later Phase',
      },
    ],
  },
  [DatabaseStaffRole.Division]: {
    role: StaffRole.Admin,
    databaseRole: DatabaseStaffRole.Division,
    title: 'Division Office Portal',
    shortTitle: 'Division',
    route: '/staff/division',
    department: 'MSRTC Division Administration',
    scopeSummary: 'Strictly scoped by PostgreSQL RLS to your assigned division and its depots only.',
    summary:
      'Division-level administration workspace limited exclusively to your assigned division, its depots, fleet, routes, and audit records.',
    sidebarItems: [
      {
        id: 'overview',
        label: 'Overview',
        plannedPhase: 'Phase 3 Active Shell',
        description: 'Authenticated Division session, scope validation, and Supabase status.',
      },
      {
        id: 'employee-management',
        label: 'Employee Management',
        plannedPhase: 'Active Module',
        description: 'View division staff, reporting hierarchy, and submit authorized account requests.',
      },
      {
        id: 'account-approvals',
        label: 'Registration Requests',
        plannedPhase: 'Active Module',
        description: 'Review, approve, or reject pending employee registration and account requests assigned to you.',
      },
      {
        id: 'organization-management',
        label: 'Organization & Depots',
        plannedPhase: 'Active Module',
        description: 'Manage depots, depot positions, and verified officer assignments strictly within your division.',
      },
      {
        id: 'approval-hierarchy',
        label: 'Approval Rules',
        plannedPhase: 'Active Module',
        description: 'Configure depot-level approval routing rules within your assigned division.',
      },
      {
        id: 'data-import',
        label: 'Depot CSV Import',
        plannedPhase: 'Active Module',
        description: 'Bulk import depots and depot positions within your division via validated CSV.',
      },
      {
        id: 'division-audit',
        label: 'Division Audit Trail',
        plannedPhase: 'Upcoming Phase',
        description: 'Scoped audit activity within your assigned division.',
      },
    ],
    plannedModules: [
      {
        id: 'div-depots',
        title: 'Division Depot Oversight',
        summary: 'View and coordinate depots strictly within your assigned division boundary.',
        phaseLabel: 'Scheduled for Later Phase',
      },
      {
        id: 'div-routes',
        title: 'Inter-Depot Route Review',
        summary: 'Review routes and daily trips operated by depots in your assigned division.',
        phaseLabel: 'Scheduled for Later Phase',
      },
    ],
  },
  [DatabaseStaffRole.DepotManager]: {
    role: StaffRole.Admin,
    databaseRole: DatabaseStaffRole.DepotManager,
    title: 'Depot Manager Portal',
    shortTitle: 'Depot Manager',
    route: '/staff/depot-manager',
    department: 'MSRTC Depot Leadership',
    scopeSummary: 'Strictly scoped by PostgreSQL RLS to your assigned depot only.',
    summary:
      'Depot leadership workspace scoped exclusively to your assigned depot for staff supervision, fleet status, routes, trips, and depot audit logs.',
    sidebarItems: [
      {
        id: 'overview',
        label: 'Overview',
        plannedPhase: 'Phase 3 Active Shell',
        description: 'Authenticated Depot Manager session and verified depot scope.',
      },
      {
        id: 'employee-management',
        label: 'Employee Management',
        plannedPhase: 'Active Module',
        description: 'Manage depot staff directory and submit subordinate account requests.',
      },
      {
        id: 'account-approvals',
        label: 'Registration Requests',
        plannedPhase: 'Active Module',
        description: 'Approve or reject pending depot registration and account requests assigned to you.',
      },
      {
        id: 'organization-management',
        label: 'Depot Organization',
        plannedPhase: 'Active Module',
        description: 'Read-only view of your depot structure, positions, officers, and approval hierarchy.',
      },
      {
        id: 'depot-fleet',
        label: 'Depot Fleet',
        plannedPhase: 'Upcoming Phase',
        description: 'Fleet inventory and operational readiness for your assigned depot.',
      },
      {
        id: 'depot-audit',
        label: 'Depot Audit Logs',
        plannedPhase: 'Upcoming Phase',
        description: 'Immutable depot-level operational and access audit records.',
      },
    ],
    plannedModules: [
      {
        id: 'dm-staff',
        title: 'Depot Personnel Administration',
        summary: 'Oversee staff profiles and operational status within your assigned depot.',
        phaseLabel: 'Scheduled for Later Phase',
      },
      {
        id: 'dm-fleet',
        title: 'Fleet & Service Readiness',
        summary: 'Coordinate bus maintenance status, route coverage, and daily trip schedules.',
        phaseLabel: 'Scheduled for Later Phase',
      },
    ],
  },
  [DatabaseStaffRole.DepotOperations]: {
    role: StaffRole.Operations,
    databaseRole: DatabaseStaffRole.DepotOperations,
    title: 'Depot Operations Portal',
    shortTitle: 'Depot Operations',
    route: '/staff/depot-operations',
    department: 'MSRTC Depot Operations',
    scopeSummary: 'Strictly scoped by PostgreSQL RLS to authorized operations at your assigned depot.',
    summary:
      'Depot operations workspace restricted to your assigned depot for bus fleet records, route definitions, and daily scheduled trip preparation.',
    sidebarItems: [
      {
        id: 'overview',
        label: 'Overview',
        plannedPhase: 'Phase 3 Active Shell',
        description: 'Authenticated Depot Operations session and verified depot scope.',
      },
      {
        id: 'employee-management',
        label: 'Employee Management',
        plannedPhase: 'Active Module',
        description: 'View depot staff and submit authorized subordinate account requests.',
      },
      {
        id: 'account-approvals',
        label: 'Registration Requests',
        plannedPhase: 'Active Module',
        description: 'Review and process pending depot registration and account requests assigned to you.',
      },
      {
        id: 'fleet-allocation',
        label: 'Fleet Management',
        plannedPhase: 'Upcoming Phase',
        description: 'Depot bus registry and operational status tracking.',
      },
      {
        id: 'depot-routes',
        label: 'Routes & Stops',
        plannedPhase: 'Upcoming Phase',
        description: 'Source/destination stands and ordered intermediate route stops.',
      },
      {
        id: 'daily-trips',
        label: 'Scheduled Trips',
        plannedPhase: 'Upcoming Phase',
        description: 'Date-specific trip scheduling and bus assignment.',
      },
    ],
    plannedModules: [
      {
        id: 'do-fleet',
        title: 'Depot Bus Allocation',
        summary: 'Assign active depot buses to date-specific scheduled trips.',
        phaseLabel: 'Scheduled for Later Phase',
      },
      {
        id: 'do-schedules',
        title: 'Daily Schedule Preparation',
        summary: 'Maintain date-specific trips with scheduled departure and arrival windows.',
        phaseLabel: 'Scheduled for Later Phase',
      },
    ],
  },
  [DatabaseStaffRole.TrafficOperations]: {
    role: StaffRole.Operations,
    databaseRole: DatabaseStaffRole.TrafficOperations,
    title: 'Traffic Operations Portal',
    shortTitle: 'Traffic Operations',
    route: '/staff/traffic-operations',
    department: 'MSRTC Traffic Operations',
    scopeSummary: 'Strictly scoped by PostgreSQL RLS to authorized operational records at your depot.',
    summary:
      'Traffic operations workspace scoped to your assigned depot for route planning, stop timing sequences, and crew trip rosters.',
    sidebarItems: [
      {
        id: 'overview',
        label: 'Overview',
        plannedPhase: 'Phase 3 Active Shell',
        description: 'Authenticated Traffic Operations session and verified depot scope.',
      },
      {
        id: 'employee-management',
        label: 'Employee Management',
        plannedPhase: 'Active Module',
        description: 'View depot operational crew and submit permitted staff account requests.',
      },
      {
        id: 'account-approvals',
        label: 'Registration Requests',
        plannedPhase: 'Active Module',
        description: 'Review pending driver, conductor, or controller registration requests assigned to you.',
      },
      {
        id: 'route-planning',
        label: 'Route Master',
        plannedPhase: 'Upcoming Phase',
        description: 'Manage routes, intermediate stops, and travel duration estimates.',
      },
      {
        id: 'trip-rosters',
        label: 'Trip Rosters',
        plannedPhase: 'Upcoming Phase',
        description: 'Coordinate date-specific services and driver/conductor assignments.',
      },
    ],
    plannedModules: [
      {
        id: 'to-routes',
        title: 'Route & Stop Coordination',
        summary: 'Configure source stands, intermediate stops, and destination corridors for your depot.',
        phaseLabel: 'Scheduled for Later Phase',
      },
      {
        id: 'to-roster',
        title: 'Crew Duty Allocation',
        summary: 'Assign verified depot drivers and conductors to scheduled date-specific trips.',
        phaseLabel: 'Scheduled for Later Phase',
      },
    ],
  },
  [DatabaseStaffRole.TrafficController]: {
    role: StaffRole.Operations,
    databaseRole: DatabaseStaffRole.TrafficController,
    title: 'Traffic Controller Portal',
    shortTitle: 'Traffic Controller',
    route: '/staff/traffic-controller',
    department: 'MSRTC Bus Stand Dispatch Control',
    scopeSummary: 'Strictly scoped by PostgreSQL RLS to authorized bus stand and trip operations.',
    summary:
      'Bus stand dispatch workspace scoped to your assigned depot for monitoring scheduled departures, actual departure/arrival times, and trip status.',
    sidebarItems: [
      {
        id: 'overview',
        label: 'Overview',
        plannedPhase: 'Phase 3 Active Shell',
        description: 'Authenticated Traffic Controller session and verified depot scope.',
      },
      {
        id: 'employee-management',
        label: 'Employee Management',
        plannedPhase: 'Active Module',
        description: 'Submit permitted driver and conductor account requests for superior approval.',
      },
      {
        id: 'account-approvals',
        label: 'Registration Requests',
        plannedPhase: 'Active Module',
        description: 'Track approval status of employee registration and account requests in your scope.',
      },
      {
        id: 'stand-dispatch',
        label: 'Stand Dispatch',
        plannedPhase: 'Upcoming Phase',
        description: 'Monitor boarding, departure, delay, and arrival statuses at authorized stands.',
      },
      {
        id: 'active-trips',
        label: 'Daily Trips',
        plannedPhase: 'Upcoming Phase',
        description: 'Update operational trip statuses for date-specific depot trips.',
      },
    ],
    plannedModules: [
      {
        id: 'tc-dispatch',
        title: 'Stand Departure Control',
        summary: 'Record actual departure/arrival timestamps and manage bay dispatch.',
        phaseLabel: 'Scheduled for Later Phase',
      },
      {
        id: 'tc-status',
        title: 'Trip Status Exceptions',
        summary: 'Flag delayed or cancelled trips strictly within your assigned depot.',
        phaseLabel: 'Scheduled for Later Phase',
      },
    ],
  },
  [DatabaseStaffRole.Driver]: {
    role: StaffRole.Crew,
    databaseRole: DatabaseStaffRole.Driver,
    title: 'Driver Duty Portal',
    shortTitle: 'Driver',
    route: '/staff/driver',
    department: 'MSRTC Operating Crew · Driver',
    scopeSummary: 'Strictly scoped by PostgreSQL RLS to your own profile and assigned trips only.',
    summary:
      'Field-ready driver workspace restricted exclusively to your authorized employee profile and date-specific trips assigned to you.',
    sidebarItems: [
      {
        id: 'overview',
        label: 'Overview',
        plannedPhase: 'Phase 3 Active Shell',
        description: 'Authenticated Driver session and verified depot scope.',
      },
      {
        id: 'assigned-trips',
        label: 'My Assigned Trips',
        plannedPhase: 'Upcoming Phase',
        description: 'View only date-specific trips where you are assigned as driver.',
      },
    ],
    plannedModules: [
      {
        id: 'drv-trips',
        title: 'Assigned Trip Schedule',
        summary: 'View your assigned bus, route stops, and scheduled departure times.',
        phaseLabel: 'Scheduled for Later Phase',
      },
      {
        id: 'drv-status',
        title: 'Trip Timing Updates',
        summary: 'Update actual departure, arrival, and trip status on your assigned services.',
        phaseLabel: 'Scheduled for Later Phase',
      },
    ],
  },
  [DatabaseStaffRole.Conductor]: {
    role: StaffRole.Crew,
    databaseRole: DatabaseStaffRole.Conductor,
    title: 'Conductor Duty Portal',
    shortTitle: 'Conductor',
    route: '/staff/conductor',
    department: 'MSRTC Operating Crew · Conductor',
    scopeSummary: 'Strictly scoped by PostgreSQL RLS to your own profile and assigned trips only.',
    summary:
      'Field-ready conductor workspace restricted exclusively to your authorized employee profile and date-specific trips assigned to you.',
    sidebarItems: [
      {
        id: 'overview',
        label: 'Overview',
        plannedPhase: 'Phase 3 Active Shell',
        description: 'Authenticated Conductor session and verified depot scope.',
      },
      {
        id: 'assigned-trips',
        label: 'My Assigned Trips',
        plannedPhase: 'Upcoming Phase',
        description: 'View only date-specific trips where you are assigned as conductor.',
      },
    ],
    plannedModules: [
      {
        id: 'cnd-trips',
        title: 'Assigned Duty Sheet',
        summary: 'View your assigned trip schedule, bus registration, and route stop sequence.',
        phaseLabel: 'Scheduled for Later Phase',
      },
      {
        id: 'cnd-status',
        title: 'Service Progress Updates',
        summary: 'Record trip boarding, departure, and completion status on assigned trips.',
        phaseLabel: 'Scheduled for Later Phase',
      },
    ],
  },
};

export const STAFF_PORTALS: Record<StaffRole, StaffPortalDefinition> = {
  [StaffRole.Admin]: STAFF_ROLE_WORKSPACES[DatabaseStaffRole.Corporation],
  [StaffRole.Operations]: STAFF_ROLE_WORKSPACES[DatabaseStaffRole.DepotOperations],
  [StaffRole.Crew]: STAFF_ROLE_WORKSPACES[DatabaseStaffRole.Driver],
};

export const STAFF_PORTAL_LIST: StaffPortalDefinition[] = Object.values(STAFF_ROLE_WORKSPACES);
