export type DirectoryContactType =
  | 'depot_manager'
  | 'bus_stand_enquiry'
  | 'representative'
  | 'divisional_officer';

export type DataProvenance =
  | 'official_msrtc_directory'
  | 'independent_reference_timetable';

export interface ReferenceDepotContact {
  name: string;
  stdCode?: string;
  phone: string;
  contactType: DirectoryContactType;
  provenance: DataProvenance;
  note?: string;
}

export interface ReferenceDepartureEntry {
  destination: string;
  serviceType?: string;
  departureTimes: string[];
  frequencyNote?: string;
  viaStops?: string[];
  note?: string;
}

export interface ReferenceBusStandTimetable {
  id: string;
  standName: string;
  enquiryPhones?: string[];
  summary?: {
    firstDeparture?: string;
    lastDeparture?: string;
    listedDepartures?: number;
    listedDestinations?: number;
    updatedLabel?: string;
  };
  departures: ReferenceDepartureEntry[];
  unverifiedRoutesOnly?: Array<{
    route: string;
    viaStops?: string[];
  }>;
  sourceLabel: string;
  collectionStatus: 'reference_timings' | 'partial_reference' | 'route_list_only';
}

export interface ReferenceDivisionData {
  id: string;
  code: string;
  name: string;
  marathiName?: string;
  coverageSummary: string;
  helplines: string[];
  divisionalOfficers?: ReferenceDepotContact[];
  depots: ReferenceDepotContact[];
  busStandContacts?: ReferenceDepotContact[];
  listedBusStands: string[];
  stands: ReferenceBusStandTimetable[];
  priorityRoutesToCollect?: string[];
  verificationNotice: string;
}

export interface ReferenceTimetableMatch {
  matchId: string;
  divisionId: string;
  divisionName: string;
  originStand: string;
  destination: string;
  serviceType: string;
  departureTimes: string[];
  frequencyNote?: string;
  viaStops: string[];
  enquiryPhones: string[];
  matchType: 'direct' | 'via_destination' | 'via_origin';
  sourceLabel: string;
  note?: string;
}
