import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import { ListEmptyComponent } from "@/components/ListEmptyComponent";
import { useLatestTrackAssignment } from "@/hooks/queries/use-track-assignments";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function Index() {
  const {
    data: trackOutline,
    isPending,
    isError,
    error,
    refetch,
  } = useLatestTrackAssignment();

  if (isPending) {
    return (
      <SafeAreaView style={[styles.screen, styles.centered]}>
        <ActivityIndicator testID="home-loading-indicator" size="large" />
      </SafeAreaView>
    );
  }

  if (isError) {
    return (
      <SafeAreaView style={[styles.screen, styles.centered]}>
        <AppText>Failed to load track outline</AppText>
        <AppText>{error.message}</AppText>
        <AppButton title="Retry" onPress={() => refetch()} />
      </SafeAreaView>
    );
  }

  if (!trackOutline) {
    return (
      <SafeAreaView style={[styles.screen, styles.centered]}>
        <ListEmptyComponent />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <AppText style={styles.trackTitle}>{trackOutline.trackTitle}</AppText>
        {trackOutline.units.length === 0 ? (
          <AppText>This track has no units yet.</AppText>
        ) : (
          trackOutline.units.map((unit) => (
            <View key={unit.id} style={styles.unit}>
              <AppText style={styles.unitTitle}>{unit.title}</AppText>
              {unit.worksheets.map((worksheet) => (
                <View key={worksheet.id} style={styles.worksheetRow}>
                  <AppText style={styles.worksheetTitle}>
                    {worksheet.title}
                  </AppText>
                </View>
              ))}
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  centered: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    gap: 12,
  },
  content: {
    paddingHorizontal: 12,
    marginTop: 48,
    gap: 12,
  },
  trackTitle: {
    fontSize: 24,
    fontWeight: "600",
  },
  unit: {
    paddingLeft: 16,
    gap: 4,
  },
  unitTitle: {
    fontSize: 18,
    fontWeight: "600",
  },
  worksheetRow: {
    paddingLeft: 16,
  },
  worksheetTitle: {
    fontSize: 16,
  },
});
