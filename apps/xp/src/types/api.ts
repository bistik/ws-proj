export type TrackAssignment = {
  id: string;
  userId: string;
  trackId: string;
  isActive: boolean;
  trackTitle: string;
  createdAt: string;
  updatedAt: string;
};

export type TrackAssignmentList = {
  assignments: TrackAssignment[];
  page: number;
  limit: number;
  total: number;
};

export type TrackOutlineWorksheet = {
  id: string;
  title: string;
  isDone: boolean;
};

export type TrackOutlineUnit = {
  id: string;
  title: string;
  worksheets: TrackOutlineWorksheet[];
};

export type TrackOutline = {
  trackId: string;
  trackTitle: string;
  units: TrackOutlineUnit[];
};

export type QuestionType =
  | "short_text"
  | "multi_text"
  | "single_choice"
  | "multiple_choice";

export type ProgressOption = {
  id: string;
  label: string;
  position: number;
};

export type ProgressAnswerSlot = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  answerFormat?: "text" | "number";
  fieldSize?: "small" | "medium" | "large";
};

export type ProgressAnswerRow = {
  slotId: string;
  answerText: string;
  isSlotCorrect: boolean | null;
};

export type ProgressExpectedAnswer = {
  slotId: string;
  expectedAnswer: string | null;
};

export type ProgressAnswer = {
  selectedOptionIds: string[];
  answers: ProgressAnswerRow[];
  isCorrect: boolean | null;
  scoreAwarded: number | null;
  correctOptionIds: string[];
  expectedAnswers: ProgressExpectedAnswer[];
};

export type ProgressQuestion = {
  id: string;
  position: number;
  questionType: QuestionType;
  promptText: string | null;
  promptImageUrl: string | null;
  points: number;
  options: ProgressOption[];
  answerSlots: ProgressAnswerSlot[];
  answer: ProgressAnswer | null;
};

export type ProgressBadge = {
  id: string;
  badgeId: string;
  title: string;
  url: string;
  earnedAt: string;
};

export type ProgressTally = {
  totalScore: number;
  maxScore: number;
  correctCount: number;
  answeredCount: number;
  questionCount: number;
};

export type SubmissionStatus = "in_progress" | "submitted" | "graded";

export type WorksheetProgress = {
  worksheetId: string;
  title: string;
  // Null when the learner holds no submission yet.
  status?: SubmissionStatus | null;
  totalScore: number;
  maxScore: number;
  correctCount: number;
  answeredCount: number;
  questionCount: number;
  earnedBadges: ProgressBadge[];
  questions: ProgressQuestion[];
};

export type AnswerInput =
  | { optionIds: string[] }
  | { answers: { slotId: string; answerText: string }[] };

export type AnswerResponse = {
  question: ProgressQuestion;
  progress: ProgressTally;
  earnedBadges: ProgressBadge[];
};
