import Index from "@/app/(protected)/(tabs)/index";
import type { TrackOutline } from "@/types/api";
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { StyleSheet } from "react-native";

const mockUseLatestTrackAssignment = jest.fn();
const mockNavigate = jest.fn();
const mockLinkHrefs: unknown[] = [];

jest.mock("expo-router", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  return {
    router: {
      navigate: (...args: unknown[]) => mockNavigate(...args),
    },
    Link: ({
      href,
      children,
    }: {
      href: unknown;
      children: ReactElement<Record<string, unknown>>;
    }) =>
      React.cloneElement(children, {
        accessibilityRole: "link",
        onPress: () => mockLinkHrefs.push(href),
      }),
  };
});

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
    mockNavigate.mockReset();
    mockLinkHrefs.length = 0;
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
      "Switch track",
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

    expect(textContent(screen.toJSON())).toEqual([
      "Math",
      "Switch track",
      "Fractions",
    ]);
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

  test("styles worksheet rows with a large touch target and unit spacing", async () => {
    mockQuery({ data: trackOutline });

    await render(<Index />);

    const row = screen.getByRole("link", { name: "Add fractions" });
    const rowStyle = StyleSheet.flatten(row.props.style) as {
      minHeight?: number;
      justifyContent?: string;
      paddingVertical?: number;
      alignSelf?: string;
      width?: string;
    };
    expect(rowStyle.minHeight).toBeGreaterThanOrEqual(48);
    expect(rowStyle.justifyContent).toBe("center");
    expect(rowStyle.paddingVertical).toBeGreaterThan(0);
    expect(
      rowStyle.alignSelf === "stretch" || rowStyle.width === "100%",
    ).toBe(true);

    const unit = screen.getByText("Fractions").parent;
    const unitStyle = StyleSheet.flatten(unit?.props.style) as {
      gap?: number;
    };
    expect(unitStyle.gap).toBeGreaterThanOrEqual(8);
  });

  test("shows the completion indicator and completed label for a done worksheet", async () => {
    mockQuery({
      data: {
        ...trackOutline,
        units: [
          {
            ...trackOutline.units[0],
            worksheets: [
              { id: "worksheet-1", title: "Add fractions", isDone: true },
            ],
          },
        ],
      },
    });

    await render(<Index />);

    const row = screen.getByLabelText("Add fractions, completed");
    expect(within(row).getByText("✓")).toBeTruthy();
  });

  test("shows no completion indicator for a worksheet that is not done", async () => {
    mockQuery({ data: trackOutline });

    await render(<Index />);

    expect(screen.getByLabelText("Add fractions")).toBeTruthy();
    expect(screen.getByLabelText("Multiply decimals")).toBeTruthy();
    expect(screen.queryByText("✓")).toBeNull();
    expect(screen.queryByLabelText(/completed/)).toBeNull();
  });

  test("opens the Tracks tab from Switch track", async () => {
    mockQuery({ data: trackOutline });

    await render(<Index />);

    await fireEvent.press(
      screen.getByRole("button", { name: "Switch track" }),
    );

    expect(mockNavigate).toHaveBeenCalledWith("/tracks");
  });

  test("links worksheet rows to the worksheet detail route", async () => {
    mockQuery({ data: trackOutline });

    await render(<Index />);

    await fireEvent.press(
      screen.getByRole("link", { name: "Add fractions" }),
    );

    expect(mockLinkHrefs).toContainEqual({
      pathname: "/worksheets/[id]",
      params: { id: "worksheet-1" },
    });
  });
});
