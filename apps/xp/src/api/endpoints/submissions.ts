import { AnswerResponse } from "@/types/api";
import { apiClient, ApiError } from "@/api/client";

export const SubmissionsApi = {
  answerQuestion: async (
    worksheetId: string,
    questionId: string,
    body:
      | { optionIds: string[] }
      | { answers: { slotId: string; answerText: string }[] },
  ) =>
    apiClient<AnswerResponse>(
      `/api/v1/worksheets/${worksheetId}/questions/${questionId}/answer`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
};
