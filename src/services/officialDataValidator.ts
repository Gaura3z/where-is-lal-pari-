import { readSheet } from 'read-excel-file/browser';
import {
  OfficialDatasetKind,
  OfficialDatasetValidationResult,
  OfficialValidationIssue,
  OperatingDayCode,
  ParsedBusImportRow,
  ParsedBusStandImportRow,
  ParsedDailyTripImportRow,
  ParsedDepotImportRow,
  ParsedOfficialImportRow,
  ParsedRouteImportRow,
  ParsedRouteStopInput,
  ParsedTimetableImportRow,
  ServiceTimetableStatus,
} from '../types/officialData';

export const CANONICAL_OPERATING_DAYS: OperatingDayCode[] = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
];

const DAY_ALIASES: Record<string, OperatingDayCode> = {
  mon: 'Mon',
  monday: 'Mon',
  tue: 'Tue',
  tues: 'Tue',
  tuesday: 'Tue',
  wed: 'Wed',
  wednesday: 'Wed',
  thu: 'Thu',
  thur: 'Thu',
  thurs: 'Thu',
  thursday: 'Thu',
  fri: 'Fri',
  friday: 'Fri',
  sat: 'Sat',
  saturday: 'Sat',
  sun: 'Sun',
  sunday: 'Sun',
};

const TIME_24H_REGEX = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const BUS_REG_REGEX = /^[A-Z]{2}[-\s]?\d{2}[-\s]?[A-Z]{1,3}[-\s]?\d{1,4}$/i;

export interface OfficialValidationContext {
  allowedDepotCode?: string | null; // Non-null for depot-scoped officers (e.g. Vaijapur Depot)
  existingDivisionCodes: Set<string>;
  existingDepotCodes: Set<string>;
  existingBusTypeCodes: Set<string>;
  existingBusRegistrations: Set<string>;
  existingBusStandCodes: Set<string>;
  existingRouteCodes: Set<string>;
  existingTimetableCodes: Set<string>;
  existingTripCodes: Set<string>;
}

function normalizeHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-/]+/g, '_');
}

function normalizeRegistration(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '-');
}

function normalizeCode(value: string): string {
  return value.trim().toUpperCase();
}

export function normalizeTimeToSql(raw: string): string | null {
  const cleaned = raw.trim();
  const match = TIME_24H_REGEX.exec(cleaned);
  if (!match) {
    return null;
  }
  const hh = match[1];
  const mm = match[2];
  const ss = match[3] ?? '00';
  return `${hh}:${mm}:${ss}`;
}

export function timeToMinutes(sqlTime: string): number {
  const [h, m] = sqlTime.split(':').map(Number);
  return h * 60 + m;
}

export function parseOperatingDays(raw: string): OperatingDayCode[] | null {
  const cleaned = raw.trim();
  if (!cleaned) {
    return null;
  }
  const lower = cleaned.toLowerCase();
  if (lower === 'daily' || lower === 'all' || lower === 'all days' || lower === 'mon-sun') {
    return [...CANONICAL_OPERATING_DAYS];
  }
  if (lower === 'weekdays' || lower === 'mon-fri') {
    return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  }
  if (lower === 'weekends' || lower === 'sat-sun') {
    return ['Sat', 'Sun'];
  }

  const tokens = cleaned
    .split(/[,;|/\s]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  if (tokens.length === 0) {
    return null;
  }

  const resultSet = new Set<OperatingDayCode>();
  for (const token of tokens) {
    const mapped = DAY_ALIASES[token];
    if (!mapped) {
      return null;
    }
    resultSet.add(mapped);
  }

  return CANONICAL_OPERATING_DAYS.filter((day) => resultSet.has(day));
}

export function parseCsvRecords(csvText: string): Array<Record<string, string>> {
  const text = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length < 2) {
    return [];
  }

  const headers = rows[0].map(normalizeHeader);
  const records: Array<Record<string, string>> = [];

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (row.every((c) => c.trim() === '')) {
      continue;
    }
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (!key) continue;
      record[key] = (row[c] ?? '').trim();
    }
    records.push(record);
  }

  return records;
}

function cellValueToString(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (value instanceof Date) {
    // Handle Excel Date objects cleanly as YYYY-MM-DD or HH:MM
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, '0');
    const day = String(value.getUTCDate()).padStart(2, '0');
    const hh = String(value.getUTCHours()).padStart(2, '0');
    const mm = String(value.getUTCMinutes()).padStart(2, '0');
    if (year <= 1900) {
      return `${hh}:${mm}`;
    }
    return `${year}-${month}-${day}`;
  }
  return String(value).trim();
}

export async function parseExcelOrCsvFile(file: File): Promise<{
  batchType: 'csv_import' | 'excel_import';
  rows: Array<Record<string, string>>;
}> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.xlsx')) {
    const sheetRows = await readSheet(file);
    if (sheetRows.length < 2) {
      return { batchType: 'excel_import', rows: [] };
    }
    const headers = sheetRows[0].map((cell: unknown) =>
      normalizeHeader(cellValueToString(cell))
    );
    const records: Array<Record<string, string>> = [];
    for (let r = 1; r < sheetRows.length; r += 1) {
      const row = sheetRows[r];
      const strCells = row.map((cell: unknown) => cellValueToString(cell));
      if (strCells.every((c: string) => c === '')) {
        continue;
      }
      const record: Record<string, string> = {};
      for (let c = 0; c < headers.length; c += 1) {
        const key = headers[c];
        if (!key) continue;
        record[key] = strCells[c] ?? '';
      }
      records.push(record);
    }
    return { batchType: 'excel_import', rows: records };
  }

  if (lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
    const content = await file.text();
    return { batchType: 'csv_import', rows: parseCsvRecords(content) };
  }

  throw new Error(
    'Unsupported file format. Upload an official CSV (.csv) or Excel (.xlsx) workbook.'
  );
}

