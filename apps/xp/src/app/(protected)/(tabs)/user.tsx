import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import { authClient } from "@/lib/auth-client";
import { Link } from "expo-router";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function UserScreen() {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const handleLogout = async () => {
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const { error } = await authClient.signOut();
      if (error) {
        throw new Error(error.message ?? "Logout failed");
      }
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Logout failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <AppText>User index</AppText>
      <Link href="/">Home</Link>
      {errorMsg ? <AppText>{errorMsg}</AppText> : null}
      <AppButton
        title="Logout"
        onPress={handleLogout}
        disabled={isSubmitting}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
