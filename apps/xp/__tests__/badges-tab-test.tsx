import { ApiError } from "@/api/client";
import { BadgeEarningsApi } from "@/api/endpoints/badge-earnings";
import BadgesScreen from "@/app/(protected)/(tabs)/badges";
import type {
  BadgeEarning,
  BadgeEarningSummaryList,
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

jest.mock("@/api/endpoints/badge-earnings", () => ({
  BADGE_EARNINGS_PAGE_SIZE: 2,
  BadgeEarningsApi: {
    getSummary: jest.fn(),
  },
}));

jest.mock("expo-image", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  type MockImageProps = {
    source?: unknown;
    style?: unknown;
    testID?: string;
    onError?: () => void;
  };
  return {
    Image: ({ source: _source, ...rest }: MockImageProps) =>
      React.createElement(View, rest as never),
  };
});

const mockGetSummary = jest.mocked(BadgeEarningsApi.getSummary);

function makeBadge(overrides: Partial<BadgeEarning> = {}): BadgeEarning {
  return {
    id: "gold",
    title: "Gold star",
    url: "https://example.com/gold.png",
    count: 1,
    firstEarnedAt: "2026-12-24T00:00:00.000Z",
    lastEarnedAt: "2026-12-24T00:00:00.000Z",
    ...overrides,
  };
}

function makePage(
  badges: BadgeEarning[],
  overrides: Partial<BadgeEarningSummaryList> = {},
): BadgeEarningSummaryList {
  return {
    badges,
    page: 1,
    limit: 2,
    total: badges.length,
    ...overrides,
  };
}

function renderScreen() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: Infinity,
        retryDelay: 0,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <BadgesScreen />
    </QueryClientProvider>,
  );
}

function cardIds() {
  return screen
    .getAllByTestId(/^badge-card-/)
    .map((card) => card.props.testID);
}

