import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import { AppTextField } from "@/components/AppTextField";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { authClient } from "@/lib/auth-client";
import { Link, router } from "expo-router";
import { useCallback, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function SignUp() {
  const [name, setName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState<string | null>(null);
  const [widgetKey, setWidgetKey] = useState<number>(0);

  const isWeb = Platform.OS === "web";

  const handleCaptchaToken = useCallback((token: string) => {
    setCaptchaToken(token);
    if (token) {
      setCaptchaError(null);
    }
  }, []);

  const handleCaptchaError = useCallback((message?: string) => {
    setCaptchaToken(null);
    setCaptchaError(message ?? "Captcha check failed. Try again.");
  }, []);

  const handleCaptchaRetry = () => {
    setCaptchaToken(null);
    setCaptchaError(null);
    setWidgetKey((key) => key + 1);
  };

  const handleSignUp = async () => {
    if (isWeb && !captchaToken) {
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const callbackURL = isWeb
        ? `${window.location.origin}/verify-email`
        : "xp://verify-email";
      const options = isWeb
        ? {
            headers: {
              "x-captcha-response": captchaToken ?? "",
            },
          }
        : undefined;
      const { error } = await authClient.signUp.email(
        { name, email, password, callbackURL },
        options,
      );
      if (error) {
        throw new Error(error.message ?? "Sign up failed");
      }
      router.replace("/");
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Sign up failed");
      if (isWeb) {
        setCaptchaToken(null);
        setCaptchaError(null);
        setWidgetKey((key) => key + 1);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.form}>
        <AppText style={styles.title}>Sign up</AppText>
        {errorMsg ? <AppText>{errorMsg}</AppText> : null}
        <AppTextField
          label="Name"
          placeholder="Name"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
        />
        <AppTextField
          label="Email"
          placeholder="Email"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
        />
        <AppTextField
          label="Password"
          placeholder="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
        />
        {isWeb ? (
          <>
            <TurnstileWidget
              key={widgetKey}
              onToken={handleCaptchaToken}
              onError={handleCaptchaError}
            />
            {captchaError ? <AppText>{captchaError}</AppText> : null}
            {captchaError ? (
              <AppButton title="Retry" onPress={handleCaptchaRetry} />
            ) : null}
          </>
        ) : null}
        <AppButton
          title="Sign up"
          onPress={handleSignUp}
          disabled={isSubmitting || (isWeb && !captchaToken)}
        />
        <Link href="/login">
          <AppText style={styles.link}>Log in</AppText>
        </Link>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  form: {
    width: "100%",
    maxWidth: 380,
    gap: 16,
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    textAlign: "center",
  },
  link: {
    textAlign: "center",
    textDecorationLine: "underline",
  },
});
