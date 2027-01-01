import { useEffect, useRef, type ComponentRef } from "react";
import { View } from "react-native";

type TurnstileWidgetProps = {
  onToken: (token: string) => void;
  onError?: (message: string) => void;
};

type TurnstileWidgetOptions = {
  sitekey: string;
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
};

type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileWidgetOptions) => string;
  remove: (widgetId?: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SITE_KEY =
  process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY ??
  (__DEV__ ? "1x00000000000000000000AA" : "");

const SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let scriptPromise: Promise<void> | null = null;

// Load the Turnstile script one time per page.
function loadTurnstile(): Promise<void> {
  if (window.turnstile) {
    return Promise.resolve();
  }
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = SCRIPT_URL;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error("Turnstile script failed to load"));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

export function TurnstileWidget({ onToken, onError }: TurnstileWidgetProps) {
  const containerRef = useRef<ComponentRef<typeof View>>(null);

  useEffect(() => {
    let active = true;
    let widgetId: string | null = null;

    loadTurnstile()
      .then(() => {
        if (!active) return;
        const container = containerRef.current;
        const api = window.turnstile;
        if (!container || !api) return;
        widgetId = api.render(container as unknown as HTMLElement, {
          sitekey: SITE_KEY,
          callback: (token) => onToken(token),
          "expired-callback": () => onToken(""),
          "error-callback": () => {
            onToken("");
            onError?.("Captcha check failed. Try again.");
          },
        });
      })
      .catch(() => {
        if (active) {
          onToken("");
          onError?.("Captcha could not load. Try again.");
        }
      });

    return () => {
      active = false;
      if (widgetId && window.turnstile) {
        window.turnstile.remove(widgetId);
      }
    };
  }, [onToken, onError]);

  return <View ref={containerRef} />;
}
