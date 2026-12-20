import { apiClient, ApiError } from "@/api/client";
import type { TrackOutline } from "@/types/api";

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
};
