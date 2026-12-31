import { ApiError } from "@/api/client";
import { TrackAssignmentsApi } from "@/api/endpoints/track-assignments";
import { useAcceptTrackAssignment } from "@/hooks/mutations/use-accept-track-assignment";
import { useDeclineTrackAssignment } from "@/hooks/mutations/use-decline-track-assignment";
import { useSelectTrackAssignment } from "@/hooks/mutations/use-select-track-assignment";
import {
  useLatestTrackAssignment,
  useTrackAssignments,
} from "@/hooks/queries/use-track-assignments";
import type {
  TrackAssignment,
  TrackAssignmentList,
  TrackOutline,
} from "@/types/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

jest.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {
    status: number;

    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

jest.mock("@/api/endpoints/track-assignments", () => ({
  TrackAssignmentsApi: {
    getLatest: jest.fn(),
    list: jest.fn(),
    selectTrack: jest.fn(),
    acceptTrack: jest.fn(),
    declineTrack: jest.fn(),
  },
}));

const mockGetLatest = jest.mocked(TrackAssignmentsApi.getLatest);
const mockList = jest.mocked(TrackAssignmentsApi.list);
const mockSelectTrack = jest.mocked(TrackAssignmentsApi.selectTrack);
const mockAcceptTrack = jest.mocked(TrackAssignmentsApi.acceptTrack);
const mockDeclineTrack = jest.mocked(TrackAssignmentsApi.declineTrack);

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: Infinity,
        retryDelay: 0,
      },
      mutations: {
        gcTime: Infinity,
        retry: false,
      },
    },
  });
}

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

function makeAssignment(
  overrides: Partial<TrackAssignment> = {},
): TrackAssignment {
  return {
    id: "assignment-1",
    userId: "user-1",
    trackId: "track-1",
    isActive: false,
    status: "accepted",
    acceptedAt: "2026-12-24T00:00:00.000Z",
    trackTitle: "Math",
    createdAt: "2026-12-24T00:00:00.000Z",
    updatedAt: "2026-12-24T00:00:00.000Z",
    ...overrides,
  };
}

function makeList(assignments: TrackAssignment[]): TrackAssignmentList {
  return {
    assignments,
    page: 1,
    limit: 100,
    total: assignments.length,
  };
}

const trackOutline: TrackOutline = {
  trackId: "track-1",
  trackTitle: "Math",
  units: [
    {
      id: "unit-1",
      title: "Fractions",
      worksheets: [
        { id: "worksheet-1", title: "Add fractions", isDone: false },
      ],
    },
  ],
};

