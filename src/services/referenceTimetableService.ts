import { MSRTC_DIVISIONS_WEST_NORTH } from '../data/msrtcDivisionsWestNorth';
import { MSRTC_DIVISIONS_MARATHWADA_VIDARBHA } from '../data/msrtcDivisionsMarathwadaVidarbha';
import type {
  ReferenceDivisionData,
  ReferenceTimetableMatch,
} from '../types/referenceTimetable';

export const MSRTC_REFERENCE_DIVISIONS: ReferenceDivisionData[] = [
  ...MSRTC_DIVISIONS_WEST_NORTH,
  ...MSRTC_DIVISIONS_MARATHWADA_VIDARBHA,
];

export const MSRTC_STATE_HELPLINES = [
  { label: 'MSRTC Central Toll-Free Helpline', number: '1800 22 1250' },
  { label: 'MSRTC Student Helpline', number: '1800 22 1251' },
] as const;

/**
 * Bidirectional synonym groups for Maharashtra cities, renamed districts,
 * and common transliteration spellings across MSRTC timetables.
 */
const SYNONYM_GROUPS: string[][] = [
  [
    'chhatrapati sambhajinagar',
    'aurangabad',
    'sambhajinagar',
    'chh sambhajinagar',
    'chhatrapati sambhajinagar cbs',
  ],
  ['dharashiv', 'osmanabad'],
  ['ahilyanagar', 'ahmednagar'],
  ['belgaon', 'belgaum', 'belagavi'],
  ['panjim', 'panaji'],
  ['vijayapura', 'bijapur'],
  ['kalaburagi', 'gulbarga'],
  ['ambajogai', 'ambejogai'],
  ['parli', 'parali', 'parali vaijnath', 'parli vaijnath'],
  ['jat', 'jath'],
  ['waduj', 'vaduj'],
  ['nashik', 'nasik', 'nashik cbs'],
  ['akkalkot', 'akalkot'],
  ['shrigonda', 'shrigondha'],
  ['bhusawal', 'bhusaval'],
  ['yavatmal', 'yeotmal'],
  ['mumbai', 'mumbai central'],
];

/**
 * One-way metro/city umbrellas: searching for a metro city name (e.g. "Pune" or
 * "Mumbai") also matches its major MSRTC bus stands, while searching a specific
 * stand (e.g. "Swargate") stays focused on that stand + city-level destinations.
 */
const CITY_UMBRELLA_EXPANSIONS: Record<string, string[]> = {
  pune: [
    'pune',
    'swargate',
    'shivajinagar',
    'wakdewadi',
    'shivajinagar wakdewadi',
    'pune station',
    'pune swargate',
    'pune wakdewadi',
    'vallabh nagar',
  ],
  mumbai: [
    'mumbai',
    'mumbai central',
    'dadar',
    'dadar mumbai',
    'borivali',
    'parel',
    'kurla',
    'thane',
  ],
  nashik: ['nashik', 'nashik cbs', 'nashik road', 'mahamarg'],
  kolhapur: ['kolhapur', 'kolhapur central', 'kolhapur cbs'],
  satara: ['satara', 'satara main'],
  solapur: ['solapur', 'solapur cbs', 'solapur central'],
  nanded: ['nanded', 'nanded cbs', 'nanded central'],
  parbhani: ['parbhani', 'parbhani cbs', 'parbhani central'],
  beed: ['beed', 'beed cbs', 'beed central'],
  latur: ['latur', 'latur cbs', 'latur central'],
  amravati: ['amravati', 'amravati cbs', 'amravati central'],
  dhule: ['dhule', 'dhule cbs', 'dhule central'],
  jalgaon: ['jalgaon', 'jalgaon cbs', 'jalgaon central'],
  dharashiv: ['dharashiv', 'osmanabad', 'dharashiv cbs'],
};

/**
 * Reverse parent city lookup: when a passenger searches FROM "Swargate" TO "Kolhapur",
 * or FROM "Kolhapur" TO "Swargate", a destination listed as "Pune" or "Pune (Swargate)"
 * should also match if appropriate.
 */
const STAND_TO_PARENT_CITY: Record<string, string> = {
  swargate: 'pune',
  'shivajinagar wakdewadi': 'pune',
  shivajinagar: 'pune',
  wakdewadi: 'pune',
  'pune station': 'pune',
  'vallabh nagar': 'pune',
  dadar: 'mumbai',
  borivali: 'mumbai',
  'mumbai central': 'mumbai',
  parel: 'mumbai',
  kurla: 'mumbai',
};

