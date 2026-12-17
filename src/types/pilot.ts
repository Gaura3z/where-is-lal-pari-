export type PilotEnvironmentMode = 'development' | 'testing' | 'pilot_production';

export type PilotOperationalMode = 'informational_pilot' | 'authorized_booking';

export type MsrtcAuthorizationStatus = 'pending' | 'in_review' | 'approved' | 'suspended';

export type PilotFeedbackCategory =
  | 'incorrect_timetable'
  | 'incorrect_bus_location'
  | 'incorrect_eta'
  | 'gps_problem'
  | 'booking_problem'
  | 'application_error'
  | 'general_suggestion';

export type PilotFeedbackTriageStatus =
  | 'new'
  | 'reviewing'
  | 'categorized'
  | 'converted_to_incident'
  | 'resolved'
  | 'dismissed';

export type PilotIncidentCategory =
  | 'incorrect_timetable'
  | 'incorrect_bus_location'
  | 'incorrect_eta'
  | 'gps_problem'
  | 'booking_problem'
  | 'application_error'
  | 'staff_onboarding'
  | 'data_sync'
  | 'security_or_access'
  | 'other';

export type PilotIncidentSeverity = 'low' | 'medium' | 'high' | 'critical';

export type PilotIncidentStatus = 'open' | 'investigating' | 'resolved' | 'closed';

export type PilotChecklistStatus = 'pending' | 'in_progress' | 'completed' | 'blocked';

export type PilotChecklistCategory =
  | 'authorization'
  | 'configuration'
  | 'operations'
  | 'testing'
  | 'governance';

export interface PilotEnvironmentInfo {
  environmentMode: PilotEnvironmentMode;
  isPilotProduction: boolean;
  allowSimulatedGps: boolean;
  simulatedGpsBlockReason: string | null;
  defaultPilotDepotCode: string;
  serverStartedAt: string;
  serverUptimeMinutes: number;
}

export interface PilotPublicStatus {
  environmentMode: PilotEnvironmentMode;
  allowSimulatedGps: boolean;
  pilotName: string;
  depotId: string | null;
  depotCode: string;
  depotName: string;
  depotLocation: string;
  operationalMode: PilotOperationalMode;
  msrtcAuthorizationStatus: MsrtcAuthorizationStatus;
  isOfficiallyAuthorizedByMsrtc: boolean;
  passengerNotice: string;
  supportContactName: string;
  supportContactPhone: string | null;
  supportContactEmail: string | null;
  safetyRules: string[];
}

export interface PilotConfigRecord {
  id: string | null;
  configKey: string;
  pilotName: string;
  depotId: string | null;
  depotCode: string;
  depotName: string;
  depotLocation: string;
  operationalMode: PilotOperationalMode;
  msrtcAuthorizationStatus: MsrtcAuthorizationStatus;
  msrtcAuthorizationReference: string | null;
  passengerNoticeOverride: string | null;
  supportContactName: string;
  supportContactPhone: string | null;
  supportContactEmail: string | null;
  backupScheduleDescription: string;
  recoveryRtoMinutes: number;
  recoveryRpoMinutes: number;
  retentionTripsDays: number;
  retentionBookingsDays: number;
  retentionLogsDays: number;
  neverPurgeHistoricalRecords: boolean;
  updatedAt: string | null;
}

export interface PilotDepotOption {
  id: string;
  code: string;
  name: string;
  city: string | null;
  divisionName: string | null;
  status: string;
}

export interface PilotOfficerOption {
  id: string;
  fullName: string;
  employeeCode: string;
  roleCode: string;
  roleName: string;
  status: string;
}

export interface PilotBusReadinessItem {
  busId: string;
  registrationNumber: string;
  busTypeName: string;
  capacity: number;
  operationalStatus: string;
  todayTripCode: string | null;
  todayRouteName: string | null;
  todayDriverName: string | null;
  todayConductorName: string | null;
  assignmentComplete: boolean;
  gpsTrackingState: string | null;
  lastGpsRecordedAt: string | null;
}

export interface PilotUpcomingDepartureItem {
  tripId: string;
  tripCode: string;
  routeCode: string | null;
  routeName: string;
  busRegistrationNumber: string | null;
  driverName: string | null;
  conductorName: string | null;
  scheduledDeparture: string;
  tripStatus: string;
  gpsAvailable: boolean;
  lastGpsRecordedAt: string | null;
}

