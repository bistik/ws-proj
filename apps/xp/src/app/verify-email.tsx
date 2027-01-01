import { AppText } from "@/components/AppText";
import { useLocalSearchParams } from "expo-router";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function VerifyEmail() {
  const { error } = useLocalSearchParams<{ error?: string }>();

  return (
    <SafeAreaView style={styles.container}>
      <AppText style={styles.message}>
        {error ? "Link invalid or expired" : "Email verified"}
      </AppText>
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
  message: {
    fontSize: 24,
    fontWeight: "700",
    textAlign: "center",
  },
});
