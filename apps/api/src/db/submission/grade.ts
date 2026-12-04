/**
 * The pure auto-grader of the submission endpoints.
 * The module reads no database. The routes load the rows and pass
 * them in.
 */

// One answer slot of a text question, for grading.
export type GradeSlot = {
  id: string;
  expectedAnswer: string | null;
};

// One answer of a text question, for grading.
export type GradeAnswer = {
  slotId: string;
  answerText: string;
};

// The answer data of one question submission.
export type GradeQuestionInput = {
  questionType: string;
  points: number;
  // Choice questions: the ids of the correct options.
  correctOptionIds: string[];
  // Choice questions: the ids of the selected options.
  selectedOptionIds: string[];
  // Text questions: the slots of the question.
  slots: GradeSlot[];
  // Text questions: the answers of the learner.
  answers: GradeAnswer[];
};

// The grade of one answer slot.
export type SlotGrade = {
  slotId: string;
  isSlotCorrect: boolean | null;
};

// The grade of one question submission.
export type QuestionGrade = {
  scoreAwarded: number | null;
  isCorrect: boolean | null;
  slotGrades: SlotGrade[];
};

// Compare one answer with one expected answer. Trim both, then
// compare without case.
function isTextCorrect(answer: string, expected: string): boolean {
  return answer.trim().toLowerCase() === expected.trim().toLowerCase();
}

// Grade one choice question: the selected set must equal the correct
// set. All-or-nothing, so the score is points or 0.
function gradeChoice(input: GradeQuestionInput): QuestionGrade {
  const correct = new Set(input.correctOptionIds);
  const isCorrect =
    input.selectedOptionIds.length === correct.size &&
    input.selectedOptionIds.every((id) => correct.has(id));
  return {
    scoreAwarded: isCorrect ? input.points : 0,
    isCorrect,
    slotGrades: [],
  };
}

// Grade one text question: every slot must be correct. A null or
// blank expected answer makes the slot not auto-gradable.
function gradeText(input: GradeQuestionInput): QuestionGrade {
  const answersBySlot = new Map(
    input.answers.map((answer) => [answer.slotId, answer]),
  );

  const slotGrades: SlotGrade[] = input.slots.map((slot) => {
    const expected = slot.expectedAnswer?.trim() ?? "";
    // An expected answer that is blank after trim is not gradable.
    if (expected === "") {
      return { slotId: slot.id, isSlotCorrect: null };
    }
    // A slot without an answer is not correct.
    const answer = answersBySlot.get(slot.id);
    if (!answer) {
      return { slotId: slot.id, isSlotCorrect: false };
    }
    return {
      slotId: slot.id,
      isSlotCorrect: isTextCorrect(answer.answerText, expected),
    };
  });

  // One not auto-gradable slot blocks the grade of the question.
  if (slotGrades.some((grade) => grade.isSlotCorrect === null)) {
    return { scoreAwarded: null, isCorrect: null, slotGrades };
  }
  const isCorrect = slotGrades.every((grade) => grade.isSlotCorrect === true);
  return {
    scoreAwarded: isCorrect ? input.points : 0,
    isCorrect,
    slotGrades,
  };
}

// Grade one question submission. All-or-nothing: the score is the
// points or 0.
export function gradeQuestion(input: GradeQuestionInput): QuestionGrade {
  if (
    input.questionType === "single_choice" ||
    input.questionType === "multiple_choice"
  ) {
    return gradeChoice(input);
  }
  return gradeText(input);
}
