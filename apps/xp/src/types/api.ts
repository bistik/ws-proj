export type TrackAssignment = {
  id: string;
  userId: string;
  trackId: string;
  isActive: boolean;
  trackTitle: string;
  createdAt: string;
  updatedAt: string;
};

export type TrackAssignmentList = {
  assignments: TrackAssignment[];
  page: number;
  limit: number;
  total: number;
};
