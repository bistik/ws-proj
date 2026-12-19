import { Platform } from "react-native";

const mockGetCookie = jest.fn<Promise<string | null>, []>();
const mockSignOut = jest.fn<Promise<unknown>, []>();

jest.mock("@/lib/auth-client", () => ({
  authClient: {
    getCookie: () => mockGetCookie(),
    signOut: () => mockSignOut(),
  },
}));

type ApiModule = typeof import("@/api/client");

let apiClient: ApiModule["apiClient"];
let ApiError: ApiModule["ApiError"];
let fetchMock: jest.Mock;

beforeAll(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.test";
  ({ apiClient, ApiError } = jest.requireActual<ApiModule>("@/api/client"));
});

const originalOS = Platform.OS;

function makeResponse(
  options: {
    ok?: boolean;
    status?: number;
    statusText?: string;
    body?: string;
    json?: unknown;
  } = {},
) {
  const {
    ok = true,
    status = 200,
    statusText = "OK",
    body = "",
    json,
  } = options;
  return {
    ok,
    status,
    statusText,
    text: jest.fn().mockResolvedValue(body),
    json: jest.fn().mockImplementation(async () => {
      if (json === undefined) {
        throw new Error("No JSON body");
      }
      return json;
    }),
  };
}

beforeEach(() => {
  fetchMock = jest.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  mockGetCookie.mockReset();
  mockSignOut.mockReset();
});

afterEach(() => {
  Platform.OS = originalOS;
});

describe("apiClient", () => {
  test("sends the native cookie header with omitted credentials", async () => {
    Platform.OS = "ios";
    mockGetCookie.mockResolvedValue("better-auth.session_token=abc");
    fetchMock.mockResolvedValue(
      makeResponse({ body: JSON.stringify({ assignments: [] }) }),
    );

    const result = await apiClient("/api/v1/test");

    expect(result).toEqual({ assignments: [] });
    expect(mockGetCookie).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.test/api/v1/test");
    expect(init.credentials).toBe("omit");
    expect(init.headers.get("Cookie")).toBe("better-auth.session_token=abc");
    expect(init.headers.has("Content-Type")).toBe(false);
  });

  test("includes web credentials and does not read the native cookie", async () => {
    Platform.OS = "web";
    fetchMock.mockResolvedValue(makeResponse());

    const result = await apiClient("/api/v1/test");

    expect(result).toBeUndefined();
    expect(mockGetCookie).not.toHaveBeenCalled();
    const [, init] = fetchMock.mock.calls[0];
    expect(init.credentials).toBe("include");
    expect(init.headers.has("Cookie")).toBe(false);
    expect(init.headers.has("Content-Type")).toBe(false);
  });

  test("sets Content-Type only when a request body exists", async () => {
    Platform.OS = "web";
    fetchMock.mockResolvedValue(makeResponse());

    await apiClient("/api/v1/test", {
      method: "POST",
      body: JSON.stringify({ title: "Track" }),
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.get("Content-Type")).toBe("application/json");
  });

  test("preserves custom headers from Headers objects and pairs", async () => {
    Platform.OS = "web";
    fetchMock.mockResolvedValue(makeResponse());

    await apiClient("/api/v1/test", {
      headers: new Headers({
        "X-From-Headers": "yes",
        "Content-Type": "application/vnd.api+json",
      }),
      method: "POST",
      body: JSON.stringify({ title: "Track" }),
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.get("X-From-Headers")).toBe("yes");
    expect(init.headers.get("Content-Type")).toBe("application/vnd.api+json");

    fetchMock.mockResolvedValue(makeResponse());
    await apiClient("/api/v1/test", {
      headers: [["X-From-Pairs", "yes"]],
    });

    const [, secondInit] = fetchMock.mock.calls[1];
    expect(secondInit.headers.get("X-From-Pairs")).toBe("yes");
  });

  test("parses the error message and data from the response body", async () => {
    Platform.OS = "web";
    fetchMock.mockResolvedValue(
      makeResponse({
        ok: false,
        status: 400,
        statusText: "Bad Request",
        json: { error: "Track is not active" },
      }),
    );

    const promise = apiClient("/api/v1/test");

    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(promise).rejects.toMatchObject({
      status: 400,
      message: "Track is not active",
      data: { error: "Track is not active" },
    });
  });

  test("uses the status text when the response has no JSON error", async () => {
    Platform.OS = "web";
    fetchMock.mockResolvedValue(
      makeResponse({
        ok: false,
        status: 500,
        statusText: "Internal Server Error",
      }),
    );

    await expect(apiClient("/api/v1/test")).rejects.toMatchObject({
      status: 500,
      message: "Internal Server Error",
      data: null,
    });
  });

  test("keeps the API error when sign-out fails on 401", async () => {
    Platform.OS = "ios";
    mockGetCookie.mockResolvedValue("better-auth.session_token=expired");
    mockSignOut.mockRejectedValue(new Error("Network error"));
    fetchMock.mockResolvedValue(
      makeResponse({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        json: { error: "Invalid session" },
      }),
    );

    await expect(apiClient("/api/v1/test")).rejects.toMatchObject({
      status: 401,
      message: "Invalid session",
    });
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });
});
