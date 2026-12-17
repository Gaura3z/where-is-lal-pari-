export {
  supabase,
  isSupabaseConfigured,
  supabaseConfigStatus,
  SUPABASE_SETUP_STEPS,
  SupabaseServiceError,
  getSupabaseClient,
  getSupabaseProjectHost,
  getRememberStaffSession,
  setRememberStaffSession,
} from './supabaseClient';

export { verifySupabaseConnection } from './supabaseHealthService';

export { recordAuthAuditEvent } from './auditLogService';

export {
  completeInvitedStaffActivation,
  completeStaffPasswordReset,
  fetchStaffProfileAndRole,
  getCurrentStaffAuth,
  getStaffPortalRouteForRole,
  getStaffRouteForDatabaseRole,
  requestStaffPasswordReset,
  signInStaff,
  signOutStaff,
  subscribeToStaffAuthChanges,
  validateStaffProfile,
  verifyStaffActivationToken,
} from './staffAuthService';

export {
  fetchOnboardingWorkspaceSnapshot,
  fetchEligibleApprovers,
  submitEmployeeAccountRequest,
  approveAndProvisionEmployeeRequest,
  rejectEmployeeAccountRequest,
  executeEmployeeLifecycleAction,
  upsertRoleCreationPermission,
  upsertRoleApprovalPermission,
  rerouteUnassignedRegistrationRequest,
} from './staffOnboardingService';

export {
  REGISTRATION_STATUS_LABELS,
  getRegistrationStatusLabel,
  validateSelfRegistrationInput,
  fetchSelfRegistrationCatalog,
  previewRegistrationHierarchy,
  submitStaffSelfRegistration,
  checkStaffRegistrationStatus,
} from './staffSelfRegistrationService';

export {
  fetchCorporationSnapshot,
  getLocalTodayIsoDate,
  isSampleDevRecord,
  createDivision,
  updateDivision,
  setDivisionStatus,
  createDepot,
  updateDepot,
  setDepotStatus,
  createBus,
  updateBus,
  setBusOperationalStatus,
  createBusType,
  updateEmployeeAccountStatus,
  createBusStand,
  updateBusStand,
  setBusStandStatus,
  createRouteWithStops,
  updateRouteWithStops,
  createScheduledTrip,
  updateScheduledTrip,
  updateTripStatus,
} from './corporationService';

export {
  fetchDivisionSnapshot,
  createDivisionDepot,
  updateDivisionDepot,
  setDivisionDepotStatus,
  createDivisionBus,
  updateDivisionBus,
  setDivisionBusOperationalStatus,
  createDivisionTrip,
  updateDivisionTrip,
  updateDivisionTripStatus,
} from './divisionService';

export {
  checkTripAssignmentConflicts,
  fetchDepotOperationsSnapshot,
  createDepotBus,
  updateDepotBus,
  setDepotBusStatus,
  createDepotRouteWithStops,
  updateDepotRouteWithStops,
  createDepotTrip,
  updateDepotTripAssignment,
  updateDepotTripStatus,
} from './depotOperationsService';

export {
  fetchDepotManagerSnapshot,
  updateManagedDepotBusStatus,
  updateManagedDepotTripStatus,
} from './depotManagerService';

export {
  GPS_STALE_THRESHOLD_SECONDS,
  GPS_UNAVAILABLE_THRESHOLD_SECONDS,
  ROUTE_DEVIATION_THRESHOLD_KM,
  ON_TIME_LATE_TOLERANCE_MINUTES,
  LIVE_LOCATION_UNAVAILABLE_MESSAGE,
  haversineDistanceKm,
  distancePointToSegmentKm,
  isValidCoordinatePair,
  classifyDelayStatus,
  formatDelayStatusLabel,
  formatDelayMinutesSummary,
  validateGpsTelemetry,
  evaluateTripLiveEta,
  buildStaffLiveEtaSummary,
} from './liveEtaEngine';

export {
  fetchPublicBusStands,
  searchPassengerLiveTrips,
  fetchStaffLiveTelemetry,
  fetchDriverAssignedTrips,
  publishDriverGpsPing,
  recordTripStopEvent,
  subscribeToLiveTrackingUpdates,
} from './liveTrackingService';

export {
  CANONICAL_OPERATING_DAYS,
  normalizeTimeToSql,
  parseOperatingDays,
  parseCsvRecords,
  parseExcelOrCsvFile,
  validateOfficialDatasetRows,
  getOfficialCsvTemplate,
} from './officialDataValidator';

export {
  fetchOfficialApiServerStatus,
  triggerOfficialApiSync,
  fetchOfficialDataWorkspaceSnapshot,
  commitOfficialDatasetImport,
  createDailyTripFromTimetable,
} from './officialDataService';

export {
  DEFAULT_CONFIGURABLE_CANCELLATION_RULES,
  buildBusSeatConfiguration,
  validatePassengerBookingDetails,
  evaluateConfigurableCancellation,
  formatDurationMinutes,
} from './seatLayoutEngine';

export {
  getPassengerBookingSessionId,
  fetchBookingPaymentConfig,
  searchBookableBusServices,
  fetchTripSeatAvailability,
  acquireTripSeatLocks,
  releaseTripSeatLocks,
  createPendingBooking,
  verifyBookingPayment,
  lookupPassengerBookings,
  cancelPassengerBooking,
  fetchBookedTripLiveTracking,
  fetchStaffReservationsSnapshot,
  rememberSessionBooking,
  getSessionRememberedBookings,
} from './bookingService';
