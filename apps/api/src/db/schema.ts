import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * Better Auth core tables.
 * Field names follow the Better Auth conventions:
 * https://www.better-auth.com/docs/concepts/database
 */

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .notNull()
    .default(false),
  image: text("image"),
  role: text("role").notNull().default("user"),
  banned: integer("banned", { mode: "boolean" }).notNull().default(false),
  banReason: text("ban_reason"),
  banExpires: integer("ban_expires", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

// Stores email/password credentials and Google OAuth account links.
export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp",
    }),
    scope: text("scope"),
    // Password hash. Set only for the "credential" provider.
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    index("account_user_id_idx").on(table.userId),
    index("account_provider_account_idx").on(
      table.providerId,
      table.accountId,
    ),
  ],
);

// A badge is a shared award that a learner can earn. created_by records
// the creator and does not control access. A null deleted_at means the
// row is active.
export const badge = sqliteTable(
  "badge",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    // Public image URL of the badge. The API generates it from the R2 key.
    url: text("url").notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    deletedAt: integer("deleted_at", { mode: "timestamp" }),
  },
  (table) => [index("badge_created_at_idx").on(table.createdAt)],
);

// One earned badge instance of one learner. One row is one earn event.
// There is no count column: the count of a badge is COUNT(*) grouped by
// badge_id at read time. The badge delete is soft, so these rows
// survive it.
export const badgeEarning = sqliteTable(
  "badge_earning",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    badgeId: text("badge_id")
      .notNull()
      .references(() => badge.id),
    // Null means the badge was awarded without a worksheet completion.
    worksheetSubmissionId: text("worksheet_submission_id").references(
      () => worksheetSubmission.id,
      { onDelete: "set null" },
    ),
    earnedAt: integer("earned_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    // The grouped count reads by user and badge.
    index("badge_earning_user_id_badge_id_idx").on(table.userId, table.badgeId),
    // The history list reads by user and earn time.
    index("badge_earning_user_id_earned_at_idx").on(table.userId, table.earnedAt),
    // At most one earn per submission. Null submission ids stay allowed.
    uniqueIndex("badge_earning_worksheet_submission_id_unique")
      .on(table.worksheetSubmissionId)
      .where(sql`${table.worksheetSubmissionId} is not null`),
  ],
);

// A track is an ordered list of units, like a table of contents. The
// homepage of the mobile app shows the primary track. A null deleted_at
// means the row is active.
export const track = sqliteTable(
  "track",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    isPrimary: integer("is_primary", { mode: "boolean" })
      .notNull()
      .default(false),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    deletedAt: integer("deleted_at", { mode: "timestamp" }),
  },
  (table) => [
    index("track_user_id_created_at_idx").on(table.userId, table.createdAt),
    // Only one active primary track per user. The partial index
    // ignores soft-deleted rows.
    uniqueIndex("track_user_id_is_primary_active_unique")
      .on(table.userId)
      .where(sql`${table.isPrimary} = 1 and ${table.deletedAt} is null`),
  ],
);

// One assignment of a track to a learner. A row with accepted_at null
// is pending. An accepted non-deleted row is an available track. Only
// one assignment of a learner is current.
export const trackAssignment = sqliteTable(
  "track_assignment",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    trackId: text("track_id")
      .notNull()
      .references(() => track.id, { onDelete: "cascade" }),
    isActive: integer("is_active", { mode: "boolean" })
      .notNull()
      .default(false),
    acceptedAt: integer("accepted_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    deletedAt: integer("deleted_at", { mode: "timestamp" }),
  },
  (table) => [
    index("track_assignment_user_id_created_at_idx").on(
      table.userId,
      table.createdAt,
    ),
    index("track_assignment_track_id_idx").on(table.trackId),
    // One active row per learner and track. A soft-deleted row does
    // not block a new assignment of the same track.
    uniqueIndex("track_assignment_user_id_track_id_active_unique")
      .on(table.userId, table.trackId)
      .where(sql`${table.deletedAt} is null`),
    // At most one current assignment per learner.
    uniqueIndex("track_assignment_user_id_is_active_unique")
      .on(table.userId)
      .where(sql`${table.isActive} = 1 and ${table.deletedAt} is null`),
  ],
);

