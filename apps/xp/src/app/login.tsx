import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import { AppTextField } from "@/components/AppTextField";
import { authClient } from "@/lib/auth-client";
import { Link, router } from "expo-router";
import { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function Login() {
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const handleLogin = async () => {
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const { error } = await authClient.signIn.email({ email, password });
      if (error) {
        throw new Error(error.message ?? "Login failed");
      }
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Login failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSocialLogin = async () => {
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const callbackURL =
        Platform.OS === "web" ? `${window.location.origin}/` : "/";
      const { error } = await authClient.signIn.social({
        provider: "google",
        callbackURL,
      });
      if (error) {
        throw new Error(error.message ?? "Google Login failed");
      }
      const session = await authClient.getSession();
      if (session.data) {
        router.replace("/");
      }
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : "Google Login failed",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.form}>
        <AppText style={styles.title}>Login screen</AppText>
        {errorMsg ? <AppText>{errorMsg}</AppText> : null}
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
          autoComplete="current-password"
          textContentType="password"
        />
        <AppButton
          title="Login"
          onPress={handleLogin}
          disabled={isSubmitting}
        />
        <AppButton
          title="Login with Google"
          onPress={handleSocialLogin}
          disabled={isSubmitting}
        />
        <Link href="/sign-up">
          <AppText style={styles.link}>Create account</AppText>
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
