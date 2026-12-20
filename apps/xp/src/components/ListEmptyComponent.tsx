import { AppText } from "@/components/AppText";
import { StyleSheet } from "react-native";

export function ListEmptyComponent() {
  return <AppText style={styles.emptyText}>No active track</AppText>;
}

const styles = StyleSheet.create({
  emptyText: {
    alignSelf: "center",
  },
});