describe("Badges tab", () => {
  beforeEach(() => {
    mockGetSummary.mockReset();
  });

  test("shows the loading indicator while pending", async () => {
    let resolveSummary!: (summary: BadgeEarningSummaryList) => void;
    mockGetSummary.mockReturnValue(
      new Promise((resolve) => {
        resolveSummary = resolve;
      }),
    );

    await renderScreen();

    expect(screen.getByTestId("badges-loading-indicator")).toBeTruthy();
    await act(async () => {
      resolveSummary(makePage([]));
    });
  });

  test("shows each badge image, title, and count above one", async () => {
    mockGetSummary.mockResolvedValue(
      makePage([
        makeBadge({ id: "gold", title: "Gold star", count: 3 }),
        makeBadge({ id: "silver", title: "Silver star", count: 2 }),
      ]),
    );

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Gold star")).toBeTruthy();
    });
    expect(screen.getByTestId("badge-image-gold")).toBeTruthy();
    expect(screen.getByTestId("badge-image-silver")).toBeTruthy();
    expect(screen.getByText("Silver star")).toBeTruthy();
    expect(screen.getByText("×3")).toBeTruthy();
    expect(screen.getByText("×2")).toBeTruthy();
  });

  test("shows no count for a badge earned once", async () => {
    mockGetSummary.mockResolvedValue(makePage([makeBadge({ count: 1 })]));

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Gold star")).toBeTruthy();
    });
    expect(
      within(screen.getByTestId("badge-card-gold")).queryByText(/×/),
    ).toBeNull();
  });

  test("keeps the order returned by the API", async () => {
    mockGetSummary.mockResolvedValue(
      makePage([
        makeBadge({ id: "second", title: "Second badge" }),
        makeBadge({ id: "first", title: "First badge" }),
      ]),
    );

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Second badge")).toBeTruthy();
    });
    expect(cardIds()).toEqual(["badge-card-second", "badge-card-first"]);
  });

  test("shows the empty state with no grid", async () => {
    mockGetSummary.mockResolvedValue(makePage([]));

    await renderScreen();

    await waitFor(() => {
      expect(
        screen.getByText(
          "No badges yet. Complete a worksheet to earn a badge.",
        ),
      ).toBeTruthy();
    });
    expect(screen.queryByTestId("badges-grid")).toBeNull();
  });

  test("shows the initial error and retries", async () => {
    mockGetSummary
      .mockRejectedValueOnce(new ApiError(400, "Bad request"))
      .mockResolvedValueOnce(makePage([makeBadge()]));

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Failed to load badges")).toBeTruthy();
    });
    expect(screen.getByText("Bad request")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("Gold star")).toBeTruthy();
    });
    expect(mockGetSummary).toHaveBeenCalledTimes(2);
  });

  test("appends the next page without duplicates and stops at the total", async () => {
    const pageOne = makePage(
      [
        makeBadge({ id: "a", title: "Alpha" }),
        makeBadge({ id: "b", title: "Beta" }),
      ],
      { page: 1, total: 3 },
    );
    const pageTwo = makePage(
      [
        makeBadge({ id: "b", title: "Beta" }),
        makeBadge({ id: "c", title: "Gamma" }),
      ],
      { page: 2, total: 3 },
    );
    mockGetSummary.mockImplementation(({ page }) =>
      Promise.resolve(page === 1 ? pageOne : pageTwo),
    );

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Beta")).toBeTruthy();
    });
    await fireEvent.press(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() => {
      expect(screen.getByText("Gamma")).toBeTruthy();
    });
    expect(cardIds()).toEqual([
      "badge-card-a",
      "badge-card-b",
      "badge-card-c",
    ]);
    expect(
      screen.queryByRole("button", { name: "Load more" }),
    ).toBeNull();
    expect(mockGetSummary).toHaveBeenNthCalledWith(1, {
      page: 1,
      limit: 2,
      order: "desc",
    });
    expect(mockGetSummary).toHaveBeenNthCalledWith(2, {
      page: 2,
      limit: 2,
      order: "desc",
    });
  });

  test("keeps loaded rows and retries after a next-page failure", async () => {
    const pageOne = makePage(
      [
        makeBadge({ id: "a", title: "Alpha" }),
        makeBadge({ id: "b", title: "Beta" }),
      ],
      { page: 1, total: 3 },
    );
    const pageTwo = makePage([makeBadge({ id: "c", title: "Gamma" })], {
      page: 2,
      total: 3,
    });
    let pageTwoAttempts = 0;
    mockGetSummary.mockImplementation(({ page }) => {
      if (page === 1) {
        return Promise.resolve(pageOne);
      }
      pageTwoAttempts += 1;
      if (pageTwoAttempts === 1) {
        return Promise.reject(new ApiError(400, "Next page failed"));
      }
      return Promise.resolve(pageTwo);
    });

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText("Beta")).toBeTruthy();
    });
    await fireEvent.press(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() => {
      expect(screen.getByText("Could not load more badges.")).toBeTruthy();
    });
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("Beta")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("Gamma")).toBeTruthy();
    });
    expect(screen.queryByText("Could not load more badges.")).toBeNull();
    expect(cardIds()).toEqual([
      "badge-card-a",
      "badge-card-b",
      "badge-card-c",
    ]);
    expect(pageTwoAttempts).toBe(2);
  });

  test("shows a fallback tile when a badge image fails", async () => {
    mockGetSummary.mockResolvedValue(
      makePage([makeBadge({ id: "gold", title: "Gold star" })]),
    );

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByTestId("badge-image-gold")).toBeTruthy();
    });
    await fireEvent(screen.getByTestId("badge-image-gold"), "error");

    expect(screen.queryByTestId("badge-image-gold")).toBeNull();
    const fallback = screen.getByTestId("badge-fallback-gold");
    expect(within(fallback).getByText("Gold star")).toBeTruthy();
    expect(fallback).toHaveStyle({
      borderWidth: 1,
      borderColor: "#CBD5E1",
      borderRadius: 12,
    });
  });

  test("exposes the title and plural count to accessibility", async () => {
    mockGetSummary.mockResolvedValue(
      makePage([
        makeBadge({ id: "gold", title: "Gold star", count: 3 }),
        makeBadge({ id: "bronze", title: "Bronze star", count: 1 }),
      ]),
    );

    await renderScreen();

    await waitFor(() => {
      expect(
        screen.getByLabelText("Gold star, earned 3 times"),
      ).toBeTruthy();
    });
    expect(screen.getByLabelText("Bronze star")).toBeTruthy();
  });
});
