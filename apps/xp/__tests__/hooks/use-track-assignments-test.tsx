import { ApiError } from "@/api/client";
import { TrackAssignmentsApi } from "@/api/endpoints/track-assignments";
import { useLatestTrackAssignment } from "@/hooks/queries/use-track-assignments";
import type { TrackOutline } from "@/types/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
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
  },
}));

const mockGetLatest = jest.mocked(TrackAssignmentsApi.getLatest);

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: Infinity,
        retryDelay: 0,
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

describe("useLatestTrackAssignment", () => {
  beforeEach(() => {
    mockGetLatest.mockReset();
  });

  test("returns the latest track outline", async () => {
    const track: TrackOutline = {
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
    mockGetLatest.mockResolvedValue(track);
    const queryClient = createQueryClient();

    const { result } = await renderHook(() => useLatestTrackAssignment(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(track);
    expect(
      queryClient.getQueryData(["track-assignments", "latest"]),
    ).toEqual(track);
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
    mockGetLatest.mockRejectedValue(
      new ApiError(500, "Internal Server Error"),
    );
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