describe("useLatestTrackAssignment", () => {
  beforeEach(() => {
    mockGetLatest.mockReset();
  });

  test("returns the latest track outline", async () => {
    mockGetLatest.mockResolvedValue(trackOutline);
    const queryClient = createQueryClient();

    const { result } = await renderHook(() => useLatestTrackAssignment(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(trackOutline);
    expect(queryClient.getQueryData(["track-assignments", "latest"])).toEqual(
      trackOutline,
    );
    expect(mockGetLatest).toHaveBeenCalledTimes(1);
  });

  test("returns null when the user has no track assignment", async () => {
    mockGetLatest.mockResolvedValue(null);
    const queryClient = createQueryClient();

    const { result } = await renderHook(() => useLatestTrackAssignment(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toBeNull();
    expect(result.current.isError).toBe(false);
  });

  test("does not retry client errors", async () => {
    mockGetLatest.mockRejectedValue(new ApiError(400, "Bad Request"));
    const queryClient = createQueryClient();

    const { result } = await renderHook(() => useLatestTrackAssignment(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toMatchObject({ status: 400 });
    expect(mockGetLatest).toHaveBeenCalledTimes(1);
  });

  test("retries server errors three times", async () => {
    mockGetLatest.mockRejectedValue(new ApiError(500, "Internal Server Error"));
    const queryClient = createQueryClient();

    const { result } = await renderHook(() => useLatestTrackAssignment(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(
      () => {
        expect(result.current.isError).toBe(true);
      },
      { timeout: 2000 },
    );
    expect(result.current.error).toMatchObject({ status: 500 });
    expect(mockGetLatest).toHaveBeenCalledTimes(4);
  });
});

describe("useTrackAssignments", () => {
  beforeEach(() => {
    mockList.mockReset();
  });

  test("returns the track assignment list", async () => {
    const list = makeList([
      makeAssignment({ isActive: true }),
      makeAssignment({ id: "assignment-2", trackTitle: "Science" }),
    ]);
    mockList.mockResolvedValue(list);
    const queryClient = createQueryClient();

    const { result } = await renderHook(() => useTrackAssignments(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(list);
    expect(queryClient.getQueryData(["track-assignments", "list"])).toEqual(
      list,
    );
    expect(mockList).toHaveBeenCalledTimes(1);
  });

  test("does not retry client errors", async () => {
    mockList.mockRejectedValue(new ApiError(400, "Bad Request"));
    const queryClient = createQueryClient();

    const { result } = await renderHook(() => useTrackAssignments(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toMatchObject({ status: 400 });
    expect(mockList).toHaveBeenCalledTimes(1);
  });
});

describe("useSelectTrackAssignment", () => {
  beforeEach(() => {
    mockSelectTrack.mockReset();
  });

  test("selects a track and invalidates the list and latest outline", async () => {
    const assignment = makeAssignment({
      id: "assignment-2",
      isActive: true,
    });
    mockSelectTrack.mockResolvedValue(assignment);
    const queryClient = createQueryClient();
    queryClient.setQueryData(
      ["track-assignments", "list"],
      makeList([assignment]),
    );
    queryClient.setQueryData(["track-assignments", "latest"], trackOutline);

    const { result } = await renderHook(() => useSelectTrackAssignment(), {
      wrapper: createWrapper(queryClient),
    });

    await act(async () => {
      await result.current.mutateAsync("assignment-2");
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(mockSelectTrack).toHaveBeenCalledWith("assignment-2");
    expect(
      queryClient.getQueryState(["track-assignments", "list"])?.isInvalidated,
    ).toBe(true);
    expect(
      queryClient.getQueryState(["track-assignments", "latest"])?.isInvalidated,
    ).toBe(true);
  });
});

describe("useAcceptTrackAssignment", () => {
  beforeEach(() => {
    mockAcceptTrack.mockReset();
  });

  test("accepts a track and invalidates the list and latest outline", async () => {
    const pending = makeAssignment({
      id: "assignment-2",
      status: "pending",
      acceptedAt: null,
    });
    const accepted = {
      ...pending,
      isActive: true,
      status: "accepted" as const,
      acceptedAt: "2026-12-24T00:00:00.000Z",
    };
    mockAcceptTrack.mockResolvedValue(accepted);
    const queryClient = createQueryClient();
    queryClient.setQueryData(
      ["track-assignments", "list"],
      makeList([pending]),
    );
    queryClient.setQueryData(["track-assignments", "latest"], trackOutline);

    const { result } = await renderHook(() => useAcceptTrackAssignment(), {
      wrapper: createWrapper(queryClient),
    });

    await act(async () => {
      await result.current.mutateAsync("assignment-2");
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(mockAcceptTrack).toHaveBeenCalledWith("assignment-2");
    expect(
      queryClient.getQueryState(["track-assignments", "list"])?.isInvalidated,
    ).toBe(true);
    expect(
      queryClient.getQueryState(["track-assignments", "latest"])?.isInvalidated,
    ).toBe(true);
  });

  test("invalidates the queries when accept returns 404", async () => {
    mockAcceptTrack.mockRejectedValue(
      new ApiError(404, "Track assignment not found"),
    );
    const queryClient = createQueryClient();
    queryClient.setQueryData(
      ["track-assignments", "list"],
      makeList([makeAssignment({ id: "assignment-2" })]),
    );
    queryClient.setQueryData(["track-assignments", "latest"], trackOutline);

    const { result } = await renderHook(() => useAcceptTrackAssignment(), {
      wrapper: createWrapper(queryClient),
    });

    await act(async () => {
      await expect(
        result.current.mutateAsync("assignment-2"),
      ).rejects.toThrow("Track assignment not found");
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(
      queryClient.getQueryState(["track-assignments", "list"])?.isInvalidated,
    ).toBe(true);
    expect(
      queryClient.getQueryState(["track-assignments", "latest"])?.isInvalidated,
    ).toBe(true);
  });
});

describe("useDeclineTrackAssignment", () => {
  beforeEach(() => {
    mockDeclineTrack.mockReset();
  });

  test("declines a track and invalidates the list and latest outline", async () => {
    mockDeclineTrack.mockResolvedValue(undefined);
    const queryClient = createQueryClient();
    queryClient.setQueryData(
      ["track-assignments", "list"],
      makeList([
        makeAssignment({
          id: "assignment-2",
          status: "pending",
          acceptedAt: null,
        }),
      ]),
    );
    queryClient.setQueryData(["track-assignments", "latest"], trackOutline);

    const { result } = await renderHook(() => useDeclineTrackAssignment(), {
      wrapper: createWrapper(queryClient),
    });

    await act(async () => {
      await result.current.mutateAsync("assignment-2");
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(mockDeclineTrack).toHaveBeenCalledWith("assignment-2");
    expect(
      queryClient.getQueryState(["track-assignments", "list"])?.isInvalidated,
    ).toBe(true);
    expect(
      queryClient.getQueryState(["track-assignments", "latest"])?.isInvalidated,
    ).toBe(true);
  });
});
