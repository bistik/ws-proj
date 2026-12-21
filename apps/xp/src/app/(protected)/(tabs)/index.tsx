import { AppText } from "@/components/AppText";
import { EmptyView } from "@/components/status/EmptyView";
import { ErrorView } from "@/components/status/ErrorView";
import { LoadingView } from "@/components/status/LoadingView";
import { useLatestTrackAssignment } from "@/hooks/queries/use-track-assignments";
import { Link } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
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
    return <LoadingView testId="home-loading-indicator" />;
  }

  if (isError) {
    return (
      <ErrorView
        message="Failed to load track outline"
        error={error}
        onRetry={() => refetch()}
      />
    );
  }

  if (!trackOutline) {
    return <EmptyView message="No track assignment yet" />;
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
                <Link
                  key={worksheet.id}
                  href={{
                    pathname: "/worksheets/[id]",
                    params: { id: worksheet.id },
                  }}
                  asChild
                >
                  <Pressable
                    style={({ pressed }) => [
                      styles.worksheetRow,
                      pressed && styles.pressed,
                    ]}
                  >
                    <AppText style={styles.worksheetTitle}>
                      {worksheet.title}
                    </AppText>
                  </Pressable>
                </Link>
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
    paddingVertical: 4,
  },
  worksheetTitle: {
    color: "blue",
    fontSize: 16,
  },
  pressed: {
    opacity: 0.6,
  },
});
