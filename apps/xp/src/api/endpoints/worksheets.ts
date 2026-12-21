import { apiClient } from "@/api/client";
import { WorksheetProgress } from "@/types/api";

export const WorksheetsApi = {
  getProgress: async (worksheetId: string) =>
    apiClient<WorksheetProgress>(`/api/v1/worksheets/${worksheetId}/progress`),
};
