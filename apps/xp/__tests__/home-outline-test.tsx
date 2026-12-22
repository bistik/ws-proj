import Index from "@/app/(protected)/(tabs)/index";
import type { TrackOutline } from "@/types/api";
import { render, screen } from "@testing-library/react-native";

const mockUseLatestTrackAssignment = jest.fn();

jest.mock("@/hooks/queries/use-track-assignments", () => ({
  useLatestTrackAssignment: () => mockUseLatestTrackAssignment(),
}));

function mockQuery(
  result: {
    data?: TrackOutline | null;
    isPending?: boolean;
    isError?: boolean;
    error?: Error | null;
    refetch?: jest.Mock;
  } = {},
) {
  mockUseLatestTrackAssignment.mockReturnValue({
    data: null,
    isPending: false,
    isError: false,
    error: null,
    refetch: jest.fn(),
    ...result,
  });
}

function textContent(node: unknown): string[] {
  if (typeof node === "string") {
    return [node];
  }
  if (Array.isArray(node)) {
    return node.flatMap(textContent);
  }
  if (node && typeof node === "object" && "children" in node) {
    return textContent((node as { children?: unknown }).children);
  }
  return [];
}

const trackOutline: TrackOutline = {
  trackId: "track-1",
  trackTitle: "Math",
  units: [
    {
      id: "unit-1",
      title: "Fractions",
      worksheets: [{ id: "worksheet-1", title: "Add fractions", isDone: false }],
    },
    {
      id: "unit-2",
      title: "Decimals",
      worksheets: [
        { id: "worksheet-2", title: "Multiply decimals", isDone: false },
      ],
    },
  ],
};

describe("Home outline", () => {
  beforeEach(() => {
    mockUseLatestTrackAssignment.mockReset();
  });

  test("shows the loading indicator while pending", async () => {
    mockQuery({ isPending: true });

    await render(<Index />);

    expect(screen.getByTestId("home-loading-indicator")).toBeTruthy();
  });

  test("shows the track, units, and worksheets in API order", async () => {
    mockQuery({ data: trackOutline });

    await render(<Index />);

    expect(textContent(screen.toJSON())).toEqual([
      "Math",
      "Fractions",
      "Add fractions",
      "Decimals",
      "Multiply decimals",
    ]);
  });

  test("shows a unit with no worksheets and no worksheet row", async () => {
    mockQuery({
      data: {
        trackId: "track-1",
        trackTitle: "Math",
        units: [{ id: "unit-1", title: "Fractions", worksheets: [] }],
      },
    });

    await render(<Index />);

    expect(textContent(screen.toJSON())).toEqual(["Math", "Fractions"]);
  });

  test("shows the empty track message", async () => {
    mockQuery({
      data: { trackId: "track-1", trackTitle: "Math", units: [] },
    });

    await render(<Index />);

    expect(screen.getByText("Math")).toBeTruthy();
    expect(screen.getByText("This track has no units yet.")).toBeTruthy();
  });

  test("shows the not found message for a 404 response", async () => {
    mockQuery({ data: null });

    await render(<Index />);

    expect(screen.getByText("No track assignment yet")).toBeTruthy();
  });

  test("shows the error message and retry button for other errors", async () => {
    mockQuery({
      isError: true,
      error: new Error("Network error"),
    });

    await render(<Index />);

    expect(screen.getByText("Failed to load track outline")).toBeTruthy();
    expect(screen.getByText("Network error")).toBeTruthy();
    expect(screen.getByText("Retry")).toBeTruthy();
  });
});
