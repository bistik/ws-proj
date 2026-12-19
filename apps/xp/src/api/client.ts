import { Platform } from "react-native";
import { authClient } from "@/lib/auth-client";

const BASE_URL = process.env.EXPO_PUBLIC_API_URL;

if (!BASE_URL) {
  throw new Error("EXPO_PUBLIC_API_URL is not set");
}

function getErrorMessage(response: Response, errorData: unknown): string {
  if (
    typeof errorData === "object" &&
    errorData !== null &&
    "error" in errorData &&
    typeof errorData.error === "string"
  ) {
    return errorData.error;
  }
  return response.statusText || `Request failed with status ${response.status}`;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: unknown,
  ) {
    super(message);
  }
}

export async function apiClient<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  // On native, pull the cookie string from SecureStore via Better Auth
  const cookies = Platform.OS !== "web" ? await authClient.getCookie() : null;

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    // 'omit' prevents native fetch from ignoring the manual Cookie header;
    // 'include' lets browsers send standard HttpOnly cookies on Expo Web
    credentials: Platform.OS === "web" ? "include" : "omit",
    headers: {
      "Content-Type": "application/json",
      ...(cookies ? { Cookie: cookies } : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    // Optional: clear local session or trigger sign-out if backend rejects the cookie
    if (response.status === 401) {
      await authClient.signOut();
    }
    const errorData = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      getErrorMessage(response, errorData),
      errorData,
    );
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}
