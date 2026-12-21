import { ApiError } from "@/api/client";
import { WorksheetsApi } from "@/api/endpoints/worksheets";
import { useQuery } from "@tanstack/react-query";

export function useWorksheetProgress(worksheetId: string) {
  return useQuery({
    queryKey: ["worksheets", worksheetId, "progress"],
    queryFn: () => WorksheetsApi.getProgress(worksheetId),
    retry: (failureCount, error) => {
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500
      ) {
        return false;
      }
      return failureCount < 3;
    },
  });
}
