import { ApiError } from "@/api/client";
import { TrackAssignmentsApi } from "@/api/endpoints/track-assignments";
import { useQuery } from "@tanstack/react-query";

export function useLatestTrackAssignment() {
  return useQuery({
    queryKey: ["track-assignments", "latest"],
    queryFn: TrackAssignmentsApi.getLatest,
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

export function useTrackAssignments() {
  return useQuery({
    queryKey: ["track-assignments", "list"],
    queryFn: TrackAssignmentsApi.list,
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