function parseOptionalNumber(raw: string | undefined): number | null {
  if (!raw || raw.trim() === '') {
    return null;
  }
  const num = Number(raw.trim());
  return Number.isFinite(num) ? num : Number.NaN;
}

function checkDepotScope(
  depotCode: string,
  rowNumber: number,
  ctx: OfficialValidationContext,
  errors: OfficialValidationIssue[]
): boolean {
  if (!depotCode) {
    errors.push({
      rowNumber,
      field: 'depot_code',
      code: 'MISSING_DEPOT_ASSIGNMENT',
      message: 'Depot assignment (depot_code) is required.',
      severity: 'error',
    });
    return false;
  }

  if (
    ctx.allowedDepotCode &&
    depotCode.toUpperCase() !== ctx.allowedDepotCode.toUpperCase()
  ) {
    errors.push({
      rowNumber,
      field: 'depot_code',
      code: 'DEPOT_SCOPE_VIOLATION',
      message: `Depot permission violation: your account is restricted to ${ctx.allowedDepotCode} and cannot modify ${depotCode}.`,
      severity: 'error',
    });
    return false;
  }

  if (
    ctx.existingDepotCodes.size > 0 &&
    !ctx.existingDepotCodes.has(depotCode.toUpperCase())
  ) {
    errors.push({
      rowNumber,
      field: 'depot_code',
      code: 'UNKNOWN_DEPOT',
      message: `Depot code "${depotCode}" does not exist in MSRTC depots.`,
      severity: 'error',
    });
    return false;
  }

  return true;
}

/**
 * Parses compact stop sequence notation:
 *   STAND_CODE:DISTANCE_KM:OFFSET_MIN | STAND_CODE:DISTANCE_KM:OFFSET_MIN | ...
 * Example:
 *   VJP:0:0|LSR:30:40|GNP:48:65|CSN:88:120|ANG:200:270|PNE:320:420
 */
function parseRouteStopsSequence(
  rawSequence: string,
  rowNumber: number,
  ctx: OfficialValidationContext,
  errors: OfficialValidationIssue[]
): ParsedRouteStopInput[] | null {
  const segments = rawSequence
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length < 2) {
    errors.push({
      rowNumber,
      field: 'stop_sequence',
      code: 'INVALID_ROUTE_SEQUENCE',
      message:
        'Route stop_sequence must contain at least 2 ordered bus stands separated by "|" (e.g. VJP:0:0|LSR:30:40|PNE:320:420).',
      severity: 'error',
    });
    return null;
  }

  const parsed: ParsedRouteStopInput[] = [];
  const seenStands = new Set<string>();
  let prevDist = -1;
  let prevOffset = -1;

  for (let i = 0; i < segments.length; i += 1) {
    const parts = segments[i].split(':').map((p) => p.trim());
    const standCode = normalizeCode(parts[0] ?? '');
    if (!standCode) {
      errors.push({
        rowNumber,
        field: 'stop_sequence',
        code: 'MISSING_STAND_IN_SEQUENCE',
        message: `Stop #${i + 1} is missing a bus stand code.`,
        severity: 'error',
      });
      return null;
    }

    if (seenStands.has(standCode)) {
      errors.push({
        rowNumber,
        field: 'stop_sequence',
        code: 'DUPLICATE_STOP_IN_SEQUENCE',
        message: `Bus stand "${standCode}" appears more than once in the route sequence.`,
        severity: 'error',
      });
      return null;
    }
    seenStands.add(standCode);

    if (
      ctx.existingBusStandCodes.size > 0 &&
      !ctx.existingBusStandCodes.has(standCode)
    ) {
      errors.push({
        rowNumber,
        field: 'stop_sequence',
        code: 'UNKNOWN_BUS_STAND',
        message: `Bus stand code "${standCode}" at stop #${i + 1} is not registered in bus_stands.`,
        severity: 'error',
      });
      return null;
    }

    const dist = parts[1] !== undefined && parts[1] !== '' ? Number(parts[1]) : null;
    const offset = parts[2] !== undefined && parts[2] !== '' ? Number(parts[2]) : null;

    if (dist !== null && (!Number.isFinite(dist) || dist < 0)) {
      errors.push({
        rowNumber,
        field: 'stop_sequence',
        code: 'INVALID_STOP_DISTANCE',
        message: `Invalid distance value for stop "${standCode}".`,
        severity: 'error',
      });
      return null;
    }
    if (offset !== null && (!Number.isFinite(offset) || offset < 0)) {
      errors.push({
        rowNumber,
        field: 'stop_sequence',
        code: 'INVALID_STOP_OFFSET',
        message: `Invalid scheduled offset minutes for stop "${standCode}".`,
        severity: 'error',
      });
      return null;
    }

    if (dist !== null && prevDist >= 0 && dist < prevDist) {
      errors.push({
        rowNumber,
        field: 'stop_sequence',
        code: 'NON_MONOTONIC_DISTANCE',
        message: `Stop "${standCode}" distance (${dist} km) cannot be less than previous stop (${prevDist} km).`,
        severity: 'error',
      });
      return null;
    }
    if (offset !== null && prevOffset >= 0 && offset < prevOffset) {
      errors.push({
        rowNumber,
        field: 'stop_sequence',
        code: 'NON_MONOTONIC_OFFSET',
        message: `Stop "${standCode}" offset (${offset} min) cannot be earlier than previous stop (${prevOffset} min).`,
        severity: 'error',
      });
      return null;
    }

    if (dist !== null) prevDist = dist;
    if (offset !== null) prevOffset = offset;

    parsed.push({
      stand_code: standCode,
      stop_sequence: i + 1,
      distance_from_origin_km: dist,
      scheduled_offset_minutes: offset,
    });
  }

  return parsed;
}