export function normalizePlaceText(input: string): string {
  return input
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ') // strip parenthetical qualifiers like "(CBS)" or "(Shivshahi)"
    .replace(/\b(bus\s*stand|central\s*bus\s*stand|main\s*bus\s*stand|depot|cbs|st\s*stand|non-?stop|express|ordinary|shivneri|shivai|shivshahi|hirkani|sleeper|ac|semi-?luxury|e-?shivai|luxury)\b/g, ' ')
    .replace(/[–—\-/,.:&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getSynonymsForNormalized(norm: string): string[] {
  const results = new Set<string>();
  if (!norm) return [];
  results.add(norm);

  for (const group of SYNONYM_GROUPS) {
    if (group.includes(norm) || group.some((item) => norm.includes(item))) {
      for (const item of group) {
        results.add(item);
      }
    }
  }

  return Array.from(results);
}

/**
 * Expands a user query token into acceptable target strings.
 */
function expandQueryCandidates(
  rawQuery: string,
  includeParentCity: boolean
): string[] {
  const norm = normalizePlaceText(rawQuery);
  if (!norm) return [];

  const candidates = new Set<string>(getSynonymsForNormalized(norm));

  for (const existing of Array.from(candidates)) {
    const umbrella = CITY_UMBRELLA_EXPANSIONS[existing];
    if (umbrella) {
      for (const member of umbrella) {
        candidates.add(member);
      }
    }
    if (includeParentCity && STAND_TO_PARENT_CITY[existing]) {
      candidates.add(STAND_TO_PARENT_CITY[existing]);
    }
  }

  return Array.from(candidates);
}

function placeMatchesQuery(
  rawPlace: string,
  rawQuery: string,
  options: { allowParentCityMatch?: boolean } = {}
): boolean {
  const cleanPlace = normalizePlaceText(rawPlace);
  const rawPlaceLower = rawPlace.toLowerCase();
  const cleanQuery = normalizePlaceText(rawQuery);
  if (!cleanPlace || !cleanQuery) return false;

  const queryCandidates = expandQueryCandidates(
    rawQuery,
    Boolean(options.allowParentCityMatch)
  );
  const placeSynonyms = getSynonymsForNormalized(cleanPlace);

  for (const q of queryCandidates) {
    if (q.length < 3) continue;
    for (const p of placeSynonyms) {
      if (p === q) return true;
      // Word-boundary containment (avoids matching "pur" inside "Kolhapur")
      if (p.includes(q) && (p.startsWith(`${q} `) || p.endsWith(` ${q}`) || p.includes(` ${q} `))) {
        return true;
      }
      if (q.includes(p) && (q.startsWith(`${p} `) || q.endsWith(` ${p}`) || q.includes(` ${p} `))) {
        return true;
      }
    }
    // Also check raw lower string (preserving parentheticals like "Pune (Swargate)")
    if (
      rawPlaceLower.includes(q) &&
      new RegExp(`(^|[^a-z])${escapeRegExp(q)}([^a-z]|$)`).test(rawPlaceLower)
    ) {
      return true;
    }
  }

  return false;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Searches across all 15 MSRTC reference division timetables for departures
 * matching the passenger's From and To bus stands (supporting direct stand matches,
 * intermediate `via` stop matches, renamed district aliases, and Pune/Mumbai stand
 * umbrellas).
 */
export function searchReferenceTimetables(
  fromQuery: string,
  toQuery: string
): ReferenceTimetableMatch[] {
  const cleanFrom = fromQuery.trim();
  const cleanTo = toQuery.trim();
  if (!cleanFrom || !cleanTo) {
    return [];
  }

  const matches: ReferenceTimetableMatch[] = [];
  const seenKeys = new Set<string>();

  for (const division of MSRTC_REFERENCE_DIVISIONS) {
    for (const stand of division.stands) {
      if (stand.departures.length === 0) {
        continue;
      }

      // Check if stand matches the origin (do NOT expand specific stand to parent city here
      // so searching "Swargate" doesn't return "Shivajinagar–Wakdewadi" departures)
      const isStandOriginMatch = placeMatchesQuery(stand.standName, cleanFrom, {
        allowParentCityMatch: false,
      });

      for (let idx = 0; idx < stand.departures.length; idx += 1) {
        const dep = stand.departures[idx];
        const viaStops = dep.viaStops ?? [];

        const isDirectDestination = placeMatchesQuery(dep.destination, cleanTo, {
          allowParentCityMatch: true,
        });
        const viaDestIndex = viaStops.findIndex((stop) =>
          placeMatchesQuery(stop, cleanTo, { allowParentCityMatch: true })
        );

        let matchType: ReferenceTimetableMatch['matchType'] | null = null;

        if (isStandOriginMatch && isDirectDestination) {
          matchType = 'direct';
        } else if (isStandOriginMatch && viaDestIndex >= 0) {
          matchType = 'via_destination';
        } else if (!isStandOriginMatch && viaStops.length > 0) {
          const viaOriginIndex = viaStops.findIndex((stop) =>
            placeMatchesQuery(stop, cleanFrom, { allowParentCityMatch: false })
          );
          if (viaOriginIndex >= 0) {
            if (isDirectDestination) {
              matchType = 'via_origin';
            } else if (viaDestIndex > viaOriginIndex) {
              matchType = 'via_origin';
            }
          }
        }

        if (!matchType) {
          continue;
        }

        const serviceType = dep.serviceType?.trim() || 'Ordinary / ST Service';
        const dedupKey = `${division.id}::${stand.id}::${dep.destination}::${serviceType}::${dep.departureTimes.join(',')}`;
        if (seenKeys.has(dedupKey)) {
          continue;
        }
        seenKeys.add(dedupKey);

        matches.push({
          matchId: `${stand.id}-${idx}`,
          divisionId: division.id,
          divisionName: division.name,
          originStand: stand.standName,
          destination: dep.destination,
          serviceType,
          departureTimes: dep.departureTimes,
          frequencyNote: dep.frequencyNote,
          viaStops,
          enquiryPhones:
            stand.enquiryPhones && stand.enquiryPhones.length > 0
              ? stand.enquiryPhones
              : division.helplines,
          matchType,
          sourceLabel: stand.sourceLabel,
          note: dep.note,
        });
      }
    }
  }

  const priorityOrder: Record<ReferenceTimetableMatch['matchType'], number> = {
    direct: 0,
    via_destination: 1,
    via_origin: 2,
  };

  return matches.sort((a, b) => {
    const pDiff = priorityOrder[a.matchType] - priorityOrder[b.matchType];
    if (pDiff !== 0) return pDiff;
    return b.departureTimes.length - a.departureTimes.length;
  });
}

/**
 * Deduplicated, alphabetically sorted list of Maharashtra bus stands & major
 * destinations from the 15-division reference dataset for autocomplete.
 */
export const ALL_REFERENCE_STAND_NAMES: string[] = (() => {
  const standSet = new Set<string>();

  for (const division of MSRTC_REFERENCE_DIVISIONS) {
    for (const standName of division.listedBusStands) {
      if (standName.trim()) {
        standSet.add(standName.trim());
      }
    }
    for (const stand of division.stands) {
      if (stand.standName.trim()) {
        standSet.add(stand.standName.trim());
      }
      for (const dep of stand.departures) {
        // Add clean base destination (strip trailing service words if obvious)
        const dest = dep.destination.trim();
        if (dest && !dest.includes('(') && dest.split(' ').length <= 3) {
          standSet.add(dest);
        }
        if (dep.viaStops) {
          for (const via of dep.viaStops) {
            if (via.trim()) {
              standSet.add(via.trim());
            }
          }
        }
      }
    }
  }

  return Array.from(standSet).sort((a, b) => a.localeCompare(b));
})();

export interface ReferenceDatasetStats {
  divisionCount: number;
  standsWithTimetables: number;
  listedBusStandCount: number;
  depotContactCount: number;
  timetableRouteEntries: number;
  totalDepartureTimings: number;
}

export function getReferenceDatasetStats(): ReferenceDatasetStats {
  let standsWithTimetables = 0;
  let depotContactCount = 0;
  let timetableRouteEntries = 0;
  let totalDepartureTimings = 0;
  const uniqueListedStands = new Set<string>();

  for (const division of MSRTC_REFERENCE_DIVISIONS) {
    depotContactCount += division.depots.length;
    depotContactCount += division.busStandContacts?.length ?? 0;
    depotContactCount += division.divisionalOfficers?.length ?? 0;

    for (const standName of division.listedBusStands) {
      uniqueListedStands.add(standName.toLowerCase());
    }

    for (const stand of division.stands) {
      if (stand.departures.length > 0) {
        standsWithTimetables += 1;
      }
      timetableRouteEntries += stand.departures.length;
      for (const dep of stand.departures) {
        totalDepartureTimings += dep.departureTimes.length;
      }
    }
  }

  return {
    divisionCount: MSRTC_REFERENCE_DIVISIONS.length,
    standsWithTimetables,
    listedBusStandCount: uniqueListedStands.size,
    depotContactCount,
    timetableRouteEntries,
    totalDepartureTimings,
  };
}

export function getDivisionById(
  divisionId: string
): ReferenceDivisionData | undefined {
  return MSRTC_REFERENCE_DIVISIONS.find((d) => d.id === divisionId);
}

/**
 * Extracts clickable digits for a tel: link from a phone label.
 */
export function extractPrimaryTelHref(phoneText: string): string | null {
  const firstSegment = phoneText.split('/')[0]?.trim() ?? '';
  const digits = firstSegment.replace(/[^\d+]/g, '');
  if (digits.length < 6) {
    return null;
  }
  return `tel:${digits}`;
}
