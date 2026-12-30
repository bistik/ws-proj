import { TrackAssignmentsApi } from "@/api/endpoints/track-assignments";
import { useMutation, useQueryClient } from "@tanstack/react-query";

export function useSelectTrackAssignment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (assignmentId: string) =>
      TrackAssignmentsApi.selectTrack(assignmentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["track-assignments"] });
    },
  });
}
