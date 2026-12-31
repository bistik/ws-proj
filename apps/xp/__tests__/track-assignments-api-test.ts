import {
  TRACK_ASSIGNMENTS_PAGE_SIZE,
  TrackAssignmentsApi,
} from "@/api/endpoints/track-assignments";
import type { TrackAssignment, TrackAssignmentList } from "@/types/api";

const mockApiClient = jest.fn();

jest.mock("@/api/client", () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
  ApiError: class ApiError extends Error {
    status: number;

    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

function makeAssignment(index: number): TrackAssignment {
  return {
    id: `assignment-${index}`,
    userId: "user-1",
    trackId: `track-${index}`,
    isActive: index === 1,
    status: "accepted",
    acceptedAt: "2026-12-24T00:00:00.000Z",
    trackTitle: `Track ${index}`,
    createdAt: "2026-12-24T00:00:00.000Z",
    updatedAt: "2026-12-24T00:00:00.000Z",
  };
}

function makePage(
  assignments: TrackAssignment[],
  page: number,
  total: number,
): TrackAssignmentList {
  return {
    assignments,
    page,
    limit: TRACK_ASSIGNMENTS_PAGE_SIZE,
    total,
  };
}

describe("TrackAssignmentsApi.list", () => {
  beforeEach(() => {
    mockApiClient.mockReset();
  });

  test("fetches one page when all assignments fit", async () => {
    const list = makePage([makeAssignment(1), makeAssignment(2)], 1, 2);
    mockApiClient.mockResolvedValue(list);

    const result = await TrackAssignmentsApi.list();

    expect(result).toEqual(list);
    expect(mockApiClient).toHaveBeenCalledTimes(1);
    expect(mockApiClient).toHaveBeenCalledWith(
      `/api/v1/tracks/assignments?page=1&limit=${TRACK_ASSIGNMENTS_PAGE_SIZE}&order=desc`,
    );
  });

  test("fetches all pages when total exceeds one page", async () => {
    const firstPage = Array.from(
      { length: TRACK_ASSIGNMENTS_PAGE_SIZE },
      (_, index) => makeAssignment(index + 1),
    );
    const secondPage = [makeAssignment(101), makeAssignment(102)];
    mockApiClient
      .mockResolvedValueOnce(makePage(firstPage, 1, 102))
      .mockResolvedValueOnce(makePage(secondPage, 2, 102));

    const result = await TrackAssignmentsApi.list();

    expect(result.assignments).toEqual([...firstPage, ...secondPage]);
    expect(result.total).toBe(102);
    expect(mockApiClient).toHaveBeenCalledTimes(2);
    expect(mockApiClient).toHaveBeenNthCalledWith(
      1,
      `/api/v1/tracks/assignments?page=1&limit=${TRACK_ASSIGNMENTS_PAGE_SIZE}&order=desc`,
    );
    expect(mockApiClient).toHaveBeenNthCalledWith(
      2,
      `/api/v1/tracks/assignments?page=2&limit=${TRACK_ASSIGNMENTS_PAGE_SIZE}&order=desc`,
    );
  });

  test("stops when a page is empty", async () => {
    const firstPage = Array.from(
      { length: TRACK_ASSIGNMENTS_PAGE_SIZE },
      (_, index) => makeAssignment(index + 1),
    );
    mockApiClient
      .mockResolvedValueOnce(makePage(firstPage, 1, 102))
      .mockResolvedValueOnce(makePage([], 2, 102));

    const result = await TrackAssignmentsApi.list();

    expect(result.assignments).toEqual(firstPage);
    expect(mockApiClient).toHaveBeenCalledTimes(2);
  });
});

describe("TrackAssignmentsApi accept and decline", () => {
  beforeEach(() => {
    mockApiClient.mockReset();
  });

  test("accepts an assignment with a PATCH status update", async () => {
    const assignment = {
      ...makeAssignment(1),
      status: "accepted" as const,
      acceptedAt: "2026-12-24T00:00:00.000Z",
    };
    mockApiClient.mockResolvedValue(assignment);

    const result = await TrackAssignmentsApi.acceptTrack("assignment-1");

    expect(result).toEqual(assignment);
    expect(mockApiClient).toHaveBeenCalledWith(
      "/api/v1/tracks/assignments/assignment-1",
      {
        method: "PATCH",
        body: JSON.stringify({ status: "accepted" }),
      },
    );
  });

  test("declines an assignment with a PATCH status update", async () => {
    mockApiClient.mockResolvedValue(undefined);

    await expect(
      TrackAssignmentsApi.declineTrack("assignment-1"),
    ).resolves.toBeUndefined();
    expect(mockApiClient).toHaveBeenCalledWith(
      "/api/v1/tracks/assignments/assignment-1",
      {
        method: "PATCH",
        body: JSON.stringify({ status: "declined" }),
      },
    );
  });
});
