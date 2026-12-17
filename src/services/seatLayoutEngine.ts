import type {
  BusSeatConfigurationSpec,
  ConfigurableCancellationRule,
  PassengerSeatInput,
  SeatCellDefinition,
  SeatLayoutPattern,
} from '../types/booking.ts';

export const DEFAULT_CONFIGURABLE_CANCELLATION_RULES: ConfigurableCancellationRule[] = [
  {
    ruleCode: 'CFG_GT_24H',
    ruleLabel: 'More than 24 hours before departure (Configurable Development Rule)',
    minHoursBeforeDeparture: 24,
    maxHoursBeforeDeparture: null,
    refundPercentage: 90,
    flatFeeInr: 0,
    isOfficialMsrtcPolicy: false,
    disclaimer:
      'Configurable development rule preview. Official MSRTC cancellation and refund policy applies once configured by MSRTC Corporation.',
  },
  {
    ruleCode: 'CFG_12_TO_24H',
    ruleLabel: '12 to 24 hours before departure (Configurable Development Rule)',
    minHoursBeforeDeparture: 12,
    maxHoursBeforeDeparture: 24,
    refundPercentage: 75,
    flatFeeInr: 0,
    isOfficialMsrtcPolicy: false,
    disclaimer:
      'Configurable development rule preview. Official MSRTC cancellation and refund policy applies once configured by MSRTC Corporation.',
  },
  {
    ruleCode: 'CFG_4_TO_12H',
    ruleLabel: '4 to 12 hours before departure (Configurable Development Rule)',
    minHoursBeforeDeparture: 4,
    maxHoursBeforeDeparture: 12,
    refundPercentage: 50,
    flatFeeInr: 0,
    isOfficialMsrtcPolicy: false,
    disclaimer:
      'Configurable development rule preview. Official MSRTC cancellation and refund policy applies once configured by MSRTC Corporation.',
  },
  {
    ruleCode: 'CFG_LT_4H',
    ruleLabel: 'Less than 4 hours before departure (Configurable Development Rule)',
    minHoursBeforeDeparture: 0,
    maxHoursBeforeDeparture: 4,
    refundPercentage: 0,
    flatFeeInr: 0,
    isOfficialMsrtcPolicy: false,
    disclaimer:
      'Configurable development rule preview. Official MSRTC cancellation and refund policy applies once configured by MSRTC Corporation.',
  },
];

interface RawDbSeatConfig {
  config_code?: string;
  config_name?: string;
  layout_pattern?: string;
  total_seats?: number;
  left_columns?: number;
  right_columns?: number;
  rear_row_seats?: number;
  has_sleeper_berths?: boolean;
  is_verified?: boolean;
  seat_map?: unknown;
}

/**
 * Generates an accurate MSRTC bus seat grid from a database bus_seat_configurations
 * record or falls back gracefully to the bus type's actual capacity & layout family
 * (2+3 for Ordinary/Lal Pari, 2+2 for Shivshahi/Hirkani/Shivneri/AC, 2+1 for Sleeper)
 * without assuming every MSRTC bus shares one identical seat layout.
 */
