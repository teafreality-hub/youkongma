export type GrammarFact = {
  id: string;
  date: string;
  start: number;
  end: number;
  status: 'available' | 'unavailable';
  certainty: 'explicit' | 'suggested';
  source: string;
};

export function splitTranscript(input: string): {
  people: { name: string; text: string }[];
  unassigned: string[];
  rangeHints: string[][];
};
export function parseParticipant(input: string, startDate: string, endDate: string): {
  facts: GrammarFact[];
  issues: { source: string; message: string }[];
};
