/**
 * Zod schemas for version 1 of the learner progress endpoint.
 * The response holds the learner worksheet view in one request.
 */

import { z } from "@hono/zod-openapi";
import {
  AnswerFormatSchema,
  FieldSizeSchema,
  QuestionTypeSchema,
} from "./question";

// One choice option of the progress view.
export const ProgressOptionSchema = z
  .object({
    id: z
      .string()
      .openapi({ example: "0f1e2d3c-4b5a-4968-8776-65d4e3f2c1b0" }),
    label: z.string().openapi({ example: "4" }),
    position: z.number().int().min(1).openapi({ example: 2 }),
  })
  .openapi("ProgressOption");

// One text answer slot of the progress view.
export const ProgressAnswerSlotSchema = z
  .object({
    id: z
      .string()
      .openapi({ example: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d" }),
    slotIndex: z.number().int().min(1).openapi({ example: 1 }),
    slotLabel: z.string().nullable().openapi({ example: "Answer" }),
    answerFormat: AnswerFormatSchema.openapi({ example: "text" }),
    fieldSize: FieldSizeSchema.openapi({ example: "medium" }),
  })
  .openapi("ProgressAnswerSlot");

// One saved text answer row of an answered question.
export const ProgressAnswerRowSchema = z
  .object({
    slotId: z
      .string()
      .openapi({ example: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d" }),
    answerText: z.string().openapi({ example: "Paris" }),
    isSlotCorrect: z.boolean().nullable().openapi({ example: true }),
  })
  .openapi("ProgressAnswerRow");

// One expected answer row of an answered text question.
export const ProgressExpectedAnswerSchema = z
  .object({
    slotId: z
      .string()
      .openapi({ example: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d" }),
    expectedAnswer: z.string().nullable().openapi({ example: "Paris" }),
  })
  .openapi("ProgressExpectedAnswer");

// The answer of one answered question.
export const ProgressAnswerSchema = z
  .object({
    selectedOptionIds: z
      .array(z.string())
      .openapi({ example: ["0f1e2d3c-4b5a-4968-8776-65d4e3f2c1b0"] }),
    answers: z.array(ProgressAnswerRowSchema),
    isCorrect: z.boolean().nullable().openapi({ example: true }),
    scoreAwarded: z.number().nullable().openapi({ example: 1 }),
    correctOptionIds: z
      .array(z.string())
      .openapi({ example: ["0f1e2d3c-4b5a-4968-8776-65d4e3f2c1b0"] }),
    expectedAnswers: z.array(ProgressExpectedAnswerSchema),
  })
  .openapi("ProgressAnswer");

// One question of the progress view.
export const ProgressQuestionSchema = z
  .object({
    id: z
      .string()
      .openapi({ example: "c4d5e6f7-8a9b-4c3d-2e1f-0a9b8c7d6e5f" }),
    position: z.number().int().min(1).openapi({ example: 1 }),
    questionType: QuestionTypeSchema.openapi({ example: "single_choice" }),
    promptText: z.string().nullable().openapi({ example: "What is 2 + 2?" }),
    promptImageUrl: z.string().nullable().openapi({ example: null }),
    points: z.number().int().min(0).openapi({ example: 1 }),
    options: z.array(ProgressOptionSchema),
    answerSlots: z.array(ProgressAnswerSlotSchema),
    answer: ProgressAnswerSchema.nullable(),
  })
  .openapi("ProgressQuestion");

// One earned badge of the learner submission.
export const ProgressBadgeSchema = z
  .object({
    id: z
      .string()
      .openapi({ example: "e1f2a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b" }),
    badgeId: z
      .string()
      .openapi({ example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70" }),
    title: z.string().openapi({ example: "Gold star" }),
    url: z.string().openapi({ example: "https://example.com/badge.png" }),
    earnedAt: z
      .string()
      .openapi({ format: "date-time", example: "2026-12-20T10:00:00.000Z" }),
  })
  .openapi("ProgressBadge");

// The running tally of one learner on one worksheet.
export const ProgressTallySchema = z
  .object({
    totalScore: z.number().openapi({ example: 2 }),
    maxScore: z.number().openapi({ example: 5 }),
    correctCount: z.number().int().min(0).openapi({ example: 1 }),
    answeredCount: z.number().int().min(0).openapi({ example: 2 }),
    questionCount: z.number().int().min(0).openapi({ example: 3 }),
  })
  .openapi("ProgressTally");

// The learner progress body of one worksheet.
export const ProgressSchema = z
  .object({
    worksheetId: z
      .string()
      .openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
    title: z.string().openapi({ example: "Algebra 1" }),
    // The status of the learner submission. Null when no submission exists.
    status: z
      .enum(["in_progress", "submitted", "graded"])
      .nullable()
      .openapi({ example: "in_progress" }),
    totalScore: z.number().openapi({ example: 2 }),
    maxScore: z.number().openapi({ example: 5 }),
    correctCount: z.number().int().min(0).openapi({ example: 1 }),
    answeredCount: z.number().int().min(0).openapi({ example: 2 }),
    questionCount: z.number().int().min(0).openapi({ example: 3 }),
    earnedBadges: z.array(ProgressBadgeSchema),
    questions: z.array(ProgressQuestionSchema),
  })
  .openapi("Progress");

// Type of one progress response body.
export type ProgressJson = z.infer<typeof ProgressSchema>;
