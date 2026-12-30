import { AppText } from "@/components/AppText";
import { EmptyView } from "@/components/status/EmptyView";
import { ErrorView } from "@/components/status/ErrorView";
import { LoadingView } from "@/components/status/LoadingView";
import { useSelectTrackAssignment } from "@/hooks/mutations/use-select-track-assignment";
import { useTrackAssignments } from "@/hooks/queries/use-track-assignments";
import type { TrackAssignment } from "@/types/api";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function TracksScreen() {
  const {
    data,
    isPending,
    isError,
    error,
    refetch,
  } = useTrackAssignments();
  const selectTrack = useSelectTrackAssignment();

  if (isPending) {
    return <LoadingView testId="tracks-loading-indicator" />;
  }

  if (isError) {
    return (
      <ErrorView
        message="Failed to load tracks"
        error={error}
        onRetry={() => refetch()}
      />
    );
  }

  const assignments = data?.assignments ?? [];

  if (assignments.length === 0) {
    return <EmptyView message="No track assignments yet" />;
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <AppText style={styles.title}>Your tracks</AppText>
        <View style={styles.list}>
          {assignments.map((assignment) => (
            <TrackAssignmentRow
              key={assignment.id}
              assignment={assignment}
              isPending={selectTrack.isPending}
              onSelect={() => selectTrack.mutate(assignment.id)}
            />
          ))}
        </View>
        {selectTrack.isError ? (
          <AppText style={styles.error}>{selectTrack.error.message}</AppText>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function TrackAssignmentRow({
  assignment,
  isPending,
  onSelect,
}: {
  assignment: TrackAssignment;
  isPending: boolean;
  onSelect: () => void;
}) {
  const isCurrent = assignment.isActive;

  return (
    <Pressable
      testID={`track-assignment-${assignment.id}`}
      accessibilityRole={isCurrent ? undefined : "button"}
      accessibilityLabel={
        isCurrent
          ? `${assignment.trackTitle}, current`
          : assignment.trackTitle
      }
      disabled={isCurrent || isPending}
      onPress={onSelect}
      style={({ pressed }) => [
        styles.row,
        pressed && !isCurrent && styles.pressed,
      ]}
    >
      <AppText style={styles.trackTitle}>{assignment.trackTitle}</AppText>
      {isCurrent ? (
        <AppText style={styles.currentLabel}>Current</AppText>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 12,
    marginTop: Platform.OS === "web" ? 80 : 48,
    gap: 12,
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
  },
  list: {
    gap: 8,
  },
  row: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 12,
  },
  trackTitle: {
    fontSize: 18,
    fontWeight: "600",
  },
  currentLabel: {
    color: "#2776f5",
    fontSize: 16,
    fontWeight: "600",
  },
  pressed: {
    opacity: 0.6,
  },
  error: {
    color: "#b91c1c",
  },
});
