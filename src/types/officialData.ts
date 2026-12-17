export type OfficialDataSourceType =
  | 'official_api'
  | 'verified_csv_excel'
  | 'open_dataset';

export type OfficialDataSourceStatus =
  | 'connected'
  | 'not_connected'
  | 'sync_failed'
  | 'manual_import_only';

export type OfficialDatasetKind =
  | 'depots'
  | 'bus_stands'
  | 'buses'
  | 'routes'
  | 'timetables'
  | 'daily_trips';

export type OfficialImportBatchType = 'csv_import' | 'excel_import' | 'api_sync';

export type OfficialImportBatchStatus =
  | 'validated'
  | 'completed'
  | 'completed_with_errors'
  | 'failed';

export type OperatingDayCode =
  | 'Mon'
  | 'Tue'
  | 'Wed'
  | 'Thu'
  | 'Fri'
  | 'Sat'
  | 'Sun';

export type ServiceTimetableStatus =
  | 'active'
  | 'suspended'
  | 'seasonal'
  | 'cancelled';

export interface OfficialDataSourceRecord {
  id: string;
  source_code: string;
  source_name: string;
  source_type: OfficialDataSourceType;
  provider_name: string;
  is_official_api_available: boolean;
  status: OfficialDataSourceStatus;
  sync_interval_minutes: number | null;
  last_sync_started_at: string | null;
  last_successful_sync_at: string | null;
  last_sync_error: string | null;
  records_synced_count: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface OfficialValidationIssue {
  rowNumber: number;
  field: string;
  code: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface OfficialImportBatchRecord {
  id: string;
  data_source_id: string | null;
  batch_type: OfficialImportBatchType;
  dataset_kind: OfficialDatasetKind | 'full_sync';
  file_name: string | null;
  depot_id: string | null;
  uploaded_by: string | null;
  overwrite_confirmed: boolean;
  status: OfficialImportBatchStatus;
  total_rows: number;
  inserted_count: number;
  updated_count: number;
  skipped_count: number;
  error_count: number;
  validation_errors: OfficialValidationIssue[];
  summary: string | null;
  started_at: string;
  completed_at: string | null;
  created_at: string;
}

export interface ServiceTimetableRecord {
  id: string;
  timetable_code: string;
  service_name: string;
  route_id: string;
  depot_id: string;
  bus_type_id: string | null;
  scheduled_departure_time: string;
  scheduled_arrival_time: string;
  arrival_day_offset: number;
  operating_days: OperatingDayCode[];
  service_status: ServiceTimetableStatus;
  effective_from: string | null;
  effective_to: string | null;
  data_source_id: string | null;
  import_batch_id: string | null;
  is_verified: boolean;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ServiceTimetableView extends ServiceTimetableRecord {
  routeCode: string;
  routeName: string;
  depotName: string;
  depotCode: string;
  busTypeName: string | null;
}

export interface OfficialApiServerStatus {
  officialApiConfigured: boolean;
  providerName: string | null;
  endpointHost: string | null;
  statusMessage: string;
  checkedAt: string;
}

export interface ParsedDepotImportRow {
  rowNumber: number;
  division_code: string;
  depot_code: string;
  depot_name: string;
  city: string;
  district: string | null;
  state: string;
  status: 'active' | 'inactive';
}

export interface ParsedBusStandImportRow {
  rowNumber: number;
  stand_code: string;
  stand_name: string;
  city: string;
  district: string | null;
  state: string;
  depot_code: string | null;
  latitude: number | null;
  longitude: number | null;
  status: 'active' | 'inactive';
}

export interface ParsedBusImportRow {
  rowNumber: number;
  registration_number: string;
  bus_type_code: string;
  capacity: number;
  depot_code: string;
  operational_status: 'active' | 'maintenance' | 'out_of_service' | 'retired';
}

export interface ParsedRouteStopInput {
  stand_code: string;
  stop_sequence: number;
  distance_from_origin_km: number | null;
  scheduled_offset_minutes: number | null;
}

export interface ParsedRouteImportRow {
  rowNumber: number;
  route_code: string;
  route_name: string;
  depot_code: string;
  source_stand_code: string;
  destination_stand_code: string;
  distance_km: number | null;
  estimated_duration_minutes: number | null;
  status: 'active' | 'inactive' | 'draft';
  stops: ParsedRouteStopInput[];
}

export interface ParsedTimetableImportRow {
  rowNumber: number;
  timetable_code: string;
  service_name: string;
  route_code: string;
  depot_code: string;
  bus_type_code: string | null;
  scheduled_departure_time: string;
  scheduled_arrival_time: string;
  arrival_day_offset: number;
  operating_days: OperatingDayCode[];
  service_status: ServiceTimetableStatus;
  effective_from: string | null;
  effective_to: string | null;
  notes: string | null;
}

export interface ParsedDailyTripImportRow {
  rowNumber: number;
  trip_code: string;
  timetable_code: string | null;
  route_code: string;
  depot_code: string;
  bus_registration_number: string | null;
  journey_date: string;
  scheduled_departure_time: string;
  scheduled_arrival_time: string;
  arrival_day_offset: number;
  trip_status: 'scheduled' | 'boarding' | 'departed' | 'in_transit' | 'delayed' | 'completed' | 'cancelled';
  notes: string | null;
}

export type ParsedOfficialImportRow =
  | ParsedDepotImportRow
  | ParsedBusStandImportRow
  | ParsedBusImportRow
  | ParsedRouteImportRow
  | ParsedTimetableImportRow
  | ParsedDailyTripImportRow;

export interface OfficialDatasetValidationResult<TRow = ParsedOfficialImportRow> {
  datasetKind: OfficialDatasetKind;
  totalRows: number;
  validRows: TRow[];
  errors: OfficialValidationIssue[];
  warnings: OfficialValidationIssue[];
  existingConflictCount: number;
  duplicateInFileCount: number;
}

export interface OfficialDataWorkspaceSnapshot {
  sources: OfficialDataSourceRecord[];
  importBatches: OfficialImportBatchRecord[];
  timetables: ServiceTimetableView[];
  apiServerStatus: OfficialApiServerStatus | null;
  totals: {
    totalBuses: number;
    totalRoutes: number;
    totalBusStands: number;
    totalTimetables: number;
    totalFailedBatches: number;
    lastSuccessfulSyncAt: string | null;
  };
  schemaPending: boolean;
}
