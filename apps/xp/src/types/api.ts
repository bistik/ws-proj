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

export type TrackOutlineWorksheet = {
  id: string;
  title: string;
};

export type TrackOutlineUnit = {
  id: string;
  title: string;
  worksheets: TrackOutlineWorksheet[];
};

export type TrackOutline = {
  trackId: string;
  trackTitle: string;
  units: TrackOutlineUnit[];
};
