import { apiClient } from "@/api/client";
import { type TrackAssignmentList } from "@/types/api";

export const TrackAssignmentsApi = {
  getAll: () =>
    apiClient<TrackAssignmentList>(
      "/api/v1/tracks/assignments?page=1&limit=10&order=desc&isActive=true",
    ),
};
