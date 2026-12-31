import { apiClient, ApiError } from "@/api/client";
import type {
  TrackAssignment,
  TrackAssignmentList,
  TrackOutline,
} from "@/types/api";

export const TRACK_ASSIGNMENTS_PAGE_SIZE = 100;

function listPage(page: number) {
  return apiClient<TrackAssignmentList>(
    `/api/v1/tracks/assignments?page=${page}&limit=${TRACK_ASSIGNMENTS_PAGE_SIZE}&order=desc`,
  );
}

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
  list: async () => {
    const first = await listPage(1);
    const assignments = [...first.assignments];
    let current = first;

    while (
      assignments.length < first.total &&
      current.assignments.length === TRACK_ASSIGNMENTS_PAGE_SIZE
    ) {
      current = await listPage(current.page + 1);
      if (current.assignments.length === 0) {
        break;
      }
      assignments.push(...current.assignments);
    }

    return { ...first, assignments };
  },
  selectTrack: async (assignmentId: string) =>
    apiClient<TrackAssignment>(`/api/v1/tracks/assignments/${assignmentId}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: true }),
    }),
  acceptTrack: async (assignmentId: string) =>
    apiClient<TrackAssignment>(`/api/v1/tracks/assignments/${assignmentId}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "accepted" }),
    }),
  declineTrack: async (assignmentId: string): Promise<void> =>
    apiClient<void>(`/api/v1/tracks/assignments/${assignmentId}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "declined" }),
    }),
};