export interface PilotMonitoringSnapshot {
  todayIsoDate: string;
  totalConfiguredBuses: number;
  activeBuses: number;
  maintenanceBuses: number;
  inactiveBuses: number;
  authorizedStaffCount: number;
  activeDriversCount: number;
  activeConductorsCount: number;
  pendingStaffApprovalsCount: number;
  suspendedOrInactiveStaffCount: number;
  verifiedRoutesCount: number;
  verifiedTimetableEntriesCount: number;
  todayScheduledTrips: number;
  activeTrips: number;
  completedTrips: number;
  delayedTrips: number;
  cancelledTrips: number;
  tripsMissingCrewOrBusCount: number;
  busesWithLiveGpsCount: number;
  busesWithUnavailableGpsCount: number;
  lastGpsUpdateAt: string | null;
  gpsStatusSummary: string;
  dataSyncStatus: {
    activeSourcesCount: number;
    lastSyncAt: string | null;
    lastSyncStatus: string;
    officialApiConfigured: boolean;
  };
  systemHealth: {
    databaseStatus: 'healthy' | 'degraded';
    apiStatus: 'healthy';
    recentAppErrors24h: number;
    lastBackupVerifiedAt: string | null;
  };
  upcomingDepartures: PilotUpcomingDepartureItem[];
  busReadiness: PilotBusReadinessItem[];
}

export interface PilotAnalyticsMetric {
  key: string;
  label: string;
  value: number | null;
  unit: 'count' | 'percent' | 'minutes';
  sampleSize: number;
  insufficientData: boolean;
  statusNote: string;
}

export interface PilotAnalyticsSummary {
  windowLabel: string;
  metrics: PilotAnalyticsMetric[];
  feedbackByCategory: Array<{ category: PilotFeedbackCategory; count: number }>;
  incidentsByStatus: Array<{ status: PilotIncidentStatus; count: number }>;
}

export interface PilotFeedbackRecord {
  id: string;
  feedbackCode: string;
  depotId: string | null;
  submittedByRole: 'passenger' | 'staff';
  category: PilotFeedbackCategory;
  description: string;
  relatedBusNumber: string | null;
  relatedTripId: string | null;
  routeLabel: string | null;
  reporterContact: string | null;
  languageCode: string;
  triageStatus: PilotFeedbackTriageStatus;
  adminNotes: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  environmentMode: PilotEnvironmentMode;
  createdAt: string;
}

export interface PilotIncidentRecord {
  id: string;
  incidentCode: string;
  depotId: string | null;
  category: PilotIncidentCategory;
  title: string;
  description: string;
  relatedBusId: string | null;
  relatedBusNumber: string | null;
  relatedTripId: string | null;
  severity: PilotIncidentSeverity;
  status: PilotIncidentStatus;
  reportedByLabel: string;
  assignedOfficerId: string | null;
  assignedOfficerName: string | null;
  resolutionNotes: string | null;
  sourceFeedbackId: string | null;
  environmentMode: PilotEnvironmentMode;
  reportedAt: string;
  resolvedAt: string | null;
  updatedAt: string;
}

export interface PilotChecklistItemRecord {
  itemKey: string;
  displayOrder: number;
  title: string;
  category: PilotChecklistCategory;
  description: string;
  requiresExternalApproval: boolean;
  status: PilotChecklistStatus;
  ownerRole: string;
  notes: string | null;
  updatedByName: string | null;
  updatedAt: string | null;
}

export interface PilotWorkspaceResponse {
  fetchedAt: string;
  schemaPending: boolean;
  warnings: string[];
  environment: PilotEnvironmentInfo;
  config: PilotConfigRecord;
  permissions: {
    canEditConfig: boolean;
    canManageChecklist: boolean;
    canManageIncidents: boolean;
    canVerifyBackup: boolean;
    viewerRoleCode: string;
  };
  availableDepots: PilotDepotOption[];
  assignableOfficers: PilotOfficerOption[];
  monitoring: PilotMonitoringSnapshot;
  analytics: PilotAnalyticsSummary;
  feedback: PilotFeedbackRecord[];
  incidents: PilotIncidentRecord[];
  checklist: PilotChecklistItemRecord[];
  recentBackupEvents: Array<{
    id: string;
    message: string;
    createdAt: string;
    environmentMode: PilotEnvironmentMode;
  }>;
  safetyRules: string[];
}