// A unit groups worksheets of the same type. A null deleted_at means
// the row is active.
export const unit = sqliteTable(
  "unit",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Optional link to a track. Null means the unit belongs to no
    // track. The track delete detaches the units.
    trackId: text("track_id").references(() => track.id, {
      onDelete: "set null",
    }),
    // Order of the unit inside its track, like question.position.
    trackPosition: integer("track_position"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    deletedAt: integer("deleted_at", { mode: "timestamp" }),
  },
  (table) => [
    index("unit_user_id_created_at_idx").on(table.userId, table.createdAt),
    index("unit_track_id_idx").on(table.trackId),
  ],
);

// A worksheet belongs to one user. A null deleted_at means the row is active.
// is_published is the lock switch for the question set: while it is true,
// the API rejects question mutations of the worksheet.
export const worksheet = sqliteTable(
  "worksheet",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    isPublished: integer("is_published", { mode: "boolean" })
      .notNull()
      .default(false),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Optional link to a unit. Null means the worksheet belongs to no
    // unit. The unit delete detaches the active worksheets.
    unitId: text("unit_id").references(() => unit.id, { onDelete: "set null" }),
    // Rank inside the parent unit. Null when unit_id is null.
    position: integer("position"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    deletedAt: integer("deleted_at", { mode: "timestamp" }),
  },
  (table) => [
    index("worksheet_user_id_created_at_idx").on(table.userId, table.createdAt),
    index("worksheet_unit_id_idx").on(table.unitId),
    // Active unit worksheets keep unique positions.
    uniqueIndex("worksheet_unit_id_position_active_unique")
      .on(table.unitId, table.position)
      .where(
        sql`${table.unitId} is not null and ${table.deletedAt} is null`,
      ),
  ],
);

// The shared worksheet reward badge setting. NULL `worksheet_id` is the
// global setting. A value is a worksheet override. The global row has
// id 'default'. The three badge ids must be pairwise different.
export const badgeSetting = sqliteTable(
  "badge_setting",
  {
    id: text("id").primaryKey(),
    worksheetId: text("worksheet_id").references(() => worksheet.id, {
      onDelete: "cascade",
    }),
    completionBadgeId: text("completion_badge_id")
      .notNull()
      .references(() => badge.id),
    silverBadgeId: text("silver_badge_id")
      .notNull()
      .references(() => badge.id),
    goldBadgeId: text("gold_badge_id")
      .notNull()
      .references(() => badge.id),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    // One override per worksheet. SQLite unique indexes allow many
    // NULL values, so this index does not limit the global rows.
    uniqueIndex("badge_setting_worksheet_id_unique").on(table.worksheetId),
    // At most one global row.
    uniqueIndex("badge_setting_global_unique")
      .on(sql`(1)`)
      .where(sql`${table.worksheetId} is null`),
    // The global row uses id 'default'. An override uses another id.
    check(
      "badge_setting_id_worksheet_check",
      sql`(${table.id} = 'default') = (${table.worksheetId} is null)`,
    ),
    // A worksheet cannot pick the same badge for two roles.
    check(
      "badge_setting_badge_ids_check",
      sql`${table.completionBadgeId} <> ${table.silverBadgeId} and ${table.completionBadgeId} <> ${table.goldBadgeId} and ${table.silverBadgeId} <> ${table.goldBadgeId}`,
    ),
  ],
);

