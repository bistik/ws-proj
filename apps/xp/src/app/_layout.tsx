import { authClient } from "@/lib/auth-client";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { SplashScreen, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { LogBox } from "react-native";

// Known SDK 58 bug: NativeTabs dispatches PRELOAD and
// ROUTE_NAMES_CHANGED when the tabs group mounts mid-session
// (expo/expo#51726). Remove after a fix.
LogBox.ignoreLogs([/^The action '(PRELOAD|ROUTE_NAMES_CHANGED)'/]);

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style="auto" />
      <RootNavigator />
    </QueryClientProvider>
  );
}

SplashScreen.preventAutoHideAsync();

export function RootNavigator() {
  const { data: session, isPending } = authClient.useSession();
  const isLoggedIn = !!session;
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isPending && !isLoggedIn) {
      queryClient.clear();
    }
  }, [isPending, isLoggedIn, queryClient]);

  useEffect(() => {
    if (!isPending) {
      SplashScreen.hide();
    }
  }, [isPending]);

  if (isPending) {
    return null;
  }

  return (
    <Stack>
      <Stack.Protected guard={isLoggedIn} redirectTo="login">
        <Stack.Screen
          name="(protected)"
          options={{ headerShown: false, animation: "none" }}
        />
      </Stack.Protected>
      <Stack.Protected guard={!isLoggedIn}>
        <Stack.Screen name="login" options={{ animation: "none" }} />
        <Stack.Screen name="sign-up" options={{ animation: "none" }} />
      </Stack.Protected>
      <Stack.Screen name="verify-email" options={{ animation: "none" }} />
    </Stack>
  );
}