export function validateOfficialDatasetRows(
  datasetKind: OfficialDatasetKind,
  rawRows: Array<Record<string, string>>,
  ctx: OfficialValidationContext
): OfficialDatasetValidationResult<ParsedOfficialImportRow> {
  const errors: OfficialValidationIssue[] = [];
  const warnings: OfficialValidationIssue[] = [];
  const validRows: ParsedOfficialImportRow[] = [];
  let existingConflictCount = 0;
  let duplicateInFileCount = 0;

  if (rawRows.length === 0) {
    errors.push({
      rowNumber: 1,
      field: 'file',
      code: 'EMPTY_FILE',
      message: 'The uploaded file contains no data rows.',
      severity: 'error',
    });
    return {
      datasetKind,
      totalRows: 0,
      validRows: [],
      errors,
      warnings,
      existingConflictCount: 0,
      duplicateInFileCount: 0,
    };
  }

  if (datasetKind === 'depots') {
    const seenCodes = new Set<string>();
    if (ctx.allowedDepotCode) {
      errors.push({
        rowNumber: 1,
        field: 'depot_code',
        code: 'CORPORATION_ONLY_DATASET',
        message:
          'Only Corporation administrators may bulk-import or create MSRTC depots.',
        severity: 'error',
      });
      return {
        datasetKind,
        totalRows: rawRows.length,
        validRows: [],
        errors,
        warnings,
        existingConflictCount: 0,
        duplicateInFileCount: 0,
      };
    }

    rawRows.forEach((row, idx) => {
      const rowNumber = idx + 2;
      const divisionCode = normalizeCode(row.division_code ?? '');
      const depotCode = normalizeCode(row.depot_code ?? row.code ?? '');
      const depotName = (row.depot_name ?? row.name ?? '').trim();
      const city = (row.city ?? '').trim();
      const district = (row.district ?? '').trim() || null;
      const state = (row.state ?? 'Maharashtra').trim() || 'Maharashtra';
      const statusRaw = (row.status ?? 'active').trim().toLowerCase();

      let rowHasError = false;
      if (!divisionCode || (ctx.existingDivisionCodes.size > 0 && !ctx.existingDivisionCodes.has(divisionCode))) {
        errors.push({
          rowNumber,
          field: 'division_code',
          code: 'INVALID_DIVISION',
          message: `Division code "${divisionCode || '(blank)'}" is missing or does not exist.`,
          severity: 'error',
        });
        rowHasError = true;
      }
      if (!depotCode) {
        errors.push({
          rowNumber,
          field: 'depot_code',
          code: 'MISSING_DEPOT_CODE',
          message: 'Depot code is required.',
          severity: 'error',
        });
        rowHasError = true;
      } else if (seenCodes.has(depotCode)) {
        duplicateInFileCount += 1;
        errors.push({
          rowNumber,
          field: 'depot_code',
          code: 'DUPLICATE_DEPOT_IN_FILE',
          message: `Duplicate depot_code "${depotCode}" found in upload file.`,
          severity: 'error',
        });
        rowHasError = true;
      } else {
        seenCodes.add(depotCode);
        if (ctx.existingDepotCodes.has(depotCode)) {
          existingConflictCount += 1;
          warnings.push({
            rowNumber,
            field: 'depot_code',
            code: 'EXISTING_RECORD_CONFLICT',
            message: `Depot "${depotCode}" already exists and will be skipped unless overwrite is confirmed.`,
            severity: 'warning',
          });
        }
      }
      if (!depotName) {
        errors.push({
          rowNumber,
          field: 'depot_name',
          code: 'MISSING_DEPOT_NAME',
          message: 'Depot name is required.',
          severity: 'error',
        });
        rowHasError = true;
      }
      if (!city) {
        errors.push({
          rowNumber,
          field: 'city',
          code: 'MISSING_CITY',
          message: 'City is required for every depot.',
          severity: 'error',
        });
        rowHasError = true;
      }
      if (statusRaw !== 'active' && statusRaw !== 'inactive') {
        errors.push({
          rowNumber,
          field: 'status',
          code: 'INVALID_STATUS',
          message: `Status "${statusRaw}" must be "active" or "inactive".`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!rowHasError) {
        const parsed: ParsedDepotImportRow = {
          rowNumber,
          division_code: divisionCode,
          depot_code: depotCode,
          depot_name: depotName,
          city,
          district,
          state,
          status: statusRaw as 'active' | 'inactive',
        };
        validRows.push(parsed);
      }
    });
  } else if (datasetKind === 'bus_stands') {
    const seenStandCodes = new Set<string>();
    rawRows.forEach((row, idx) => {
      const rowNumber = idx + 2;
      const standCode = normalizeCode(row.stand_code ?? row.code ?? '');
      const standName = (row.stand_name ?? row.name ?? '').trim();
      const city = (row.city ?? '').trim();
      const district = (row.district ?? '').trim() || null;
      const state = (row.state ?? 'Maharashtra').trim() || 'Maharashtra';
      const depotCodeRaw = normalizeCode(row.depot_code ?? '');
      const lat = parseOptionalNumber(row.latitude);
      const lng = parseOptionalNumber(row.longitude);
      const statusRaw = (row.status ?? 'active').trim().toLowerCase();

      let rowHasError = false;
      if (!standCode) {
        errors.push({
          rowNumber,
          field: 'stand_code',
          code: 'MISSING_STAND_CODE',
          message: 'Bus stand code is required.',
          severity: 'error',
        });
        rowHasError = true;
      } else if (seenStandCodes.has(standCode)) {
        duplicateInFileCount += 1;
        errors.push({
          rowNumber,
          field: 'stand_code',
          code: 'DUPLICATE_STAND_IN_FILE',
          message: `Duplicate bus stand code "${standCode}" in file.`,
          severity: 'error',
        });
        rowHasError = true;
      } else {
        seenStandCodes.add(standCode);
        if (ctx.existingBusStandCodes.has(standCode)) {
          existingConflictCount += 1;
          warnings.push({
            rowNumber,
            field: 'stand_code',
            code: 'EXISTING_RECORD_CONFLICT',
            message: `Bus stand "${standCode}" already exists and will not be overwritten without confirmation.`,
            severity: 'warning',
          });
        }
      }

      if (!standName) {
        errors.push({
          rowNumber,
          field: 'stand_name',
          code: 'MISSING_BUS_STAND_NAME',
          message: 'Bus stand name is required.',
          severity: 'error',
        });
        rowHasError = true;
      }
      if (!city) {
        errors.push({
          rowNumber,
          field: 'city',
          code: 'MISSING_CITY',
          message: 'City is required for bus stand.',
          severity: 'error',
        });
        rowHasError = true;
      }

      if (ctx.allowedDepotCode) {
        if (!checkDepotScope(depotCodeRaw || ctx.allowedDepotCode, rowNumber, ctx, errors)) {
          rowHasError = true;
        }
      } else if (depotCodeRaw && ctx.existingDepotCodes.size > 0 && !ctx.existingDepotCodes.has(depotCodeRaw)) {
        errors.push({
          rowNumber,
          field: 'depot_code',
          code: 'UNKNOWN_DEPOT',
          message: `Depot code "${depotCodeRaw}" does not exist.`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
        errors.push({
          rowNumber,
          field: 'latitude',
          code: 'INVALID_LATITUDE',
          message: 'Latitude must be between -90 and 90.',
          severity: 'error',
        });
        rowHasError = true;
      }
      if (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
        errors.push({
          rowNumber,
          field: 'longitude',
          code: 'INVALID_LONGITUDE',
          message: 'Longitude must be between -180 and 180.',
          severity: 'error',
        });
        rowHasError = true;
      }
      if (statusRaw !== 'active' && statusRaw !== 'inactive') {
        errors.push({
          rowNumber,
          field: 'status',
          code: 'INVALID_STATUS',
          message: `Status "${statusRaw}" must be "active" or "inactive".`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!rowHasError) {
        const parsed: ParsedBusStandImportRow = {
          rowNumber,
          stand_code: standCode,
          stand_name: standName,
          city,
          district,
          state,
          depot_code: depotCodeRaw || ctx.allowedDepotCode || null,
          latitude: lat,
          longitude: lng,
          status: statusRaw as 'active' | 'inactive',
        };
        validRows.push(parsed);
      }
    });
  } else if (datasetKind === 'buses') {
    const seenReg = new Set<string>();
    rawRows.forEach((row, idx) => {
      const rowNumber = idx + 2;
      const regRaw = row.registration_number ?? row.bus_number ?? '';
      const reg = normalizeRegistration(regRaw);
      const busTypeCode = normalizeCode(row.bus_type_code ?? row.bus_type ?? '');
      const capacityNum = parseOptionalNumber(row.capacity ?? '45');
      const depotCode = normalizeCode(row.depot_code ?? '');
      const statusRaw = (row.operational_status ?? row.status ?? 'active')
        .trim()
        .toLowerCase();

      let rowHasError = false;
      if (!reg || !BUS_REG_REGEX.test(reg)) {
        errors.push({
          rowNumber,
          field: 'registration_number',
          code: 'INVALID_BUS_REGISTRATION',
          message: `Bus registration "${regRaw || '(blank)'}" is missing or invalid (expected format e.g. MH-20-EX-1644).`,
          severity: 'error',
        });
        rowHasError = true;
      } else if (seenReg.has(reg)) {
        duplicateInFileCount += 1;
        errors.push({
          rowNumber,
          field: 'registration_number',
          code: 'DUPLICATE_BUS_REGISTRATION',
          message: `Duplicate bus registration number "${reg}" in upload file.`,
          severity: 'error',
        });
        rowHasError = true;
      } else {
        seenReg.add(reg);
        if (ctx.existingBusRegistrations.has(reg)) {
          existingConflictCount += 1;
          warnings.push({
            rowNumber,
            field: 'registration_number',
            code: 'EXISTING_RECORD_CONFLICT',
            message: `Bus "${reg}" already exists in the fleet and will be skipped unless overwrite is confirmed.`,
            severity: 'warning',
          });
        }
      }

      if (!busTypeCode || (ctx.existingBusTypeCodes.size > 0 && !ctx.existingBusTypeCodes.has(busTypeCode))) {
        errors.push({
          rowNumber,
          field: 'bus_type_code',
          code: 'INVALID_BUS_TYPE',
          message: `Bus type code "${busTypeCode || '(blank)'}" is missing or not found in MSRTC bus types.`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (capacityNum === null || !Number.isInteger(capacityNum) || capacityNum < 10 || capacityNum > 100) {
        errors.push({
          rowNumber,
          field: 'capacity',
          code: 'INVALID_CAPACITY',
          message: 'Bus seating capacity must be an integer between 10 and 100.',
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!checkDepotScope(depotCode, rowNumber, ctx, errors)) {
        rowHasError = true;
      }

      if (!['active', 'maintenance', 'out_of_service', 'retired'].includes(statusRaw)) {
        errors.push({
          rowNumber,
          field: 'operational_status',
          code: 'INVALID_BUS_STATUS',
          message: `Invalid operational_status "${statusRaw}". Allowed: active, maintenance, out_of_service, retired.`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!rowHasError) {
        const parsed: ParsedBusImportRow = {
          rowNumber,
          registration_number: reg,
          bus_type_code: busTypeCode,
          capacity: capacityNum as number,
          depot_code: depotCode,
          operational_status: statusRaw as ParsedBusImportRow['operational_status'],
        };
        validRows.push(parsed);
      }
    });
  } else if (datasetKind === 'routes') {
    const seenRouteCodes = new Set<string>();
    rawRows.forEach((row, idx) => {
      const rowNumber = idx + 2;
      const routeCode = normalizeCode(row.route_code ?? '');
      const routeName = (row.route_name ?? '').trim();
      const depotCode = normalizeCode(row.depot_code ?? '');
      const sourceCode = normalizeCode(row.source_stand_code ?? '');
      const destCode = normalizeCode(row.destination_stand_code ?? '');
      const distanceKm = parseOptionalNumber(row.distance_km);
      const durationMin = parseOptionalNumber(row.estimated_duration_minutes);
      const statusRaw = (row.status ?? 'active').trim().toLowerCase();
      const stopSeqRaw = (row.stop_sequence ?? '').trim();

      let rowHasError = false;
      if (!routeCode) {
        errors.push({
          rowNumber,
          field: 'route_code',
          code: 'MISSING_ROUTE_CODE',
          message: 'Route code is required.',
          severity: 'error',
        });
        rowHasError = true;
      } else if (seenRouteCodes.has(routeCode)) {
        duplicateInFileCount += 1;
        errors.push({
          rowNumber,
          field: 'route_code',
          code: 'DUPLICATE_ROUTE',
          message: `Duplicate route_code "${routeCode}" in upload file.`,
          severity: 'error',
        });
        rowHasError = true;
      } else {
        seenRouteCodes.add(routeCode);
        if (ctx.existingRouteCodes.has(routeCode)) {
          existingConflictCount += 1;
          warnings.push({
            rowNumber,
            field: 'route_code',
            code: 'EXISTING_RECORD_CONFLICT',
            message: `Route "${routeCode}" already exists and will be skipped unless overwrite is confirmed.`,
            severity: 'warning',
          });
        }
      }

      if (!routeName) {
        errors.push({
          rowNumber,
          field: 'route_name',
          code: 'MISSING_ROUTE_NAME',
          message: 'Route name is required.',
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!checkDepotScope(depotCode, rowNumber, ctx, errors)) {
        rowHasError = true;
      }

      const stops = parseRouteStopsSequence(stopSeqRaw, rowNumber, ctx, errors);
      if (!stops) {
        rowHasError = true;
      } else {
        const effectiveSource = sourceCode || stops[0].stand_code;
        const effectiveDest = destCode || stops[stops.length - 1].stand_code;
        if (effectiveSource === effectiveDest) {
          errors.push({
            rowNumber,
            field: 'destination_stand_code',
            code: 'SAME_SOURCE_DESTINATION',
            message: 'Source and destination bus stands must be different.',
            severity: 'error',
          });
          rowHasError = true;
        }
        if (sourceCode && stops[0].stand_code !== sourceCode) {
          errors.push({
            rowNumber,
            field: 'stop_sequence',
            code: 'SEQUENCE_SOURCE_MISMATCH',
            message: `First stop in stop_sequence ("${stops[0].stand_code}") must match source_stand_code ("${sourceCode}").`,
            severity: 'error',
          });
          rowHasError = true;
        }
        if (destCode && stops[stops.length - 1].stand_code !== destCode) {
          errors.push({
            rowNumber,
            field: 'stop_sequence',
            code: 'SEQUENCE_DESTINATION_MISMATCH',
            message: `Last stop in stop_sequence ("${stops[stops.length - 1].stand_code}") must match destination_stand_code ("${destCode}").`,
            severity: 'error',
          });
          rowHasError = true;
        }

        if (distanceKm !== null && (!Number.isFinite(distanceKm) || distanceKm <= 0)) {
          errors.push({
            rowNumber,
            field: 'distance_km',
            code: 'INVALID_DISTANCE',
            message: 'distance_km must be a positive number.',
            severity: 'error',
          });
          rowHasError = true;
        }
        if (durationMin !== null && (!Number.isFinite(durationMin) || durationMin <= 0)) {
          errors.push({
            rowNumber,
            field: 'estimated_duration_minutes',
            code: 'INVALID_DURATION',
            message: 'estimated_duration_minutes must be a positive number.',
            severity: 'error',
          });
          rowHasError = true;
        }
        if (!['active', 'inactive', 'draft'].includes(statusRaw)) {
          errors.push({
            rowNumber,
            field: 'status',
            code: 'INVALID_ROUTE_STATUS',
            message: `Invalid route status "${statusRaw}". Allowed: active, inactive, draft.`,
            severity: 'error',
          });
          rowHasError = true;
        }

        if (!rowHasError) {
          const parsed: ParsedRouteImportRow = {
            rowNumber,
            route_code: routeCode,
            route_name: routeName,
            depot_code: depotCode,
            source_stand_code: effectiveSource,
            destination_stand_code: effectiveDest,
            distance_km: distanceKm,
            estimated_duration_minutes: durationMin,
            status: statusRaw as ParsedRouteImportRow['status'],
            stops,
          };
          validRows.push(parsed);
        }
      }
    });
  } else if (datasetKind === 'timetables') {
    const seenTimetables = new Set<string>();
    rawRows.forEach((row, idx) => {
      const rowNumber = idx + 2;
      const ttCode = normalizeCode(row.timetable_code ?? '');
      const serviceName = (row.service_name ?? '').trim();
      const routeCode = normalizeCode(row.route_code ?? '');
      const depotCode = normalizeCode(row.depot_code ?? '');
      const busTypeCode = normalizeCode(row.bus_type_code ?? '') || null;
      const depSql = normalizeTimeToSql(row.scheduled_departure_time ?? row.departure_time ?? '');
      const arrSql = normalizeTimeToSql(row.scheduled_arrival_time ?? row.arrival_time ?? '');
      const dayOffsetNum = parseOptionalNumber(row.arrival_day_offset ?? '0');
      const operatingDays = parseOperatingDays(row.operating_days ?? '');
      const statusRaw = (row.service_status ?? row.status ?? 'active')
        .trim()
        .toLowerCase();
      const effectiveFrom = (row.effective_from ?? '').trim() || null;
      const effectiveTo = (row.effective_to ?? '').trim() || null;
      const notes = (row.notes ?? '').trim() || null;

      let rowHasError = false;
      if (!ttCode) {
        errors.push({
          rowNumber,
          field: 'timetable_code',
          code: 'MISSING_TIMETABLE_CODE',
          message: 'Timetable code is required.',
          severity: 'error',
        });
        rowHasError = true;
      } else if (seenTimetables.has(ttCode)) {
        duplicateInFileCount += 1;
        errors.push({
          rowNumber,
          field: 'timetable_code',
          code: 'DUPLICATE_TIMETABLE',
          message: `Duplicate timetable_code "${ttCode}" in upload file.`,
          severity: 'error',
        });
        rowHasError = true;
      } else {
        seenTimetables.add(ttCode);
        if (ctx.existingTimetableCodes.has(ttCode)) {
          existingConflictCount += 1;
          warnings.push({
            rowNumber,
            field: 'timetable_code',
            code: 'EXISTING_RECORD_CONFLICT',
            message: `Timetable "${ttCode}" already exists and will be skipped unless overwrite is confirmed.`,
            severity: 'warning',
          });
        }
      }

      if (!serviceName) {
        errors.push({
          rowNumber,
          field: 'service_name',
          code: 'MISSING_SERVICE_NAME',
          message: 'Service name is required.',
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!routeCode || (ctx.existingRouteCodes.size > 0 && !ctx.existingRouteCodes.has(routeCode))) {
        errors.push({
          rowNumber,
          field: 'route_code',
          code: 'UNKNOWN_ROUTE',
          message: `Route code "${routeCode || '(blank)'}" does not exist in MSRTC routes.`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!checkDepotScope(depotCode, rowNumber, ctx, errors)) {
        rowHasError = true;
      }

      if (busTypeCode && ctx.existingBusTypeCodes.size > 0 && !ctx.existingBusTypeCodes.has(busTypeCode)) {
        errors.push({
          rowNumber,
          field: 'bus_type_code',
          code: 'INVALID_BUS_TYPE',
          message: `Bus type code "${busTypeCode}" is not recognized.`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!depSql) {
        errors.push({
          rowNumber,
          field: 'scheduled_departure_time',
          code: 'INVALID_TIMETABLE_TIME',
          message: 'scheduled_departure_time must use 24-hour HH:MM format (e.g. 06:00).',
          severity: 'error',
        });
        rowHasError = true;
      }
      if (!arrSql) {
        errors.push({
          rowNumber,
          field: 'scheduled_arrival_time',
          code: 'INVALID_TIMETABLE_TIME',
          message: 'scheduled_arrival_time must use 24-hour HH:MM format (e.g. 13:00).',
          severity: 'error',
        });
        rowHasError = true;
      }
      if (dayOffsetNum === null || !Number.isInteger(dayOffsetNum) || dayOffsetNum < 0 || dayOffsetNum > 2) {
        errors.push({
          rowNumber,
          field: 'arrival_day_offset',
          code: 'INVALID_DAY_OFFSET',
          message: 'arrival_day_offset must be 0 (same day), 1 (next day), or 2.',
          severity: 'error',
        });
        rowHasError = true;
      } else if (depSql && arrSql && dayOffsetNum === 0 && timeToMinutes(arrSql) <= timeToMinutes(depSql)) {
        errors.push({
          rowNumber,
          field: 'scheduled_arrival_time',
          code: 'ARRIVAL_BEFORE_DEPARTURE',
          message: `Arrival time (${arrSql}) must be after departure time (${depSql}) for same-day services. Use arrival_day_offset=1 for overnight buses.`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!operatingDays || operatingDays.length === 0) {
        errors.push({
          rowNumber,
          field: 'operating_days',
          code: 'INVALID_OPERATING_DAYS',
          message:
            'operating_days must be "Daily", "Weekdays", "Weekends", or comma-separated days (Mon,Tue,Wed,Thu,Fri,Sat,Sun).',
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!['active', 'suspended', 'seasonal', 'cancelled'].includes(statusRaw)) {
        errors.push({
          rowNumber,
          field: 'service_status',
          code: 'INVALID_SERVICE_STATUS',
          message: `Invalid service_status "${statusRaw}". Allowed: active, suspended, seasonal, cancelled.`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (effectiveFrom && !ISO_DATE_REGEX.test(effectiveFrom)) {
        errors.push({
          rowNumber,
          field: 'effective_from',
          code: 'INVALID_DATE',
          message: 'effective_from must be YYYY-MM-DD.',
          severity: 'error',
        });
        rowHasError = true;
      }
      if (effectiveTo && !ISO_DATE_REGEX.test(effectiveTo)) {
        errors.push({
          rowNumber,
          field: 'effective_to',
          code: 'INVALID_DATE',
          message: 'effective_to must be YYYY-MM-DD.',
          severity: 'error',
        });
        rowHasError = true;
      }
      if (effectiveFrom && effectiveTo && effectiveTo < effectiveFrom) {
        errors.push({
          rowNumber,
          field: 'effective_to',
          code: 'INVALID_EFFECTIVE_RANGE',
          message: 'effective_to cannot be earlier than effective_from.',
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!rowHasError) {
        const parsed: ParsedTimetableImportRow = {
          rowNumber,
          timetable_code: ttCode,
          service_name: serviceName,
          route_code: routeCode,
          depot_code: depotCode,
          bus_type_code: busTypeCode,
          scheduled_departure_time: depSql as string,
          scheduled_arrival_time: arrSql as string,
          arrival_day_offset: dayOffsetNum as number,
          operating_days: operatingDays as OperatingDayCode[],
          service_status: statusRaw as ServiceTimetableStatus,
          effective_from: effectiveFrom,
          effective_to: effectiveTo,
          notes,
        };
        validRows.push(parsed);
      }
    });
  } else if (datasetKind === 'daily_trips') {
    const seenTripCodes = new Set<string>();
    // Track per-bus same-day intervals to prevent double-booking on the same date,
    // while explicitly allowing the SAME bus (e.g. MH-20-EX-1644) to operate different routes on different dates!
    const busWindowsByDate = new Map<string, Array<{ startMin: number; endMin: number; rowNumber: number }>>();

    rawRows.forEach((row, idx) => {
      const rowNumber = idx + 2;
      const tripCode = normalizeCode(row.trip_code ?? '');
      const timetableCode = normalizeCode(row.timetable_code ?? '') || null;
      const routeCode = normalizeCode(row.route_code ?? '');
      const depotCode = normalizeCode(row.depot_code ?? '');
      const busRegRaw = (row.bus_registration_number ?? row.bus_number ?? '').trim();
      const busReg = busRegRaw ? normalizeRegistration(busRegRaw) : null;
      const journeyDate = (row.journey_date ?? row.operating_date ?? '').trim();
      const depSql = normalizeTimeToSql(row.scheduled_departure_time ?? row.departure_time ?? '');
      const arrSql = normalizeTimeToSql(row.scheduled_arrival_time ?? row.arrival_time ?? '');
      const dayOffsetNum = parseOptionalNumber(row.arrival_day_offset ?? '0');
      const statusRaw = (row.trip_status ?? 'scheduled').trim().toLowerCase();
      const notes = (row.notes ?? '').trim() || null;

      let rowHasError = false;
      if (!tripCode) {
        errors.push({
          rowNumber,
          field: 'trip_code',
          code: 'MISSING_TRIP_CODE',
          message: 'Unique trip_code is required for each daily trip assignment.',
          severity: 'error',
        });
        rowHasError = true;
      } else if (seenTripCodes.has(tripCode)) {
        duplicateInFileCount += 1;
        errors.push({
          rowNumber,
          field: 'trip_code',
          code: 'DUPLICATE_TRIP_CODE',
          message: `Duplicate trip_code "${tripCode}" in file.`,
          severity: 'error',
        });
        rowHasError = true;
      } else {
        seenTripCodes.add(tripCode);
        if (ctx.existingTripCodes.has(tripCode)) {
          existingConflictCount += 1;
          warnings.push({
            rowNumber,
            field: 'trip_code',
            code: 'EXISTING_RECORD_CONFLICT',
            message: `Trip "${tripCode}" already exists and will be skipped unless overwrite is confirmed.`,
            severity: 'warning',
          });
        }
      }

      if (!routeCode || (ctx.existingRouteCodes.size > 0 && !ctx.existingRouteCodes.has(routeCode))) {
        errors.push({
          rowNumber,
          field: 'route_code',
          code: 'UNKNOWN_ROUTE',
          message: `Route code "${routeCode || '(blank)'}" does not exist.`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!checkDepotScope(depotCode, rowNumber, ctx, errors)) {
        rowHasError = true;
      }

      if (busReg) {
        if (!BUS_REG_REGEX.test(busReg)) {
          errors.push({
            rowNumber,
            field: 'bus_registration_number',
            code: 'INVALID_BUS_REGISTRATION',
            message: `Invalid bus registration "${busRegRaw}".`,
            severity: 'error',
          });
          rowHasError = true;
        } else if (
          ctx.existingBusRegistrations.size > 0 &&
          !ctx.existingBusRegistrations.has(busReg)
        ) {
          errors.push({
            rowNumber,
            field: 'bus_registration_number',
            code: 'UNKNOWN_BUS',
            message: `Bus "${busReg}" is not registered in the fleet.`,
            severity: 'error',
          });
          rowHasError = true;
        }
      }

      if (!ISO_DATE_REGEX.test(journeyDate)) {
        errors.push({
          rowNumber,
          field: 'journey_date',
          code: 'INVALID_JOURNEY_DATE',
          message: 'journey_date must use YYYY-MM-DD format.',
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!depSql || !arrSql) {
        errors.push({
          rowNumber,
          field: 'scheduled_departure_time',
          code: 'INVALID_TIMETABLE_TIME',
          message: 'Departure and arrival times must use 24-hour HH:MM format.',
          severity: 'error',
        });
        rowHasError = true;
      } else if (dayOffsetNum === null || !Number.isInteger(dayOffsetNum) || dayOffsetNum < 0 || dayOffsetNum > 2) {
        errors.push({
          rowNumber,
          field: 'arrival_day_offset',
          code: 'INVALID_DAY_OFFSET',
          message: 'arrival_day_offset must be 0, 1, or 2.',
          severity: 'error',
        });
        rowHasError = true;
      } else if (dayOffsetNum === 0 && timeToMinutes(arrSql) <= timeToMinutes(depSql)) {
        errors.push({
          rowNumber,
          field: 'scheduled_arrival_time',
          code: 'ARRIVAL_BEFORE_DEPARTURE',
          message: `Arrival time (${arrSql}) must be after departure time (${depSql}).`,
          severity: 'error',
        });
        rowHasError = true;
      } else if (busReg && ISO_DATE_REGEX.test(journeyDate) && statusRaw !== 'cancelled') {
        const key = `${busReg}::${journeyDate}`;
        const startMin = timeToMinutes(depSql);
        const endMin = timeToMinutes(arrSql) + (dayOffsetNum as number) * 1440;
        const existingWindows = busWindowsByDate.get(key) ?? [];
        const conflict = existingWindows.find(
          (w) => startMin < w.endMin && endMin > w.startMin
        );
        if (conflict) {
          errors.push({
            rowNumber,
            field: 'bus_registration_number',
            code: 'SAME_DAY_BUS_OVERLAP',
            message: `Bus "${busReg}" is already assigned to an overlapping trip on ${journeyDate} (row ${conflict.rowNumber}).`,
            severity: 'error',
          });
          rowHasError = true;
        } else {
          existingWindows.push({ startMin, endMin, rowNumber });
          busWindowsByDate.set(key, existingWindows);
        }
      }

      if (!['scheduled', 'boarding', 'departed', 'in_transit', 'delayed', 'completed', 'cancelled'].includes(statusRaw)) {
        errors.push({
          rowNumber,
          field: 'trip_status',
          code: 'INVALID_TRIP_STATUS',
          message: `Invalid trip_status "${statusRaw}".`,
          severity: 'error',
        });
        rowHasError = true;
      }

      if (!rowHasError) {
        const parsed: ParsedDailyTripImportRow = {
          rowNumber,
          trip_code: tripCode,
          timetable_code: timetableCode,
          route_code: routeCode,
          depot_code: depotCode,
          bus_registration_number: busReg,
          journey_date: journeyDate,
          scheduled_departure_time: depSql as string,
          scheduled_arrival_time: arrSql as string,
          arrival_day_offset: dayOffsetNum as number,
          trip_status: statusRaw as ParsedDailyTripImportRow['trip_status'],
          notes,
        };
        validRows.push(parsed);
      }
    });
  }

  return {
    datasetKind,
    totalRows: rawRows.length,
    validRows,
    errors,
    warnings,
    existingConflictCount,
    duplicateInFileCount,
  };
}

export function getOfficialCsvTemplate(datasetKind: OfficialDatasetKind): {
  fileName: string;
  content: string;
} {
  switch (datasetKind) {
    case 'depots':
      return {
        fileName: 'msrtc_depots_template.csv',
        content:
          'division_code,depot_code,depot_name,city,district,state,status\n' +
          'DIV-CSN,DEP-VJP,Vaijapur Depot,Vaijapur,Chhatrapati Sambhajinagar,Maharashtra,active\n',
      };
    case 'bus_stands':
      return {
        fileName: 'msrtc_bus_stands_template.csv',
        content:
          'stand_code,stand_name,city,district,state,depot_code,latitude,longitude,status\n' +
          'VJP,Vaijapur Bus Stand,Vaijapur,Chhatrapati Sambhajinagar,Maharashtra,DEP-VJP,19.9209,74.7311,active\n',
      };
    case 'buses':
      return {
        fileName: 'msrtc_buses_template.csv',
        content:
          'registration_number,bus_type_code,capacity,depot_code,operational_status\n' +
          'MH-20-EX-1644,HIRKANI,45,DEP-VJP,active\n',
      };
    case 'routes':
      return {
        fileName: 'msrtc_routes_template.csv',
        content:
          'route_code,route_name,depot_code,source_stand_code,destination_stand_code,distance_km,estimated_duration_minutes,status,stop_sequence\n' +
          'RT-VJP-PNE,Vaijapur to Pune Express,DEP-VJP,VJP,PNE,320,420,active,VJP:0:0|LSR:30:40|GNP:48:65|CSN:88:120|ANG:200:270|PNE:320:420\n',
      };
    case 'timetables':
      return {
        fileName: 'msrtc_timetables_template.csv',
        content:
          'timetable_code,service_name,route_code,depot_code,bus_type_code,scheduled_departure_time,scheduled_arrival_time,arrival_day_offset,operating_days,service_status,effective_from,effective_to,notes\n' +
          'TT-VJP-PNE-0600,Vaijapur - Pune Morning Service,RT-VJP-PNE,DEP-VJP,HIRKANI,06:00,13:00,0,Daily,active,2026-01-01,,Verified Vaijapur Depot timetable\n',
      };
    case 'daily_trips':
      return {
        fileName: 'msrtc_daily_trips_template.csv',
        content:
          'trip_code,timetable_code,route_code,depot_code,bus_registration_number,journey_date,scheduled_departure_time,scheduled_arrival_time,arrival_day_offset,trip_status,notes\n' +
          'TRP-VJP-20261206-01,TT-VJP-PNE-0600,RT-VJP-PNE,DEP-VJP,MH-20-EX-1644,2026-12-06,06:00,13:00,0,scheduled,Daily assignment for bus MH-20-EX-1644\n',
      };
  }
}
