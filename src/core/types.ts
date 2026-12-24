export type TimeInterval = { start: number; end: number };

export type AvailabilityStatus = 'available' | 'unavailable' | 'possible';

export type AvailabilityInterval = TimeInterval & {
  status: AvailabilityStatus;
  confirmed: boolean;
  source: string;
  preference?: number | undefined;
  maxDurationMinutes?: number | undefined;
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
  facts: SemanticFact[];
};

export type SemanticFact = {
  participantId?: string;
  participantName?: string;
  sourceMessageId?: string;
  source: string;
  sourceSpan: { start: number; end: number };
  dateScope: string[];
  status: AvailabilityStatus;
  start?: number;
  end?: number;
  maxDurationMinutes?: number | undefined;
  certainty: 'explicit' | 'contextual' | 'confirmed' | 'unresolved';
  unresolvedFields: string[];
};

export type UnresolvedQuestion = {
  sourceMessageId: string;
  participantId: string;
  participantName: string;
  sourceText: string;
  code: string;
  message: string;
  dateScope: string[];
  start?: number;
  end?: number;
  status?: 'available' | 'unavailable';
  unresolvedFields: string[];
};

export type ParserOptions = {
  startDate: string;
  endDate: string;
  timeZone: string;
  referenceDate?: string | undefined;
  dayWindow: { startMinute: number; endMinute: number };
  allowCrossMidnight?: boolean;
};

export type ParseContext = ParserOptions & {
  confirmedLanguageConventions?: string[];
  participantId?: string;
  participantName?: string;
};

export type ParticipantSchedule = {
  id: string;
  name: string;
  required: boolean;
  availability: AvailabilityInterval[];
  maxDurationMinutes?: number | undefined;
};

export type MatchingWindow = TimeInterval & {
  legalStartBounds: { earliest: number; latest: number };
  participantIds: string[];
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
