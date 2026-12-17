import { createAuthClient } from "better-auth/react";
import type {
  BetterAuthClientPlugin,
  BetterFetchPlugin,
  ClientStore,
} from "better-auth/client";
import { expoClient, type ExpoClientStorage } from "@better-auth/expo/client";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const baseURL = process.env.EXPO_PUBLIC_API_URL;

if (!baseURL) {
  throw new Error("EXPO_PUBLIC_API_URL is not set");
}

const storagePrefix = "xp";
const cookieKey = `${storagePrefix}_cookie`;
const sessionCacheKey = `${storagePrefix}_session_data`;

let authStore: ClientStore | undefined;
let signOutPending = false;
let savedSession: unknown = null;

function isSignOutUrl(url: string | URL) {
  const { pathname } = new URL(url.toString());
  return pathname.endsWith("/sign-out");
}

function restoreSessionAfterFailedSignOut() {
  if (!signOutPending) return;
  signOutPending = false;
  if (authStore && savedSession !== null) {
    authStore.atoms.session.set(savedSession);
  }
  savedSession = null;
}

function isSessionStorageKey(key: string) {
  return key === cookieKey || key === sessionCacheKey;
}

const guardedStorage: ExpoClientStorage = {
  getItem: (key) => SecureStore.getItem(key),
  getItemAsync: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => {
    if (signOutPending && isSessionStorageKey(key)) return;
    SecureStore.setItem(key, value);
  },
  setItemAsync: async (key, value) => {
    if (signOutPending && isSessionStorageKey(key)) return;
    await SecureStore.setItemAsync(key, value);
  },
};

// @better-auth/expo 1.7.30 clears the native session before /sign-out
// completes. Hold the local session until the request succeeds, so a
// failed logout keeps the user signed in.
const signOutGuardPlugin: BetterFetchPlugin = {
  id: "xp-signout-guard",
  name: "XP sign-out guard",
  async init(url, options) {
    if (Platform.OS === "web") return { url, options };
    const { pathname } = new URL(url, options?.baseURL);
    if (!pathname.endsWith("/sign-out")) return { url, options };
    savedSession = authStore?.atoms.session.get() ?? null;
    signOutPending = true;
    const fetchImpl = options?.customFetchImpl ?? fetch;
    return {
      url,
      options: {
        ...options,
        customFetchImpl: async (input, init) => {
          try {
            return await fetchImpl(input, init);
          } catch (error) {
            restoreSessionAfterFailedSignOut();
            throw error;
          }
        },
      },
    };
  },
  hooks: {
    onSuccess(context) {
      if (isSignOutUrl(context.request.url)) {
        signOutPending = false;
        savedSession = null;
      }
    },
    onError(context) {
      if (isSignOutUrl(context.request.url)) {
        restoreSessionAfterFailedSignOut();
      }
    },
  },
};

const storePlugin: BetterAuthClientPlugin = {
  id: "xp-store",
  getActions(_fetch, $store) {
    authStore = $store;
    return {};
  },
};

export const authClient = createAuthClient({
  baseURL,
  fetchOptions: {
    plugins: [signOutGuardPlugin],
  },
  plugins: [
    storePlugin,
    expoClient({
      scheme: "xp",
      storagePrefix,
      storage: guardedStorage,
    }),
  ],
});
