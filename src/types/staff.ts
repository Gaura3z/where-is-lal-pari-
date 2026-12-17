/**
 * High-level staff portal route groups preserved for backward compatibility.
 */
export enum StaffRole {
  Admin = 'admin',
  Operations = 'operations',
  Crew = 'crew',
}

/**
 * Canonical 8 MSRTC staff roles defined in public.roles (Phase 2B / Phase 3).
 * Roles are always resolved from the user's authorized database profile.
 */
export enum DatabaseStaffRole {
  Corporation = 'corporation',
  Division = 'division',
  DepotOperations = 'depot_operations',
  DepotManager = 'depot_manager',
  TrafficOperations = 'traffic_operations',
  TrafficController = 'traffic_controller',
  Driver = 'driver',
  Conductor = 'conductor',
}

export function mapDatabaseRoleToPortal(role: DatabaseStaffRole): StaffRole {
  switch (role) {
    case DatabaseStaffRole.Corporation:
    case DatabaseStaffRole.Division:
    case DatabaseStaffRole.DepotManager:
      return StaffRole.Admin;
    case DatabaseStaffRole.DepotOperations:
    case DatabaseStaffRole.TrafficOperations:
    case DatabaseStaffRole.TrafficController:
      return StaffRole.Operations;
    case DatabaseStaffRole.Driver:
    case DatabaseStaffRole.Conductor:
      return StaffRole.Crew;
  }
}

/**
 * Returns the exact authorized dashboard route for each of the 8 MSRTC staff roles.
 */
export function getStaffRouteForDatabaseRole(role: DatabaseStaffRole): string {
  switch (role) {
    case DatabaseStaffRole.Corporation:
      return '/staff/corporation';
    case DatabaseStaffRole.Division:
      return '/staff/division';
    case DatabaseStaffRole.DepotOperations:
      return '/staff/depot-operations';
    case DatabaseStaffRole.DepotManager:
      return '/staff/depot-manager';
    case DatabaseStaffRole.TrafficOperations:
      return '/staff/traffic-operations';
    case DatabaseStaffRole.TrafficController:
      return '/staff/traffic-controller';
    case DatabaseStaffRole.Driver:
      return '/staff/driver';
    case DatabaseStaffRole.Conductor:
      return '/staff/conductor';
  }
}

export interface StaffSidebarItem {
  id: string;
  label: string;
  plannedPhase: string;
  description: string;
}

export interface StaffPortalDefinition {
  role: StaffRole;
  databaseRole?: DatabaseStaffRole;
  title: string;
  shortTitle: string;
  route: string;
  department: string;
  scopeSummary: string;
  summary: string;
  sidebarItems: StaffSidebarItem[];
  plannedModules: {
    id: string;
    title: string;
    summary: string;
    phaseLabel: string;
  }[];
}
