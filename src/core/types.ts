export type TimeInterval = { start: number; end: number };

export type AvailabilityStatus = 'available' | 'unavailable' | 'possible';

export type AvailabilityInterval = TimeInterval & {
  status: AvailabilityStatus;
  confirmed: boolean;
  source: string;
  preference?: number;
};

export type ParseIssue = {
  code: string;
  message: string;
  source: string;
  severity: 'review' | 'error';
};

export type ParseResult = {
  intervals: AvailabilityInterval[];
  issues: ParseIssue[];
};

export type ParserOptions = {
  startDate: string;
  endDate: string;
  timeZone: string;
  referenceDate?: string | undefined;
  dayWindow: { startMinute: number; endMinute: number };
  allowCrossMidnight?: boolean;
};

export type ParticipantSchedule = {
  id: string;
  name: string;
  required: boolean;
  availability: AvailabilityInterval[];
};

export type CandidateSlot = TimeInterval & {
  attendingIds: string[];
  possibleIds: string[];
  unavailableIds: string[];
  unknownIds: string[];
  requiredPresent: boolean;
  attendanceRatio: number;
  preferenceScore: number;
};
