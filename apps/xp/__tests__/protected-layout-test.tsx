import type { ReactNode } from "react";

const mockScreens: Array<{ name?: string; options?: unknown }> = [];

jest.mock("expo-router", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const Stack = Object.assign(
    ({ children }: { children?: ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    {
      Screen: ({
        name,
        options,
      }: {
        name?: string;
        options?: unknown;
      }) => {
        mockScreens.push({ name, options });
        return null;
      },
    },
  );
  return { Stack };
});

import ProtectedLayout from "@/app/(protected)/_layout";
import { render } from "@testing-library/react-native";

describe("Protected layout", () => {
  beforeEach(() => {
    mockScreens.length = 0;
  });

  test("hosts worksheet detail in the protected Stack without a header", async () => {
    await render(<ProtectedLayout />);

    expect(mockScreens).toContainEqual({
      name: "worksheets/[id]",
      options: { headerShown: false },
    });
  });
});