// A question belongs to one worksheet. A null deleted_at means the row is
// active. question_type is one of: short_text, multi_text, single_choice,
// multiple_choice.
export const question = sqliteTable(
  "question",
  {
    id: text("id").primaryKey(),
    worksheetId: text("worksheet_id")
      .notNull()
      .references(() => worksheet.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    questionType: text("question_type").notNull(),
    promptText: text("prompt_text"),
    promptImageUrl: text("prompt_image_url"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    deletedAt: integer("deleted_at", { mode: "timestamp" }),
  },
  (table) => [
    index("question_worksheet_id_position_idx").on(
      table.worksheetId,
      table.position,
    ),
    // Two active questions of one worksheet cannot share a position.
    // The partial index ignores soft-deleted rows, so a new question
    // can reuse the position of a soft-deleted one.
    uniqueIndex("question_worksheet_id_position_active_unique")
      .on(table.worksheetId, table.position)
      .where(sql`${table.deletedAt} is null`),
  ],
);

// An option of a choice question. is_correct allows exactly one true row
// for single_choice and one or more true rows for multiple_choice.
export const questionOption = sqliteTable(
  "question_option",
  {
    id: text("id").primaryKey(),
    questionId: text("question_id")
      .notNull()
      .references(() => question.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    position: integer("position").notNull(),
    isCorrect: integer("is_correct", { mode: "boolean" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    deletedAt: integer("deleted_at", { mode: "timestamp" }),
  },
  (table) => [index("question_options_question_id_idx").on(table.questionId)],
);

// An answer slot of a text question. slot_index maps to one text field in
// the UI. expected_answer is the grading reference.
export const questionAnswerSlot = sqliteTable(
  "question_answer_slot",
  {
    id: text("id").primaryKey(),
    questionId: text("question_id")
      .notNull()
      .references(() => question.id, { onDelete: "cascade" }),
    slotIndex: integer("slot_index").notNull(),
    slotLabel: text("slot_label"),
    expectedAnswer: text("expected_answer"),
    answerFormat: text("answer_format").notNull().default("text"),
    fieldSize: text("field_size").notNull().default("medium"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    index("question_answer_slots_question_id_idx").on(table.questionId),
  ],
);

// A worksheet submission header. One row per learner per worksheet.
// status is one of: in_progress, submitted, graded. There is no
// stored total: the views count correct answers at read time.
export const worksheetSubmission = sqliteTable(
  "worksheet_submission",
  {
    id: text("id").primaryKey(),
    worksheetId: text("worksheet_id")
      .notNull()
      .references(() => worksheet.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    // Null until the learner submits the whole worksheet.
    submittedAt: integer("submitted_at", { mode: "timestamp" }),
    // Null until the grading is complete.
    gradedAt: integer("graded_at", { mode: "timestamp" }),
  },
  (table) => [
    // One attempt per worksheet. The unique pair also indexes the
    // worksheet_id foreign key with its leftmost column.
    unique("worksheet_submissions_worksheet_id_user_id_unique").on(
      table.worksheetId,
      table.userId,
    ),
    // The list of own submissions. Also indexes the user_id foreign
    // key.
    index("worksheet_submissions_user_id_created_at_idx").on(
      table.userId,
      table.createdAt,
    ),
    // The status has more writers than the question tables: learner,
    // auto-grader, manual grader. The database checks the value.
    check(
      "worksheet_submissions_status_check",
      sql`${table.status} in ('in_progress', 'submitted', 'graded')`,
    ),
  ],
);

// One answered question of one worksheet submission. The row is
// created when the learner submits that question. The learner is read
// through the header, so there is no user_id column. The grading
// columns stay null until the grading sets them.
export const questionSubmission = sqliteTable(
  "question_submission",
  {
    id: text("id").primaryKey(),
    worksheetSubmissionId: text("worksheet_submission_id")
      .notNull()
      .references(() => worksheetSubmission.id, { onDelete: "cascade" }),
    questionId: text("question_id")
      .notNull()
      .references(() => question.id, { onDelete: "cascade" }),
    // Null until graded. For multiple_choice: the selected set equals
    // the correct set. All-or-nothing for every question type.
    isCorrect: integer("is_correct", { mode: "boolean" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    // A learner submits one question once per attempt. The unique
    // pair also indexes the worksheet_submission_id foreign key with
    // its leftmost column.
    unique("question_submissions_worksheet_submission_id_question_id_unique").on(
      table.worksheetSubmissionId,
      table.questionId,
    ),
    // The completion query reads this table by question_id.
    index("question_submissions_question_id_idx").on(table.questionId),
  ],
);

// One selected option of a choice question submission.
export const questionSubmissionOption = sqliteTable(
  "question_submission_option",
  {
    id: text("id").primaryKey(),
    questionSubmissionId: text("question_submission_id")
      .notNull()
      .references(() => questionSubmission.id, { onDelete: "cascade" }),
    questionOptionId: text("question_option_id")
      .notNull()
      .references(() => questionOption.id, { onDelete: "cascade" }),
  },
  (table) => [
    // The unique pair also indexes the question_submission_id
    // foreign key with its leftmost column.
    unique(
      "question_submission_options_question_submission_id_question_option_id_unique",
    ).on(table.questionSubmissionId, table.questionOptionId),
    index("question_submission_options_question_option_id_idx").on(
      table.questionOptionId,
    ),
  ],
);

// One text answer of one answer slot. A missing row means the learner
// did not answer that slot.
export const questionSubmissionAnswer = sqliteTable(
  "question_submission_answer",
  {
    id: text("id").primaryKey(),
    questionSubmissionId: text("question_submission_id")
      .notNull()
      .references(() => questionSubmission.id, { onDelete: "cascade" }),
    questionAnswerSlotId: text("question_answer_slot_id")
      .notNull()
      .references(() => questionAnswerSlot.id, { onDelete: "cascade" }),
    answerText: text("answer_text").notNull(),
    // Null until graded.
    isSlotCorrect: integer("is_slot_correct", { mode: "boolean" }),
  },
  (table) => [
    // The unique pair also indexes the question_submission_id
    // foreign key with its leftmost column.
    unique(
      "question_submission_answers_question_submission_id_question_answer_slot_id_unique",
    ).on(table.questionSubmissionId, table.questionAnswerSlotId),
    index("question_submission_answers_question_answer_slot_id_idx").on(
      table.questionAnswerSlotId,
    ),
  ],
);

// One row per LLM call attempt. Failed attempts keep result_question_id
// null. The prompt and raw output are not stored.
export const llmCall = sqliteTable(
  "llm_call",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    worksheetId: text("worksheet_id")
      .notNull()
      .references(() => worksheet.id, { onDelete: "cascade" }),
    sourceQuestionId: text("source_question_id")
      .notNull()
      .references(() => question.id, { onDelete: "cascade" }),
    resultQuestionId: text("result_question_id").references(() => question.id, {
      onDelete: "set null",
    }),
    model: text("model").notNull(),
    status: text("status").notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    durationMs: integer("duration_ms"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    index("llm_call_source_question_id_idx").on(table.sourceQuestionId),
    index("llm_call_user_id_created_at_idx").on(table.userId, table.createdAt),
  ],
);

// One follow request or accepted mutual follow between two users. A
// null accepted_at means pending. The pair is unordered: a unique
// expression index blocks rows in both directions. A decline, cancel,
// or unfollow deletes the row.
export const follow = sqliteTable(
  "follow",
  {
    id: text("id").primaryKey(),
    requesterId: text("requester_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    addresseeId: text("addressee_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    acceptedAt: integer("accepted_at", { mode: "timestamp" }),
  },
  (table) => [
    // One row per unordered pair, whatever the direction.
    uniqueIndex("follow_pair_unique").on(
      sql`min(${table.requesterId}, ${table.addresseeId})`,
      sql`max(${table.requesterId}, ${table.addresseeId})`,
    ),
    // Incoming pending requests and accepted pairs of an addressee.
    index("follow_addressee_id_accepted_at_idx").on(
      table.addresseeId,
      table.acceptedAt,
    ),
    // Outgoing pending requests and accepted pairs of a requester.
    index("follow_requester_id_accepted_at_idx").on(
      table.requesterId,
      table.acceptedAt,
    ),
    check(
      "follow_no_self_check",
      sql`${table.requesterId} <> ${table.addresseeId}`,
    ),
  ],
);

// One in-app notification of one recipient. entity_id points to the
// follow or track_assignment row of the notification.
export const notification = sqliteTable(
  "notification",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    entityId: text("entity_id").notNull(),
    readAt: integer("read_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    index("notification_user_id_created_at_idx").on(
      table.userId,
      table.createdAt,
    ),
    check(
      "notification_type_check",
      sql`${table.type} in ('follow_request', 'track_share_request', 'follow_request_accepted', 'follow_request_declined', 'track_share_request_accepted', 'track_share_request_declined')`,
    ),
  ],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);
