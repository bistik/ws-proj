import { apiClient, ApiError } from "@/api/client";
import type {
  TrackAssignment,
  TrackAssignmentList,
  TrackOutline,
} from "@/types/api";

export const TrackAssignmentsApi = {
  getLatest: async () => {
    try {
      return await apiClient<TrackOutline>("/api/v1/tracks/assignments/latest");
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return null;
      }
      throw error;
    }
  },
  list: async () =>
    apiClient<TrackAssignmentList>(
      "/api/v1/tracks/assignments?limit=100&order=desc",
    ),
  selectTrack: async (assignmentId: string) =>
    apiClient<TrackAssignment>(`/api/v1/tracks/assignments/${assignmentId}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: true }),
    }),
};
