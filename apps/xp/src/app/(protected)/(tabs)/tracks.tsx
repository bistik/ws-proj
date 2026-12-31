import { AppText } from "@/components/AppText";
import { EmptyView } from "@/components/status/EmptyView";
import { ErrorView } from "@/components/status/ErrorView";
import { LoadingView } from "@/components/status/LoadingView";
import { TrackAssignmentPendingRow } from "@/components/tracks/TrackAssignmentPendingRow";
import { TrackAssignmentRow } from "@/components/tracks/TrackAssignmentRow";
import { useAcceptTrackAssignment } from "@/hooks/mutations/use-accept-track-assignment";
import { useDeclineTrackAssignment } from "@/hooks/mutations/use-decline-track-assignment";
import { useSelectTrackAssignment } from "@/hooks/mutations/use-select-track-assignment";
import { useTrackAssignments } from "@/hooks/queries/use-track-assignments";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function TracksScreen() {
  const { data, isPending, isError, error, refetch } = useTrackAssignments();
  const selectTrack = useSelectTrackAssignment();
  const acceptTrack = useAcceptTrackAssignment();
  const declineTrack = useDeclineTrackAssignment();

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
  const pending = assignments.filter(
    (assignment) => assignment.status === "pending",
  );
  const accepted = assignments.filter(
    (assignment) => assignment.status === "accepted",
  );

  if (assignments.length === 0) {
    return <EmptyView message="No track assignments yet" />;
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <AppText style={styles.title}>Your tracks</AppText>
        <View style={styles.list}>
          {pending.map((assignment) => (
            <TrackAssignmentPendingRow
              key={assignment.id}
              assignment={assignment}
              isPending={acceptTrack.isPending || declineTrack.isPending}
              onAccept={() => acceptTrack.mutate(assignment.id)}
              onDecline={() => declineTrack.mutate(assignment.id)}
            />
          ))}
        </View>
        <View style={styles.list}>
          {accepted.map((assignment) => (
            <TrackAssignmentRow
              key={assignment.id}
              assignment={assignment}
              isPending={selectTrack.isPending}
              onSelect={() => selectTrack.mutate(assignment.id)}
            />
          ))}
        </View>
        {acceptTrack.isError ? (
          <AppText style={styles.error}>{acceptTrack.error.message}</AppText>
        ) : null}
        {declineTrack.isError ? (
          <AppText style={styles.error}>{declineTrack.error.message}</AppText>
        ) : null}
        {selectTrack.isError ? (
          <AppText style={styles.error}>{selectTrack.error.message}</AppText>
        ) : null}
      </ScrollView>
    </SafeAreaView>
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
  error: {
    color: "#b91c1c",
  },
});
