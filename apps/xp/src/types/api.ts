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

type LatestUnit = {
  id: string;
  title: string;
  worksheets: LatestWorksheet[];
};

type LatestWorksheet = {
  id: string;
  title: string;
};

export type LatestTrack = {
  trackId: string;
  trackTitle: string;
  units: LatestUnit[];
};
