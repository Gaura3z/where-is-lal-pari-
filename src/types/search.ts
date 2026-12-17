export interface JourneySearchQuery {
  fromStand: string;
  toStand: string;
  journeyDate: string;
}

export interface JourneySearchValidationErrors {
  fromStand?: string;
  toStand?: string;
  journeyDate?: string;
}