export function buildBusSeatConfiguration(params: {
  rawConfig?: RawDbSeatConfig | null;
  busTypeCode?: string | null;
  busTypeName?: string | null;
  totalSeats?: number | null;
}): BusSeatConfigurationSpec {
  const raw = params.rawConfig;
  const typeText = `${params.busTypeCode ?? ''} ${params.busTypeName ?? ''}`.toLowerCase();

  let layoutPattern: SeatLayoutPattern = '2x3';
  let leftColumns = 2;
  let rightColumns = 3;
  let rearRowSeats = 5;
  let hasSleeperBerths = false;
  let defaultSeats = 44;

  if (typeText.includes('sleeper')) {
    layoutPattern = 'sleeper_2x1';
    leftColumns = 2;
    rightColumns = 1;
    rearRowSeats = 0;
    hasSleeperBerths = true;
    defaultSeats = 30;
  } else if (
    typeText.includes('shivshahi') ||
    typeText.includes('shivneri') ||
    typeText.includes('hirkani') ||
    typeText.includes('ashwamedh') ||
    typeText.includes('e-shivai') ||
    typeText.includes('ac') ||
    typeText.includes('semi')
  ) {
    layoutPattern = '2x2';
    leftColumns = 2;
    rightColumns = 2;
    rearRowSeats = 5;
    defaultSeats = 41;
  }

  if (raw) {
    if (
      raw.layout_pattern === '2x3' ||
      raw.layout_pattern === '2x2' ||
      raw.layout_pattern === '2x1' ||
      raw.layout_pattern === 'sleeper_2x1' ||
      raw.layout_pattern === 'custom'
    ) {
      layoutPattern = raw.layout_pattern;
    }
    if (typeof raw.left_columns === 'number' && raw.left_columns >= 1 && raw.left_columns <= 3) {
      leftColumns = raw.left_columns;
    }
    if (typeof raw.right_columns === 'number' && raw.right_columns >= 1 && raw.right_columns <= 3) {
      rightColumns = raw.right_columns;
    }
    if (typeof raw.rear_row_seats === 'number' && raw.rear_row_seats >= 0 && raw.rear_row_seats <= 6) {
      rearRowSeats = raw.rear_row_seats;
    }
    if (typeof raw.has_sleeper_berths === 'boolean') {
      hasSleeperBerths = raw.has_sleeper_berths;
    }
  }

  const totalSeats = Math.max(
    10,
    Math.min(80, raw?.total_seats ?? params.totalSeats ?? defaultSeats)
  );

  // If DB provided an explicit seat_map array, validate & use it directly
  if (raw && Array.isArray(raw.seat_map) && raw.seat_map.length > 0) {
    const parsedSeats: SeatCellDefinition[] = [];
    for (const item of raw.seat_map) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const seatNumber = String(rec.seatNumber ?? rec.seat_number ?? '').trim();
        if (!seatNumber) continue;
        parsedSeats.push({
          seatNumber,
          row: Number(rec.row ?? 1),
          column: Number(rec.column ?? 1),
          side:
            rec.side === 'left' || rec.side === 'right' || rec.side === 'rear'
              ? rec.side
              : 'left',
          isWindow: Boolean(rec.isWindow ?? rec.is_window),
          isAisle: Boolean(rec.isAisle ?? rec.is_aisle),
          seatType:
            rec.seatType === 'sleeper_lower' || rec.seatType === 'sleeper_upper'
              ? rec.seatType
              : 'seater',
        });
      }
    }
    if (parsedSeats.length > 0) {
      return {
        configCode: raw.config_code ?? `CFG-${layoutPattern.toUpperCase()}`,
        configName: raw.config_name ?? `${params.busTypeName ?? 'MSRTC Bus'} (${layoutPattern})`,
        layoutPattern,
        totalSeats: parsedSeats.length,
        leftColumns,
        rightColumns,
        rearRowSeats,
        hasSleeperBerths,
        isVerifiedConfig: Boolean(raw.is_verified),
        seats: parsedSeats,
      };
    }
  }

  // Build structured rows using actual leftColumns + rightColumns + rearRowSeats
  const seats: SeatCellDefinition[] = [];
  const effectiveRear =
    rearRowSeats > 0 && totalSeats > rearRowSeats + (leftColumns + rightColumns)
      ? rearRowSeats
      : 0;
  const standardSeatCount = totalSeats - effectiveRear;
  const seatsPerRow = leftColumns + rightColumns;
  let seatIndex = 1;
  let rowIndex = 1;

  while (seatIndex <= standardSeatCount) {
    for (let col = 1; col <= seatsPerRow && seatIndex <= standardSeatCount; col += 1) {
      const side: 'left' | 'right' = col <= leftColumns ? 'left' : 'right';
      const isWindow = col === 1 || col === seatsPerRow;
      const isAisle = col === leftColumns || col === leftColumns + 1;
      const seatLabel = hasSleeperBerths
        ? `${seatIndex % 2 === 1 ? 'L' : 'U'}${Math.ceil(seatIndex / 2)}`
        : String(seatIndex);

      seats.push({
        seatNumber: seatLabel,
        row: rowIndex,
        column: col,
        side,
        isWindow,
        isAisle,
        seatType: hasSleeperBerths
          ? seatIndex % 2 === 1
            ? 'sleeper_lower'
            : 'sleeper_upper'
          : 'seater',
      });
      seatIndex += 1;
    }
    rowIndex += 1;
  }

  // Rear bench row (e.g. 5 seats across the back of MSRTC Ordinary / Shivshahi coaches)
  for (let col = 1; col <= effectiveRear && seatIndex <= totalSeats; col += 1) {
    seats.push({
      seatNumber: String(seatIndex),
      row: rowIndex,
      column: col,
      side: 'rear',
      isWindow: col === 1 || col === effectiveRear,
      isAisle: false,
      seatType: 'seater',
    });
    seatIndex += 1;
  }

  return {
    configCode: raw?.config_code ?? `DERIVED-${layoutPattern.toUpperCase()}-${totalSeats}`,
    configName:
      raw?.config_name ??
      `${params.busTypeName ?? 'MSRTC Coach'} (${layoutPattern.replace('x', '+')}, ${totalSeats} seats)`,
    layoutPattern,
    totalSeats: seats.length,
    leftColumns,
    rightColumns,
    rearRowSeats: effectiveRear,
    hasSleeperBerths,
    isVerifiedConfig: Boolean(raw?.is_verified),
    seats,
  };
}

export interface PassengerValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

const MOBILE_REGEX = /^[6-9]\d{9}$/;

/**
 * Validates passenger details before submitting reservation confirmation.
 */
