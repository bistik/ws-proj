import { AppText } from "@/components/AppText";
import { EmptyView } from "@/components/status/EmptyView";
import { ErrorView } from "@/components/status/ErrorView";
import { LoadingView } from "@/components/status/LoadingView";
import { useLatestTrackAssignment } from "@/hooks/queries/use-track-assignments";
import { useWorksheetProgress } from "@/hooks/queries/use-worksheet-progress";
import { Link } from "expo-router";
import { ComponentRef, forwardRef } from "react";
import {
  Pressable,
  PressableProps,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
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
                <WorksheetRow
                  key={worksheet.id}
                  worksheetId={worksheet.id}
                  title={worksheet.title}
                />
              ))}
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function WorksheetRow({
  worksheetId,
  title,
}: {
  worksheetId: string;
  title: string;
}) {
  const { data: progress } = useWorksheetProgress(worksheetId);
  const isCompleted =
    progress?.status === "submitted" || progress?.status === "graded";

  return (
    <Link
      href={{
        pathname: "/worksheets/[id]",
        params: { id: worksheetId },
      }}
      asChild
    >
      <WorksheetPressable
        accessibilityLabel={isCompleted ? `${title}, completed` : title}
      >
        <View style={styles.worksheetContent}>
          <AppText style={styles.worksheetTitle}>{title}</AppText>
          {isCompleted ? (
            <AppText style={styles.completedIcon}>✓</AppText>
          ) : null}
        </View>
      </WorksheetPressable>
    </Link>
  );
}

const WorksheetPressable = forwardRef<
  ComponentRef<typeof Pressable>,
  PressableProps
>(function WorksheetPressable({ children, ...props }, ref) {
  return (
    <Pressable
      {...props}
      ref={ref}
      style={({ pressed }) => [styles.worksheetRow, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
});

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
    gap: 8,
  },
  unitTitle: {
    fontSize: 18,
    fontWeight: "600",
  },
  worksheetRow: {
    minHeight: 48,
    justifyContent: "center",
    alignSelf: "stretch",
    paddingLeft: 16,
    paddingVertical: 8,
  },
  worksheetContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
  },
  worksheetTitle: {
    color: "blue",
    fontSize: 16,
  },
  completedIcon: {
    fontSize: 16,
  },
  pressed: {
    opacity: 0.6,
  },
});
