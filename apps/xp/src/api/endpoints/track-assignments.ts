import { apiClient, ApiError } from "@/api/client";
import { LatestTrack, type TrackAssignmentList } from "@/types/api";

export const TrackAssignmentsApi = {
  getAll: () =>
    apiClient<TrackAssignmentList>(
      "/api/v1/tracks/assignments?page=1&limit=10&order=desc&isActive=true",
    ),
  getLatest: async () => {
    try {
      return await apiClient<LatestTrack>("/api/v1/tracks/assignments/latest");
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return null;
      }
      throw error;
    }
  },
};
