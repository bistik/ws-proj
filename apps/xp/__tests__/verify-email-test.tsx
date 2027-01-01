import { render, screen } from "@testing-library/react-native";
import type { ComponentType } from "react";

let mockParams: Record<string, string | undefined> = {};

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockParams,
}));

function renderVerifyEmailScreen() {
  const module = require("@/app/verify-email") as { default: ComponentType };
  const VerifyEmailScreen = module.default;
  return render(<VerifyEmailScreen />);
}

beforeEach(() => {
  mockParams = {};
});

describe("Verify email screen", () => {
  test("shows a success message without an error parameter", async () => {
    mockParams = {};

    await renderVerifyEmailScreen();

    expect(screen.getByText("Email verified")).toBeTruthy();
  });

  test("shows an invalid link message for the error parameter", async () => {
    mockParams = { error: "invalid_token" };

    await renderVerifyEmailScreen();

    expect(screen.getByText("Link invalid or expired")).toBeTruthy();
  });
});