export function validatePassengerBookingDetails(params: {
  passengers: PassengerSeatInput[];
  contactMobile: string;
  boardingStopId: string;
  droppingStopId: string;
}): PassengerValidationResult {
  const errors: Record<string, string> = {};

  if (!params.passengers || params.passengers.length === 0) {
    errors.seats = 'Select at least one available seat before continuing.';
  } else if (params.passengers.length > 6) {
    errors.seats = 'Maximum 6 seats can be reserved in a single booking.';
  }

  const cleanMobile = params.contactMobile.replace(/\D/g, '');
  if (!MOBILE_REGEX.test(cleanMobile)) {
    errors.contactMobile = 'Enter a valid 10-digit Indian mobile number starting with 6–9.';
  }

  if (!params.boardingStopId) {
    errors.boardingStopId = 'Select a boarding bus stand.';
  }
  if (!params.droppingStopId) {
    errors.droppingStopId = 'Select a dropping bus stand.';
  }
  if (
    params.boardingStopId &&
    params.droppingStopId &&
    params.boardingStopId === params.droppingStopId
  ) {
    errors.droppingStopId = 'Boarding and dropping points must be different.';
  }

  const seenSeats = new Set<string>();
  params.passengers.forEach((p, idx) => {
    const keyPrefix = `passenger_${idx}`;
    if (!p.seatNumber || seenSeats.has(p.seatNumber)) {
      errors[`${keyPrefix}_seat`] = 'Duplicate or missing seat assignment.';
    } else {
      seenSeats.add(p.seatNumber);
    }

    const name = (p.fullName ?? '').trim();
    if (name.length < 2 || name.length > 100) {
      errors[`${keyPrefix}_fullName`] = 'Enter passenger full name (2–100 characters).';
    } else if (!/^[\p{L}\p{M}\s.'-]+$/u.test(name)) {
      errors[`${keyPrefix}_fullName`] = 'Full name should contain letters and spaces only.';
    }

    if (!Number.isInteger(p.age) || p.age < 1 || p.age > 120) {
      errors[`${keyPrefix}_age`] = 'Enter a valid age between 1 and 120.';
    }

    if (!['male', 'female', 'other', 'prefer_not_to_say'].includes(p.gender)) {
      errors[`${keyPrefix}_gender`] = 'Select a valid gender option.';
    }
  });

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface CancellationPreviewCalculation {
  hoursBeforeDeparture: number;
  rule: ConfigurableCancellationRule;
  refundPercentage: number;
  refundAmountInr: number;
  cancellationFeeInr: number;
  canCancel: boolean;
  reasonIfBlocked: string | null;
}

/**
 * Evaluates configurable cancellation tiers without inventing official MSRTC rules.
 */
export function evaluateConfigurableCancellation(params: {
  scheduledDepartureIso: string;
  totalPaidInr: number | null;
  rules?: ConfigurableCancellationRule[];
  nowMs?: number;
}): CancellationPreviewCalculation {
  const nowMs = params.nowMs ?? Date.now();
  const depMs = Date.parse(params.scheduledDepartureIso);
  const hoursBeforeDeparture = Number.isFinite(depMs)
    ? Math.round(((depMs - nowMs) / 3_600_000) * 100) / 100
    : 0;

  const rules =
    params.rules && params.rules.length > 0
      ? params.rules
      : DEFAULT_CONFIGURABLE_CANCELLATION_RULES;

  if (hoursBeforeDeparture <= 0) {
    const fallbackRule = rules[rules.length - 1];
    return {
      hoursBeforeDeparture: Math.max(0, hoursBeforeDeparture),
      rule: fallbackRule,
      refundPercentage: 0,
      refundAmountInr: 0,
      cancellationFeeInr: params.totalPaidInr ?? 0,
      canCancel: false,
      reasonIfBlocked: 'Cancellation is closed once the scheduled departure time has passed.',
    };
  }

  const matched =
    rules.find(
      (r) =>
        hoursBeforeDeparture >= r.minHoursBeforeDeparture &&
        (r.maxHoursBeforeDeparture === null || hoursBeforeDeparture < r.maxHoursBeforeDeparture)
    ) ?? rules[rules.length - 1];

  const paid = Math.max(0, params.totalPaidInr ?? 0);
  const grossRefund = Math.round(((paid * matched.refundPercentage) / 100) * 100) / 100;
  const refundAmountInr = Math.max(0, Math.round((grossRefund - matched.flatFeeInr) * 100) / 100);
  const cancellationFeeInr = Math.max(0, Math.round((paid - refundAmountInr) * 100) / 100);

  return {
    hoursBeforeDeparture,
    rule: matched,
    refundPercentage: matched.refundPercentage,
    refundAmountInr,
    cancellationFeeInr,
    canCancel: true,
    reasonIfBlocked: null,
  };
}

export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) {
    return 'Schedule duration unavailable';
  }
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}
