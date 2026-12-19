import { TrackAssignmentsApi } from "@/api/endpoints/track-assignments";
import { useQuery } from "@tanstack/react-query";

export function useTrackAssignments() {
  return useQuery({
    queryKey: ["track-assignments"],
    queryFn: TrackAssignmentsApi.getAll,
  });
}
