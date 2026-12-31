import { ApiError } from "@/api/client";
import { TrackAssignmentsApi } from "@/api/endpoints/track-assignments";
import { AppText } from "@/components/AppText";
import TracksScreen from "@/app/(protected)/(tabs)/tracks";
import { useLatestTrackAssignment } from "@/hooks/queries/use-track-assignments";
import type {
  TrackAssignment,
  TrackAssignmentList,
  TrackOutline,
} from "@/types/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";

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

function makeOutline(trackTitle: string): TrackOutline {
  return {
    trackId: "track-1",
    trackTitle,
    units: [],
  };
}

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

function LatestOutlineProbe() {
  const { data } = useLatestTrackAssignment();
  return (
    <AppText testID="latest-outline">{data?.trackTitle ?? "none"}</AppText>
  );
}

async function renderScreen(withOutline = false) {
  const queryClient = createQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <TracksScreen />
      {withOutline ? <LatestOutlineProbe /> : null}
    </QueryClientProvider>,
  );
}

describe("Tracks tab", () => {
  beforeEach(() => {
    mockGetLatest.mockReset();
    mockList.mockReset();
    mockSelectTrack.mockReset();
    mockAcceptTrack.mockReset();
    mockDeclineTrack.mockReset();
  });

  test("shows the loading indicator while pending", async () => {
    let resolveList!: (list: TrackAssignmentList) => void;
    mockList.mockReturnValue(
      new Promise((resolve) => {
        resolveList = resolve;
      }),
    );

    await renderScreen();

    expect(screen.getByTestId("tracks-loading-indicator")).toBeTruthy();
    await act(async () => {
      resolveList(makeList([]));
    });
    await waitFor(() => {
      expect(screen.getByText("No track assignments yet")).toBeTruthy();
    });
  });

  test("shows only the returned assignments and marks the current row", async () => {
    mockList.mockResolvedValue(
      makeList([
        makeAssignment({
          id: "assignment-1",
          trackTitle: "Math",
          isActive: true,
        }),
        makeAssignment({ id: "assignment-2", trackTitle: "Science" }),
      ]),
    );

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Science")).toBeTruthy();
    });
    expect(
      screen
        .getAllByTestId(/^track-assignment-/)
        .map((row) => row.props.testID),
    ).toEqual([
      "track-assignment-assignment-1",
      "track-assignment-assignment-2",
    ]);

    const currentRow = screen.getByTestId("track-assignment-assignment-1");
    const otherRow = screen.getByTestId("track-assignment-assignment-2");
    expect(within(currentRow).getByText("Math")).toBeTruthy();
    expect(within(currentRow).getByText("Current")).toBeTruthy();
    expect(within(otherRow).getByText("Science")).toBeTruthy();
    expect(within(otherRow).queryByText("Current")).toBeNull();
  });

  test("shows the empty state when the student has no assignments", async () => {
    mockList.mockResolvedValue(makeList([]));

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("No track assignments yet")).toBeTruthy();
    });
  });

  test("shows the error state and retries", async () => {
    mockList.mockRejectedValueOnce(new ApiError(400, "Network error"));
    mockList.mockResolvedValueOnce(
      makeList([makeAssignment({ isActive: true })]),
    );

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Failed to load tracks")).toBeTruthy();
    });
    expect(screen.getByText("Network error")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("Math")).toBeTruthy();
    });
    expect(mockList).toHaveBeenCalledTimes(2);
  });

  test("selects a non-current assignment", async () => {
    const current = makeAssignment({ isActive: true });
    const other = makeAssignment({
      id: "assignment-2",
      trackTitle: "Science",
    });
    const selected = { ...other, isActive: true };
    mockList
      .mockResolvedValueOnce(makeList([current, other]))
      .mockResolvedValueOnce(
        makeList([{ ...current, isActive: false }, selected]),
      );
    mockSelectTrack.mockResolvedValue(selected);

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Science")).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId("track-assignment-assignment-2"));

    expect(mockSelectTrack).toHaveBeenCalledWith("assignment-2");
    await waitFor(() => {
      expect(
        within(screen.getByTestId("track-assignment-assignment-2")).getByText(
          "Current",
        ),
      ).toBeTruthy();
    });
  });

  test("does not select the current assignment", async () => {
    mockList.mockResolvedValue(makeList([makeAssignment({ isActive: true })]));

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Math")).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId("track-assignment-assignment-1"));

    expect(mockSelectTrack).not.toHaveBeenCalled();
  });

  test("shows the selection error message", async () => {
    mockList.mockResolvedValue(
      makeList([
        makeAssignment({ isActive: true }),
        makeAssignment({ id: "assignment-2", trackTitle: "Science" }),
      ]),
    );
    mockSelectTrack.mockRejectedValue(new Error("Cannot select track"));

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Science")).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId("track-assignment-assignment-2"));

    await waitFor(() => {
      expect(screen.getByText("Cannot select track")).toBeTruthy();
    });
  });

  test("refreshes the latest outline after a selection", async () => {
    const current = makeAssignment({ isActive: true });
    const other = makeAssignment({
      id: "assignment-2",
      trackId: "track-2",
      trackTitle: "Science",
    });
    const history = makeAssignment({
      id: "assignment-3",
      trackId: "track-3",
      trackTitle: "History",
    });
    mockList
      .mockResolvedValueOnce(makeList([current, other]))
      .mockResolvedValueOnce(makeList([current, other, history]));
    mockGetLatest
      .mockResolvedValueOnce(makeOutline("Outline A"))
      .mockResolvedValueOnce(makeOutline("Outline B"));
    mockSelectTrack.mockResolvedValue({ ...other, isActive: true });

    await renderScreen(true);

    await waitFor(() => {
      expect(screen.getByText("Outline A")).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId("track-assignment-assignment-2"));

    await waitFor(() => {
      expect(mockGetLatest).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(screen.getByText("Outline B")).toBeTruthy();
    });
    await waitFor(() => {
      expect(screen.getByText("History")).toBeTruthy();
    });
    expect(mockSelectTrack).toHaveBeenCalledWith("assignment-2");
    expect(mockList).toHaveBeenCalledTimes(2);
  });

  test("shows pending shares with actions and excludes them from accepted rows", async () => {
    mockList.mockResolvedValue(
      makeList([
        makeAssignment({
          id: "pending-1",
          trackTitle: "History",
          status: "pending",
          acceptedAt: null,
        }),
        makeAssignment({
          id: "accepted-1",
          trackTitle: "Math",
          isActive: true,
        }),
      ]),
    );

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("History")).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "Accept" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Decline" })).toBeTruthy();
    expect(screen.queryByTestId("track-assignment-pending-1")).toBeNull();
    expect(screen.getByTestId("track-assignment-accepted-1")).toBeTruthy();
  });

  test("accepts a pending share and refreshes the list and latest outline", async () => {
    const pending = makeAssignment({
      id: "pending-1",
      trackTitle: "History",
      status: "pending",
      acceptedAt: null,
    });
    const accepted = {
      ...pending,
      isActive: true,
      status: "accepted" as const,
      acceptedAt: "2026-12-24T00:00:00.000Z",
    };
    mockList
      .mockResolvedValueOnce(makeList([pending]))
      .mockResolvedValueOnce(makeList([accepted]));
    mockGetLatest
      .mockResolvedValueOnce(makeOutline("Outline A"))
      .mockResolvedValueOnce(makeOutline("Outline B"));
    mockAcceptTrack.mockResolvedValue(accepted);

    await renderScreen(true);

    await waitFor(() => {
      expect(screen.getByText("Outline A")).toBeTruthy();
    });
    await fireEvent.press(screen.getByRole("button", { name: "Accept" }));

    expect(mockAcceptTrack).toHaveBeenCalledWith("pending-1");
    await waitFor(() => {
      expect(
        within(screen.getByTestId("track-assignment-pending-1")).getByText(
          "Current",
        ),
      ).toBeTruthy();
    });
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    await waitFor(() => {
      expect(screen.getByText("Outline B")).toBeTruthy();
    });
    expect(mockGetLatest).toHaveBeenCalledTimes(2);
    expect(mockList).toHaveBeenCalledTimes(2);
  });

  test("declines a pending share and removes it from the list", async () => {
    const pending = makeAssignment({
      id: "pending-1",
      trackTitle: "History",
      status: "pending",
      acceptedAt: null,
    });
    mockList
      .mockResolvedValueOnce(makeList([pending]))
      .mockResolvedValueOnce(makeList([]));
    mockDeclineTrack.mockResolvedValue(undefined);

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("History")).toBeTruthy();
    });
    await fireEvent.press(screen.getByRole("button", { name: "Decline" }));

    expect(mockDeclineTrack).toHaveBeenCalledWith("pending-1");
    await waitFor(() => {
      expect(screen.getByText("No track assignments yet")).toBeTruthy();
    });
    expect(screen.queryByText("History")).toBeNull();
  });

  test("shows an error when the share was removed before accept", async () => {
    const pending = makeAssignment({
      id: "pending-1",
      trackTitle: "History",
      status: "pending",
      acceptedAt: null,
    });
    const accepted = makeAssignment({
      id: "accepted-1",
      trackTitle: "Math",
      isActive: true,
    });
    mockList
      .mockResolvedValueOnce(makeList([pending, accepted]))
      .mockResolvedValueOnce(makeList([accepted]));
    mockAcceptTrack.mockRejectedValue(
      new ApiError(404, "Track assignment not found"),
    );

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("History")).toBeTruthy();
    });
    await fireEvent.press(screen.getByRole("button", { name: "Accept" }));

    await waitFor(() => {
      expect(screen.getByText("Track assignment not found")).toBeTruthy();
    });
    await waitFor(() => {
      expect(screen.queryByText("History")).toBeNull();
    });
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.getByTestId("track-assignment-accepted-1")).toBeTruthy();
  });
});
