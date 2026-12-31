import { TrackAssignmentsApi } from "@/api/endpoints/track-assignments";
import { useMutation, useQueryClient } from "@tanstack/react-query";

export function useAcceptTrackAssignment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (assignmentId: string) =>
      TrackAssignmentsApi.acceptTrack(assignmentId),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["track-assignments"] });
    },
  });
}
