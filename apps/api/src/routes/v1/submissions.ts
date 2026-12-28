/**
 * Version 1 of the submissions REST endpoints.
 * One learner holds one submission per worksheet: start, list, result
 * view, progress view, and one-time graded answers. Every route
 * requires a Better Auth session.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { Db } from "../../db/db";
import {
  findQuestionSubmissionByPair,
  findSubmissionById,
  findSubmissionByPair,
  listProgressOptions,
  listProgressSlots,
  listQuestionSubmissions,
  listSubmissionAnswerRows,
  listSubmissionEarnedBadges,
  listSubmissionOptionRows,
  listSubmissionsByWorksheet,
  listViewQuestions,
  type SubmissionAnswerRow,
  type SubmissionOptionRow,
  type WorksheetSubmissionRow,
} from "../../db/submission/get-submission";
import {
  answerQuestion,
  startSubmission,
} from "../../db/submission/mutate-submission";
import {
  findActiveQuestion,
  listQuestionAnswerSlots,
  listQuestionOptions,
} from "../../db/question/get-question";
import { findActiveWorksheetById } from "../../db/worksheet/get-worksheet";
import { httpError } from "../../http-error";
import type { Env } from "./session";
import { WorksheetIdParamsSchema } from "../../schemas/v1/question";
import { ErrorSchema, IdParamsSchema } from "../../schemas/v1/worksheet";
import {
  AnswerResponseSchema,
  ResultViewSchema,
  SaveAnswerInputSchema,
  SubmissionHeaderSchema,
  SubmissionListQuerySchema,
  SubmissionListSchema,
  SubmissionQuestionIdParamsSchema,
  type ResultViewJson,
  type SubmissionHeaderJson,
  type SubmissionStatus,
  type ViewQuestionJson,
} from "../../schemas/v1/submission";
import { ProgressSchema, type ProgressJson } from "../../schemas/v1/progress";
import { gradeQuestion } from "../../utils/grade";

const submissions = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts. One
// entry in the array means one allowed scheme.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Throw 404. Used when a worksheet is missing, soft-deleted, or foreign.
const worksheetNotFound = () => httpError(404, "Worksheet not found");

// Throw 404. Used when a submission is missing, foreign, or read by
// another user.
const submissionNotFound = () => httpError(404, "Submission not found");

// Throw 404. Used when a question is missing, soft-deleted, or outside
// the given worksheet.
const questionNotFound = () => httpError(404, "Question not found");

// Group one array by the given key.
function groupBy<Row, Key>(
  rows: Row[],
  key: (row: Row) => Key,
): Map<Key, Row[]> {
  const groups = new Map<Key, Row[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) {
      group.push(row);
    } else {
      groups.set(key(row), [row]);
    }
  }
  return groups;
}

// Convert one submission header row to JSON. Do not expose internal
// columns.
function toHeaderJson(row: WorksheetSubmissionRow): SubmissionHeaderJson {
  return {
    id: row.id,
    worksheetId: row.worksheetId,
    userId: row.userId,
    status: row.status as SubmissionStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    submittedAt: row.submittedAt?.toISOString() ?? null,
    gradedAt: row.gradedAt?.toISOString() ?? null,
  };
}

// Attach the slot grades of one question grade to its answer rows.
function withSlotGrades(
  answers: Array<{ slotId: string; answerText: string }>,
  slotGrades: Map<string, boolean | null>,
) {
  return answers.map((answer) => ({
    ...answer,
    isSlotCorrect: slotGrades.get(answer.slotId) ?? null,
  }));
}

// Build the result view of one submission. The reader is the learner
// or the worksheet owner. The view reads the rows at call time.
async function loadResultView(
  db: Db,
  worksheetId: string,
  row: WorksheetSubmissionRow,
): Promise<ResultViewJson> {
  const questionSubmissions = await listQuestionSubmissions(db, row.id);
  const submissionIds = questionSubmissions.map((submission) => submission.id);

  const [optionRows, answerRows, questionRows] = await Promise.all([
    listSubmissionOptionRows(db, submissionIds),
    listSubmissionAnswerRows(db, submissionIds),
    listViewQuestions(
      db,
      worksheetId,
      questionSubmissions.map((submission) => submission.questionId),
    ),
  ]);

  const optionsBySubmission = groupBy(
    optionRows,
    (option: SubmissionOptionRow) => option.questionSubmissionId,
  );
  const answersBySubmission = groupBy(
    answerRows,
    (answer: SubmissionAnswerRow) => answer.questionSubmissionId,
  );
  const submissionByQuestion = new Map(
    questionSubmissions.map(
      (submission) => [submission.questionId, submission] as const,
    ),
  );

  // A question appears when it is active or holds a submission row.
  const questions: ViewQuestionJson[] = questionRows.map((question) => {
    const submission = submissionByQuestion.get(question.id);
    const options = submission
      ? (optionsBySubmission.get(submission.id) ?? [])
      : [];
    const answers = submission
      ? (answersBySubmission.get(submission.id) ?? [])
      : [];
    return {
      questionId: question.id,
      position: question.position,
      questionType: question.questionType as ViewQuestionJson["questionType"],
      promptText: question.promptText,
      promptImageUrl: question.promptImageUrl,
      selectedOptionIds: options.map((option) => option.questionOptionId),
      selectedOptions: options.map((option) => ({
        id: option.questionOptionId,
        label: option.label,
      })),
      answers: answers.map((answer) => ({
        slotId: answer.questionAnswerSlotId,
        answerText: answer.answerText,
        isSlotCorrect: answer.isSlotCorrect,
      })),
      isCorrect: submission?.isCorrect ?? null,
    };
  });

  return {
    ...toHeaderJson(row),
    correctCount: questionSubmissions.filter(
      (submission) => submission.isCorrect === true,
    ).length,
    questionCount: questionRows.length,
    questions,
  };
}

// Build the learner progress view of one worksheet for one user.
async function loadProgressView(
  db: Db,
  worksheetId: string,
  title: string,
  userId: string,
): Promise<ProgressJson> {
  const submission = await findSubmissionByPair(db, worksheetId, userId);
  const questionSubmissions = submission
    ? await listQuestionSubmissions(db, submission.id)
    : [];
  const submissionIds = questionSubmissions.map((row) => row.id);

  const answeredQuestionIds = questionSubmissions.map((row) => row.questionId);
  const [questionRows, badgeRows] = await Promise.all([
    listViewQuestions(db, worksheetId, answeredQuestionIds),
    submission
      ? listSubmissionEarnedBadges(db, userId, submission.id)
      : Promise.resolve([]),
  ]);

  // The options and slots are read once for every returned question.
  const allQuestionIds = questionRows.map((row) => row.id);
  const [allSlotRows, selectedOptionRows, answerRows] = await Promise.all([
    listProgressSlots(db, allQuestionIds),
    listSubmissionOptionRows(db, submissionIds),
    listSubmissionAnswerRows(db, submissionIds),
  ]);
  const selectedOptionIds = selectedOptionRows.map(
    (row) => row.questionOptionId,
  );
  const allOptionRows = await listProgressOptions(
    db,
    allQuestionIds,
    selectedOptionIds,
  );

  const optionsByQuestion = groupBy(allOptionRows, (row) => row.questionId);
  const slotsByQuestion = groupBy(allSlotRows, (row) => row.questionId);
  const optionsBySubmission = groupBy(
    selectedOptionRows,
    (row: SubmissionOptionRow) => row.questionSubmissionId,
  );
  const answersBySubmission = groupBy(
    answerRows,
    (row: SubmissionAnswerRow) => row.questionSubmissionId,
  );
  const submissionByQuestion = new Map(
    questionSubmissions.map((row) => [row.questionId, row] as const),
  );

  const questions: ProgressJson["questions"] = questionRows.map((row) => {
    const options = optionsByQuestion.get(row.id) ?? [];
    const slots = slotsByQuestion.get(row.id) ?? [];
    const answerRow = submissionByQuestion.get(row.id);
    const choice = isChoiceType(row.questionType);

    const answer = answerRow
      ? {
          selectedOptionIds: choice
            ? (optionsBySubmission.get(answerRow.id) ?? []).map(
                (option) => option.questionOptionId,
              )
            : [],
          answers: choice
            ? []
            : (answersBySubmission.get(answerRow.id) ?? []).map((answer) => ({
                slotId: answer.questionAnswerSlotId,
                answerText: answer.answerText,
                isSlotCorrect: answer.isSlotCorrect,
              })),
          isCorrect: answerRow.isCorrect,
          correctOptionIds: choice
            ? options.filter((option) => option.isCorrect).map((o) => o.id)
            : [],
          expectedAnswers: choice
            ? []
            : slots.map((slot) => ({
                slotId: slot.id,
                expectedAnswer: slot.expectedAnswer,
              })),
        }
      : null;

    return {
      id: row.id,
      position: row.position,
      questionType:
        row.questionType as ProgressJson["questions"][number]["questionType"],
      promptText: row.promptText,
      promptImageUrl: row.promptImageUrl,
      options: options.map((option) => ({
        id: option.id,
        label: option.label,
        position: option.position,
      })),
      answerSlots: slots.map((slot) => ({
        id: slot.id,
        slotIndex: slot.slotIndex,
        slotLabel: slot.slotLabel,
        answerFormat:
          slot.answerFormat as ProgressJson["questions"][number]["answerSlots"][number]["answerFormat"],
        fieldSize:
          slot.fieldSize as ProgressJson["questions"][number]["answerSlots"][number]["fieldSize"],
      })),
      answer,
    };
  });

  return {
    worksheetId,
    title,
    status: (submission?.status ?? null) as ProgressJson["status"],
    correctCount: questionRows.filter(
      (row) => submissionByQuestion.get(row.id)?.isCorrect === true,
    ).length,
    answeredCount: questionRows.filter((row) =>
      submissionByQuestion.has(row.id),
    ).length,
    questionCount: questionRows.length,
    earnedBadges: badgeRows.map((row) => ({
      id: row.id,
      badgeId: row.badgeId,
      title: row.title,
      url: row.url,
      earnedAt: row.earnedAt.toISOString(),
    })),
    questions,
  };
}

const getProgressRoute = createRoute({
  method: "get",
  path: "/worksheets/{worksheetId}/progress",
  tags: ["worksheets"],
  summary: "Return the learner progress view of one worksheet",
  description:
    "Returns the questions in position order, the answers and grades " +
    "of the authenticated user, the running tally, and the earned " +
    "badges of the learner submission.",
  security,
  request: { params: WorksheetIdParamsSchema },
  responses: {
    200: {
      description: "The learner progress view.",
      content: { "application/json": { schema: ProgressSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown or soft-deleted.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

submissions.openapi(getProgressRoute, async (c) => {
  const { worksheetId } = c.req.valid("param");
  const db = c.get("db");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  return c.json(
    await loadProgressView(
      db,
      worksheetId,
      worksheetRow.title,
      c.get("userId"),
    ),
    200,
  );
});

// Throw 409. Used when the submission is no longer in progress.
const submissionNotInProgress = () =>
  httpError(409, "Submission is not in_progress");

// Throw 409. Used when the question already holds an answer row.
const questionAlreadyAnswered = () =>
  httpError(409, "Question already answered");

// Detect a duplicate answer from the unique pair index. D1 wraps the
// error, so the check follows the cause chain.
function isDuplicateAnswer(error: unknown): boolean {
  let current: unknown = error;
  while (current instanceof Error) {
    if (
      current.message.includes("UNIQUE constraint failed") &&
      current.message.includes("question_submission.worksheet_submission_id")
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

// Throw 400. Used when a body key does not match the question type.
const wrongKeys = () =>
  httpError(400, "Wrong answer keys for the question type");

// Validate one choice answer against its question. Every option id
// must belong to the question.
function validateOptionAnswer(
  optionIds: string[],
  knownIds: Set<string>,
  questionType: string,
) {
  if (new Set(optionIds).size !== optionIds.length) {
    throw httpError(400, "The answer holds a duplicate option id");
  }
  for (const optionId of optionIds) {
    if (!knownIds.has(optionId)) {
      throw httpError(400, "The answer holds a foreign option id");
    }
  }
  if (questionType === "single_choice" && optionIds.length !== 1) {
    throw httpError(400, "single_choice takes exactly one option");
  }
}

// Validate one text answer against its question. Every slot id must
// belong to the question.
function validateTextAnswer(
  answers: Array<{ slotId: string }>,
  knownIds: Set<string>,
) {
  const slotIds = answers.map((answer) => answer.slotId);
  if (new Set(slotIds).size !== slotIds.length) {
    throw httpError(400, "The answer holds a duplicate slot id");
  }
  for (const slotId of slotIds) {
    if (!knownIds.has(slotId)) {
      throw httpError(400, "The answer holds a foreign slot id");
    }
  }
}

// Is the given question type a choice type?
function isChoiceType(questionType: string) {
  return questionType === "single_choice" || questionType === "multiple_choice";
}

const startSubmissionRoute = createRoute({
  method: "post",
  path: "/worksheets/{worksheetId}/submissions",
  tags: ["submissions"],
  summary: "Start one submission of one worksheet",
  description:
    "Any authenticated user starts a submission and becomes its " +
    "learner. This includes the worksheet owner. One attempt per " +
    "worksheet: a repeated start returns the existing header with 200.",
  security,
  request: { params: WorksheetIdParamsSchema },
  responses: {
    200: {
      description: "The header already existed.",
      content: { "application/json": { schema: SubmissionHeaderSchema } },
    },
    201: {
      description: "The header was created.",
      content: { "application/json": { schema: SubmissionHeaderSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown or soft-deleted.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

submissions.openapi(startSubmissionRoute, async (c) => {
  if (c.get("isAdmin")) {
    throw httpError(403, "Forbidden");
  }
  const { worksheetId } = c.req.valid("param");
  const db = c.get("db");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  const { row, created } = await startSubmission(db, {
    worksheetId,
    userId: c.get("userId"),
  });
  return c.json(toHeaderJson(row), created ? 201 : 200);
});

const listSubmissionsRoute = createRoute({
  method: "get",
  path: "/worksheets/{worksheetId}/submissions",
  tags: ["submissions"],
  summary: "List the submissions of one worksheet",
  description:
    "The worksheet owner sees all submissions of the worksheet. Every " +
    "other user sees the own submissions only. One attempt per " +
    "worksheet, so one user holds at most one row. Each row holds the " +
    "submitter name.",
  security,
  request: {
    params: WorksheetIdParamsSchema,
    query: SubmissionListQuerySchema,
  },
  responses: {
    200: {
      description: "One page of submissions.",
      content: { "application/json": { schema: SubmissionListSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown or soft-deleted.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

submissions.openapi(listSubmissionsRoute, async (c) => {
  const { worksheetId } = c.req.valid("param");
  const { page, limit, order } = c.req.valid("query");
  const db = c.get("db");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  // The owner and an admin read every row. Every other user reads the
  // own rows.
  const readsAll =
    worksheetRow.userId === c.get("userId") || c.get("isAdmin");
  const forUserId = readsAll ? undefined : c.get("userId");
  const { rows, total } = await listSubmissionsByWorksheet(db, worksheetId, {
    forUserId,
    page,
    limit,
    order,
  });
  return c.json(
    {
      submissions: rows.map(({ submission, submitterName }) => ({
        ...toHeaderJson(submission),
        submitterName,
      })),
      page,
      limit,
      total,
    },
    200,
  );
});

const getSubmissionRoute = createRoute({
  method: "get",
  path: "/worksheets/{worksheetId}/submissions/{id}",
  tags: ["submissions"],
  summary: "Return the result view of one submission",
  description:
    "Readers are the learner and the worksheet owner. Every other " +
    "user gets 404. The view holds the header, the correct and " +
    "question counts, and " +
    "one row per visible question. The expected answers stay in the " +
    "questions endpoints.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(IdParamsSchema.shape),
  },
  responses: {
    200: {
      description: "The result view.",
      content: { "application/json": { schema: ResultViewSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found or submission not found. The submission " +
        "is unknown, foreign to the worksheet, or read by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

submissions.openapi(getSubmissionRoute, async (c) => {
  const { worksheetId, id } = c.req.valid("param");
  const db = c.get("db");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  const row = await findSubmissionById(db, id);
  // The submission must belong to the worksheet of the path. The
  // reader must be the learner, the worksheet owner, or an admin.
  if (
    !row ||
    row.worksheetId !== worksheetId ||
    (row.userId !== c.get("userId") &&
      worksheetRow.userId !== c.get("userId") &&
      !c.get("isAdmin"))
  ) {
    throw submissionNotFound();
  }

  return c.json(await loadResultView(db, worksheetId, row), 200);
});

const answerRoute = createRoute({
  method: "post",
  path: "/worksheets/{worksheetId}/questions/{questionId}/answer",
  tags: ["submissions"],
  summary: "Answer one question once and grade it",
  description:
    "The learner answers one active question. The API grades the " +
    "answer, stores it, and locks the question. A repeated answer " +
    "answers 409. The response holds the answered question, the " +
    "running tally, and the earned badges.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(
      SubmissionQuestionIdParamsSchema.shape,
    ),
    body: {
      required: true,
      content: { "application/json": { schema: SaveAnswerInputSchema } },
    },
  },
  responses: {
    201: {
      description: "The graded answer, the running tally, and earned badges.",
      content: { "application/json": { schema: AnswerResponseSchema } },
    },
    400: {
      description:
        "The body fails validation, or the answer keys do not match the " +
        "question type.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description: "Worksheet not found or question not found.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    409: {
      description:
        "The question already holds an answer, or the submission is " +
        "not in progress.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

submissions.openapi(answerRoute, async (c) => {
  if (c.get("isAdmin")) {
    throw httpError(403, "Forbidden");
  }
  const input = c.req.valid("json");
  const { worksheetId, questionId } = c.req.valid("param");
  const db = c.get("db");
  const userId = c.get("userId");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  const questionRow = await findActiveQuestion(db, worksheetId, questionId);
  if (!questionRow) {
    throw questionNotFound();
  }

  // One attempt per worksheet. A closed header rejects every answer.
  const existingHeader = await findSubmissionByPair(db, worksheetId, userId);
  if (existingHeader) {
    if (existingHeader.status !== "in_progress") {
      throw submissionNotInProgress();
    }
    const existingAnswer = await findQuestionSubmissionByPair(
      db,
      existingHeader.id,
      questionId,
    );
    if (existingAnswer) {
      throw questionAlreadyAnswered();
    }
  }

  const isChoice = isChoiceType(questionRow.questionType);
  if (isChoice !== "optionIds" in input) {
    throw wrongKeys();
  }

  const optionIds = "optionIds" in input ? input.optionIds : [];
  const requestAnswers = "answers" in input ? input.answers : [];
  let gradedAnswers: Array<{
    slotId: string;
    answerText: string;
    isSlotCorrect: boolean | null;
  }> = [];
  let grade: ReturnType<typeof gradeQuestion>;

  if (isChoice) {
    const options = await listQuestionOptions(db, questionId);
    validateOptionAnswer(
      optionIds,
      new Set(options.map((option) => option.id)),
      questionRow.questionType,
    );
    grade = gradeQuestion({
      questionType: questionRow.questionType,
      correctOptionIds: options
        .filter((option) => option.isCorrect)
        .map((option) => option.id),
      selectedOptionIds: optionIds,
      slots: [],
      answers: [],
    });
  } else {
    const slots = await listQuestionAnswerSlots(db, questionId);
    validateTextAnswer(requestAnswers, new Set(slots.map((slot) => slot.id)));
    grade = gradeQuestion({
      questionType: questionRow.questionType,
      correctOptionIds: [],
      selectedOptionIds: [],
      slots: slots.map((slot) => ({
        id: slot.id,
        expectedAnswer: slot.expectedAnswer,
      })),
      answers: requestAnswers,
    });
    gradedAnswers = withSlotGrades(
      requestAnswers,
      new Map(
        grade.slotGrades.map((slotGrade) => [
          slotGrade.slotId,
          slotGrade.isSlotCorrect,
        ]),
      ),
    );
  }

  let awardId: string | null;
  try {
    ({ awardId } = await answerQuestion(db, {
      worksheetId,
      userId,
      questionId,
      optionIds: isChoice ? optionIds : [],
      answers: gradedAnswers,
      isCorrect: grade.isCorrect,
    }));
  } catch (error) {
    if (isDuplicateAnswer(error)) {
      throw questionAlreadyAnswered();
    }
    throw error;
  }

  const view = await loadProgressView(
    db,
    worksheetId,
    worksheetRow.title,
    userId,
  );
  const question = view.questions.find((row) => row.id === questionId);
  if (!question) {
    throw new Error("The answered question vanished from the progress view");
  }

  const award = awardId
    ? (view.earnedBadges.find((badge) => badge.id === awardId) ?? null)
    : null;

  return c.json(
    {
      question,
      progress: {
        correctCount: view.correctCount,
        answeredCount: view.answeredCount,
        questionCount: view.questionCount,
      },
      earnedBadges: view.earnedBadges,
      award,
    },
    201,
  );
});

export default submissions;
