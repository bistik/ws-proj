/**
 * Version 1 of the submissions REST endpoints.
 * One learner holds one submission per worksheet: start, list, result
 * view, per-question save, and final submit with auto-grading.
 * Every route requires a Better Auth session.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { Db } from "../../db/db";
import {
  findSubmissionById,
  findSubmissionByPair,
  listOptionsOfQuestions,
  listProgressOptions,
  listProgressSlots,
  listQuestionsByIds,
  listQuestionSubmissions,
  listSlotsOfQuestions,
  listSubmissionAnswerRows,
  listSubmissionEarnedBadges,
  listSubmissionOptionRows,
  listSubmissionsByWorksheet,
  listViewQuestions,
  sumScoreAwarded,
  type QuestionOptionGradeRow,
  type QuestionSlotGradeRow,
  type SubmissionAnswerRow,
  type SubmissionOptionRow,
  type WorksheetSubmissionRow,
} from "../../db/submission/get-submission";
import {
  finalSubmit,
  saveQuestionAnswer,
  startSubmission,
  type FinalSubmitQuestion,
} from "../../db/submission/mutate-submission";
import {
  findActiveQuestion,
  listActiveQuestions,
  listQuestionAnswerSlots,
  listQuestionOptions,
} from "../../db/question/get-question";
import { findActiveWorksheetById } from "../../db/worksheet/get-worksheet";
import { httpError } from "../../http-error";
import type { Env } from "./session";
import { WorksheetIdParamsSchema } from "../../schemas/v1/question";
import { ErrorSchema, IdParamsSchema } from "../../schemas/v1/worksheet";
import {
  ResultViewSchema,
  SaveAnswerInputSchema,
  SubmissionHeaderSchema,
  SubmissionListQuerySchema,
  SubmissionListSchema,
  SubmissionQuestionIdParamsSchema,
  SubmitInputSchema,
  ViewQuestionSchema,
  type ResultViewJson,
  type SubmissionHeaderJson,
  type SubmissionStatus,
  type ViewQuestionJson,
} from "../../schemas/v1/submission";
import {
  ProgressSchema,
  type ProgressJson,
} from "../../schemas/v1/progress";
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

// Throw 400. Used when the header is not in progress anymore.
const notInProgress = () =>
  httpError(400, "The submission is not in progress anymore");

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
  const submissionIds = questionSubmissions.map(
    (submission) => submission.id,
  );

  const [optionRows, answerRows, questionRows, totalScore] =
    await Promise.all([
      listSubmissionOptionRows(db, submissionIds),
      listSubmissionAnswerRows(db, submissionIds),
      listViewQuestions(
        db,
        worksheetId,
        questionSubmissions.map((submission) => submission.questionId),
      ),
      sumScoreAwarded(db, row.id),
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
    questionSubmissions.map((submission) => [
      submission.questionId,
      submission,
    ] as const),
  );

  // A question appears when it is active or holds a submission row.
  const questions: ViewQuestionJson[] = questionRows.map((question) => {
    const submission = submissionByQuestion.get(question.id);
    const options = submission
      ? optionsBySubmission.get(submission.id) ?? []
      : [];
    const answers = submission
      ? answersBySubmission.get(submission.id) ?? []
      : [];
    return {
      questionId: question.id,
      position: question.position,
      questionType: question.questionType as ViewQuestionJson["questionType"],
      promptText: question.promptText,
      promptImageUrl: question.promptImageUrl,
      points: question.points,
      selectedOptionIds: options.map((option) => option.questionOptionId),
      answers: answers.map((answer) => ({
        slotId: answer.questionAnswerSlotId,
        answerText: answer.answerText,
        isSlotCorrect: answer.isSlotCorrect,
      })),
      scoreAwarded: submission?.scoreAwarded ?? null,
      isCorrect: submission?.isCorrect ?? null,
    };
  });

  return { ...toHeaderJson(row), totalScore, questions };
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
  const [questionRows, totalScore, badgeRows] = await Promise.all([
    listViewQuestions(db, worksheetId, answeredQuestionIds),
    submission ? sumScoreAwarded(db, submission.id) : Promise.resolve(null),
    submission
      ? listSubmissionEarnedBadges(db, userId, submission.id)
      : Promise.resolve([]),
  ]);

  // The options and slots are read once for every returned question.
  const allQuestionIds = questionRows.map((row) => row.id);
  const [allOptionRows, allSlotRows, selectedOptionRows, answerRows] =
    await Promise.all([
      listProgressOptions(db, allQuestionIds),
      listProgressSlots(db, allQuestionIds),
      listSubmissionOptionRows(db, submissionIds),
      listSubmissionAnswerRows(db, submissionIds),
    ]);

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
          scoreAwarded: answerRow.scoreAwarded,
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
      questionType: row.questionType as ProgressJson["questions"][number]["questionType"],
      promptText: row.promptText,
      promptImageUrl: row.promptImageUrl,
      points: row.points,
      options: options.map((option) => ({
        id: option.id,
        label: option.label,
        position: option.position,
      })),
      answerSlots: slots.map((slot) => ({
        id: slot.id,
        slotIndex: slot.slotIndex,
        slotLabel: slot.slotLabel,
      })),
      answer,
    };
  });

  return {
    worksheetId,
    title,
    totalScore: totalScore ?? 0,
    maxScore: questionRows.reduce((sum, row) => sum + row.points, 0),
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
  tags: ["submissions"],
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
  return (
    questionType === "single_choice" || questionType === "multiple_choice"
  );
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
  request: { params: WorksheetIdParamsSchema, query: SubmissionListQuerySchema },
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

  // The owner reads every row. Every other user reads the own rows.
  const forUserId =
    worksheetRow.userId === c.get("userId") ? undefined : c.get("userId");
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
    "user gets 404. The view holds the header, the total score, and " +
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
  // reader must be the learner or the worksheet owner.
  if (
    !row ||
    row.worksheetId !== worksheetId ||
    (row.userId !== c.get("userId") && worksheetRow.userId !== c.get("userId"))
  ) {
    throw submissionNotFound();
  }

  return c.json(await loadResultView(db, worksheetId, row), 200);
});

const saveAnswerRoute = createRoute({
  method: "post",
  path: "/worksheets/{worksheetId}/submissions/{id}/questions/{questionId}",
  tags: ["submissions"],
  summary: "Save the answer of one question",
  description:
    "The learner only. A repeated save replaces the old answer rows. " +
    "The save writes no grades and engages the points lock of the " +
    "question.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(IdParamsSchema.shape).extend(
      SubmissionQuestionIdParamsSchema.shape,
    ),
    body: {
      required: true,
      content: { "application/json": { schema: SaveAnswerInputSchema } },
    },
  },
  responses: {
    200: {
      description: "The saved answer. The grades stay null.",
      content: { "application/json": { schema: ViewQuestionSchema } },
    },
    400: {
      description:
        "The body fails validation, the submission is not in " +
        "progress, or the answer keys do not match the question type.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found, submission not found, or question not " +
        "found.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

submissions.openapi(saveAnswerRoute, async (c) => {
  const input = c.req.valid("json");
  const { worksheetId, id, questionId } = c.req.valid("param");
  const db = c.get("db");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  // Only the learner saves answers. The worksheet owner is another
  // user here.
  const submissionRow = await findSubmissionById(db, id);
  if (
    !submissionRow ||
    submissionRow.worksheetId !== worksheetId ||
    submissionRow.userId !== c.get("userId")
  ) {
    throw submissionNotFound();
  }

  const questionRow = await findActiveQuestion(db, worksheetId, questionId);
  if (!questionRow) {
    throw questionNotFound();
  }

  // The answers freeze after the final submit.
  if (submissionRow.status !== "in_progress") {
    throw notInProgress();
  }

  const isChoice = isChoiceType(questionRow.questionType);
  if (isChoice !== ("optionIds" in input)) {
    throw wrongKeys();
  }

  const optionIds: string[] = "optionIds" in input ? input.optionIds : [];
  const answers = "answers" in input ? input.answers : [];

  // The response holds the request input in the order of the result
  // view: options by position, answers by slot index.
  let selectedOptionIds: string[] = [];
  let viewAnswers: Array<{
    slotId: string;
    answerText: string;
    isSlotCorrect: null;
  }> = [];

  if (isChoice) {
    const options = await listQuestionOptions(db, questionId);
    validateOptionAnswer(
      optionIds,
      new Set(options.map((option) => option.id)),
      questionRow.questionType,
    );
    const selected = new Set(optionIds);
    selectedOptionIds = options
      .filter((option) => selected.has(option.id))
      .map((option) => option.id);
  } else {
    const slots = await listQuestionAnswerSlots(db, questionId);
    validateTextAnswer(
      answers,
      new Set(slots.map((slot) => slot.id)),
    );
    const answerBySlot = new Map(
      answers.map((answer) => [answer.slotId, answer] as const),
    );
    viewAnswers = slots
      .filter((slot) => answerBySlot.has(slot.id))
      .map((slot) => ({
        ...answerBySlot.get(slot.id)!,
        isSlotCorrect: null,
      }));
  }

  await saveQuestionAnswer(db, {
    submissionId: submissionRow.id,
    questionId,
    optionIds,
    answers,
  });

  // The response echoes the request input. The values match the
  // written rows, and the save sets no grades.
  return c.json(
    {
      questionId: questionRow.id,
      position: questionRow.position,
      questionType:
        questionRow.questionType as ViewQuestionJson["questionType"],
      promptText: questionRow.promptText,
      promptImageUrl: questionRow.promptImageUrl,
      points: questionRow.points,
      selectedOptionIds,
      answers: viewAnswers,
      scoreAwarded: null,
      isCorrect: null,
    },
    200,
  );
});

const submitRoute = createRoute({
  method: "post",
  path: "/worksheets/{worksheetId}/submissions/{id}/submit",
  tags: ["submissions"],
  summary: "Submit the whole worksheet",
  description:
    "The learner only. Writes the answers of the array, keeps the " +
    "saved rows of the omitted questions, grades every question " +
    "submission, and sets the status. All in one D1 batch. A repeated " +
    "final submit answers with 400.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(IdParamsSchema.shape),
    body: {
      required: true,
      content: { "application/json": { schema: SubmitInputSchema } },
    },
  },
  responses: {
    200: {
      description: "The result view after the submit.",
      content: { "application/json": { schema: ResultViewSchema } },
    },
    400: {
      description:
        "The body fails validation, the submission is not in " +
        "progress, or an entry is invalid.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description: "Worksheet not found or submission not found.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

submissions.openapi(submitRoute, async (c) => {
  const { questions: entries } = c.req.valid("json");
  const { worksheetId, id } = c.req.valid("param");
  const db = c.get("db");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  // Only the learner submits. The submission must belong to the
  // worksheet of the path.
  const submissionRow = await findSubmissionById(db, id);
  if (
    !submissionRow ||
    submissionRow.worksheetId !== worksheetId ||
    submissionRow.userId !== c.get("userId")
  ) {
    throw submissionNotFound();
  }

  // One attempt per worksheet.
  if (submissionRow.status !== "in_progress") {
    throw notInProgress();
  }

  // Validate every entry before the first write. A rejected submit
  // leaves the submission open.
  const activeQuestions = await listActiveQuestions(db, worksheetId);
  const activeById = new Map(
    activeQuestions.map((question) => [question.id, question] as const),
  );

  const entryQuestionIds = entries.map((entry) => entry.questionId);

  // The saved rows outside the array keep their answers.
  const existingSubmissions = await listQuestionSubmissions(
    db,
    submissionRow.id,
  );
  const keptSubmissions = existingSubmissions.filter(
    (row) => !entryQuestionIds.includes(row.questionId),
  );
  const keptQuestionIds = keptSubmissions.map((row) => row.questionId);

  const gradingQuestionIds = [...entryQuestionIds, ...keptQuestionIds];
  const [optionRows, slotRows, keptQuestionRows] = await Promise.all([
    listOptionsOfQuestions(db, gradingQuestionIds),
    listSlotsOfQuestions(db, gradingQuestionIds),
    listQuestionsByIds(db, keptQuestionIds),
  ]);
  const optionsByQuestion = groupBy(
    optionRows,
    (row: QuestionOptionGradeRow) => row.questionId,
  );
  const slotsByQuestion = groupBy(
    slotRows,
    (row: QuestionSlotGradeRow) => row.questionId,
  );
  const keptQuestionById = new Map(
    keptQuestionRows.map((question) => [question.id, question] as const),
  );

  for (const entry of entries) {
    const question = activeById.get(entry.questionId);
    // A foreign, soft-deleted, or unknown question id answers 400.
    if (!question) {
      throw httpError(400, "The submit array holds a foreign question id");
    }
    const isChoice = isChoiceType(question.questionType);
    if (isChoice !== ("optionIds" in entry)) {
      throw wrongKeys();
    }
    if ("optionIds" in entry) {
      validateOptionAnswer(
        entry.optionIds,
        new Set(
          (optionsByQuestion.get(question.id) ?? []).map(
            (option) => option.optionId,
          ),
        ),
        question.questionType,
      );
    } else {
      validateTextAnswer(
        entry.answers,
        new Set(
          (slotsByQuestion.get(question.id) ?? []).map((slot) => slot.slotId),
        ),
      );
    }
  }

  // The detail rows of the kept submissions.
  const keptSubmissionIds = keptSubmissions.map((row) => row.id);
  const [keptOptionRows, keptAnswerRows] = await Promise.all([
    listSubmissionOptionRows(db, keptSubmissionIds),
    listSubmissionAnswerRows(db, keptSubmissionIds),
  ]);
  const keptOptionsBySubmission = groupBy(
    keptOptionRows,
    (row: SubmissionOptionRow) => row.questionSubmissionId,
  );
  const keptAnswersBySubmission = groupBy(
    keptAnswerRows,
    (row: SubmissionAnswerRow) => row.questionSubmissionId,
  );

  // Grade every question submission of the header. The final grade
  // set holds the array entries and the kept saved rows.
  const graded: FinalSubmitQuestion[] = [];

  for (const entry of entries) {
    const question = activeById.get(entry.questionId)!;
    const optionIds: string[] = "optionIds" in entry ? entry.optionIds : [];
    const answers = "answers" in entry ? entry.answers : [];
    const grade = gradeQuestion({
      questionType: question.questionType,
      points: question.points,
      correctOptionIds: (optionsByQuestion.get(question.id) ?? [])
        .filter((option) => option.isCorrect)
        .map((option) => option.optionId),
      selectedOptionIds: optionIds,
      slots: (slotsByQuestion.get(question.id) ?? []).map((slot) => ({
        id: slot.slotId,
        expectedAnswer: slot.expectedAnswer,
      })),
      answers,
    });
    graded.push({
      questionId: question.id,
      scoreAwarded: grade.scoreAwarded,
      isCorrect: grade.isCorrect,
      optionIds,
      answers: withSlotGrades(
        answers,
        new Map(grade.slotGrades.map((sg) => [sg.slotId, sg.isSlotCorrect])),
      ),
    });
  }

  for (const kept of keptSubmissions) {
    // The question row always exists: it owns the submission row.
    const question = keptQuestionById.get(kept.questionId);
    if (!question) {
      continue;
    }
    const optionRows = keptOptionsBySubmission.get(kept.id) ?? [];
    const options = optionRows.map((row) => row.questionOptionId);
    const answers =
      keptAnswersBySubmission.get(kept.id)?.map((row) => ({
        slotId: row.questionAnswerSlotId,
        answerText: row.answerText,
      })) ?? [];
    const grade = gradeQuestion({
      questionType: question.questionType,
      points: question.points,
      correctOptionIds: (optionsByQuestion.get(question.id) ?? [])
        .filter((option) => option.isCorrect)
        .map((option) => option.optionId),
      selectedOptionIds: options,
      slots: (slotsByQuestion.get(question.id) ?? []).map((slot) => ({
        id: slot.slotId,
        expectedAnswer: slot.expectedAnswer,
      })),
      answers,
    });
    graded.push({
      questionId: question.id,
      scoreAwarded: grade.scoreAwarded,
      isCorrect: grade.isCorrect,
      optionIds: options,
      answers: withSlotGrades(
        answers,
        new Map(grade.slotGrades.map((sg) => [sg.slotId, sg.isSlotCorrect])),
      ),
    });
  }

  // One null score leaves the grading incomplete.
  const status = graded.some((question) => question.scoreAwarded === null)
    ? "submitted"
    : "graded";

  const updatedRow = await finalSubmit(db, {
    submissionId: submissionRow.id,
    status,
    existingSubmissionIds: existingSubmissions.map((row) => row.id),
    questions: graded,
  });

  // The guard inside the batch found no in_progress row: another
  // submit closed the attempt first.
  if (!updatedRow) {
    throw notInProgress();
  }

  return c.json(await loadResultView(db, worksheetId, updatedRow), 200);
});

export default submissions;
