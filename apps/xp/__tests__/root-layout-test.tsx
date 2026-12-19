import type { ReactNode } from "react";

const mockUseSession = jest.fn();

jest.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => mockUseSession(),
  },
}));

jest.mock("expo-router", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const Stack = Object.assign(
    ({ children }: { children?: ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    {
      Protected: ({
        children,
        guard,
      }: {
        children?: ReactNode;
        guard: boolean;
      }) =>
        guard ? React.createElement(React.Fragment, null, children) : null,
      Screen: () => null,
    },
  );
  return {
    Stack,
    SplashScreen: {
      preventAutoHideAsync: jest.fn(),
      hide: jest.fn(),
    },
  };
});

jest.mock("expo-status-bar", () => ({
  StatusBar: () => null,
}));

import { RootNavigator } from "@/app/_layout";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react-native";

describe("RootNavigator", () => {
  beforeEach(() => {
    mockUseSession.mockReset();
  });

  test("clears the query cache when the user signs out", async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["track-assignments"], {
      assignments: [{ id: "assignment-1" }],
    });

    mockUseSession.mockReturnValue({
      data: { user: { id: "user-1" } },
      isPending: false,
    });

    const renderNavigator = () => (
      <QueryClientProvider client={queryClient}>
        <RootNavigator />
      </QueryClientProvider>
    );
    const { rerender, unmount } = await render(
      renderNavigator(),
    );

    expect(
      queryClient.getQueryData(["track-assignments"]),
    ).toBeDefined();

    mockUseSession.mockReturnValue({ data: null, isPending: false });
    await rerender(renderNavigator());

    await waitFor(() => {
      expect(
        queryClient.getQueryData(["track-assignments"]),
      ).toBeUndefined();
    });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    await unmount();
  });
});
