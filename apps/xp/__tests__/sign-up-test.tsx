import LoginScreen from "@/app/login";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import type { ComponentType } from "react";
import { Platform } from "react-native";

const mockSignUpEmail = jest.fn();
const mockReplace = jest.fn();
const mockLinkHrefs: unknown[] = [];
const mockTurnstileCallbacks: {
  onError?: (message: string) => void;
} = {};
let mockTurnstileRenderCount = 0;

jest.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: {
      email: jest.fn(),
      social: jest.fn(),
    },
    signUp: {
      email: (...args: unknown[]) => mockSignUpEmail(...args),
    },
  },
}));

jest.mock("expo-router", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  return {
    router: {
      replace: (...args: unknown[]) => mockReplace(...args),
    },
    Link: ({
      href,
      children,
    }: {
      href: unknown;
      children: React.ReactElement<Record<string, unknown>>;
    }) =>
      React.cloneElement(children, {
        accessibilityRole: "link",
        onPress: () => mockLinkHrefs.push(href),
      }),
  };
});

jest.mock("../src/components/TurnstileWidget", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Platform, Pressable, Text } = require("react-native");
  return {
    TurnstileWidget: ({
      onToken,
      onError,
    }: {
      onToken: (token: string) => void;
      onError?: (message: string) => void;
    }) => {
      if (Platform.OS !== "web") {
        return null;
      }
      mockTurnstileRenderCount += 1;
      mockTurnstileCallbacks.onError = onError;
      return React.createElement(
        Pressable,
        {
          testID: "turnstile-widget",
          onPress: () => onToken("test-token"),
        },
        React.createElement(Text, null, "Turnstile"),
      );
    },
  };
});

const originalOS = Platform.OS;
const originalWindow = (globalThis as { window?: unknown }).window;

function setWindowOrigin(origin: string) {
  (globalThis as { window?: unknown }).window = {
    ...(originalWindow as Record<string, unknown> | undefined),
    location: { origin },
  };
}

function makeSuccess() {
  return {
    data: {
      user: {
        id: "user-1",
        name: "New User",
        email: "new@example.com",
      },
    },
    error: null,
  };
}

function renderSignUpScreen() {
  const module = require("@/app/sign-up") as { default: ComponentType };
  const SignUpScreen = module.default;
  return render(<SignUpScreen />);
}

async function fillForm() {
  await fireEvent.changeText(screen.getByLabelText("Name"), "New User");
  await fireEvent.changeText(screen.getByLabelText("Email"), "new@example.com");
  await fireEvent.changeText(
    screen.getByLabelText("Password"),
    "password123",
  );
}

beforeEach(() => {
  Platform.OS = "ios";
  mockSignUpEmail.mockReset();
  mockReplace.mockReset();
  mockLinkHrefs.length = 0;
  mockTurnstileCallbacks.onError = undefined;
  mockTurnstileRenderCount = 0;
});

afterEach(() => {
  Platform.OS = originalOS;
  (globalThis as { window?: unknown }).window = originalWindow;
});

describe("Sign-up flow", () => {
  test("links from the login screen to the sign-up screen", async () => {
    await render(<LoginScreen />);

    await fireEvent.press(
      screen.getByRole("link", { name: "Create account" }),
    );

    expect(mockLinkHrefs).toContain("/sign-up");
  });

  test("links from the sign-up screen to the login screen", async () => {
    await renderSignUpScreen();

    await fireEvent.press(screen.getByRole("link", { name: "Log in" }));

    expect(mockLinkHrefs).toContain("/login");
  });

  test("creates an account with name, email, and password", async () => {
    mockSignUpEmail.mockResolvedValue(makeSuccess());
    await renderSignUpScreen();
    await fillForm();

    await fireEvent.press(screen.getByRole("button", { name: "Sign up" }));

    await waitFor(() => {
      expect(mockSignUpEmail).toHaveBeenCalledTimes(1);
    });
    const payload = mockSignUpEmail.mock.calls[0][0];
    expect(payload).toMatchObject({
      name: "New User",
      email: "new@example.com",
      password: "password123",
      callbackURL: "xp://verify-email",
    });
    expect(payload).not.toHaveProperty("role");
  });

  test("shows an error when sign-up fails", async () => {
    mockSignUpEmail.mockResolvedValue({
      data: null,
      error: { message: "User already exists" },
    });
    await renderSignUpScreen();
    await fillForm();

    await fireEvent.press(screen.getByRole("button", { name: "Sign up" }));

    expect(await screen.findByText("User already exists")).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test("opens the protected home screen after sign-up succeeds", async () => {
    mockSignUpEmail.mockResolvedValue(makeSuccess());
    await renderSignUpScreen();
    await fillForm();

    await fireEvent.press(screen.getByRole("button", { name: "Sign up" }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/");
    });
  });

  test("sends no captcha token on native sign-up", async () => {
    mockSignUpEmail.mockResolvedValue(makeSuccess());
    await renderSignUpScreen();
    await fillForm();

    expect(screen.queryByTestId("turnstile-widget")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Sign up" }));

    await waitFor(() => {
      expect(mockSignUpEmail).toHaveBeenCalledTimes(1);
    });
    const options = mockSignUpEmail.mock.calls[0][1];
    expect(options?.headers?.["x-captcha-response"]).toBeUndefined();
  });

  test("shows a captcha error and retry path on web sign-up", async () => {
    Platform.OS = "web";
    setWindowOrigin("https://xp.test");
    await renderSignUpScreen();
    await fillForm();

    await act(async () => {
      mockTurnstileCallbacks.onError?.("Captcha check failed. Try again.");
    });

    expect(
      await screen.findByText("Captcha check failed. Try again."),
    ).toBeTruthy();
    const rendersBeforeRetry = mockTurnstileRenderCount;
    await fireEvent.press(screen.getByRole("button", { name: "Retry" }));

    expect(
      screen.queryByText("Captcha check failed. Try again."),
    ).toBeNull();
    expect(mockTurnstileRenderCount).toBeGreaterThan(rendersBeforeRetry);
  });

  test("requires a captcha token on web sign-up", async () => {
    Platform.OS = "web";
    setWindowOrigin("https://xp.test");
    await renderSignUpScreen();
    await fillForm();

    expect(screen.getByTestId("turnstile-widget")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Sign up" });
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(mockSignUpEmail).not.toHaveBeenCalled();
  });

  test("sends the captcha token header on web sign-up", async () => {
    Platform.OS = "web";
    setWindowOrigin("https://xp.test");
    mockSignUpEmail.mockResolvedValue(makeSuccess());
    await renderSignUpScreen();
    await fillForm();

    await fireEvent.press(screen.getByTestId("turnstile-widget"));
    const button = screen.getByRole("button", { name: "Sign up" });
    expect(button).not.toBeDisabled();
    await fireEvent.press(button);

    await waitFor(() => {
      expect(mockSignUpEmail).toHaveBeenCalledTimes(1);
    });
    const [payload, options] = mockSignUpEmail.mock.calls[0];
    expect(payload.callbackURL).toBe("https://xp.test/verify-email");
    expect(options?.headers?.["x-captcha-response"]).toBe("test-token");
  });
});
