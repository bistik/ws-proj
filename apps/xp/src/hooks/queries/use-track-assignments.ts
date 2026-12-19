import { ApiError } from "@/api/client";
import { TrackAssignmentsApi } from "@/api/endpoints/track-assignments";
import { useQuery } from "@tanstack/react-query";

export function useTrackAssignments() {
  return useQuery({
    queryKey: ["track-assignments"],
    queryFn: TrackAssignmentsApi.getAll,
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
