import { apiClient, ApiError } from "@/api/client";
import { AnswerResponse, WorksheetProgress } from "@/types/api";

export const WorksheetsApi = {
  getProgress: async (worksheetId: string) =>
    apiClient<WorksheetProgress>(`/api/v1/worksheets/${worksheetId}/progress`),
};
