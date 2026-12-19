import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import { useTrackAssignments } from "@/hooks/queries/use-track-assignments";
import { ActivityIndicator, FlatList, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

function ListEmptyComponent() {
  return <AppText style={styles.emptyText}>No active track</AppText>;
}

export default function Index() {
  const {
    data: trackAssignmentList,
    isPending,
    isError,
    error,
    refetch,
  } = useTrackAssignments();

  if (isPending) {
    return (
      <SafeAreaView style={styles.container}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  if (isError) {
    return (
      <SafeAreaView style={styles.container}>
        <AppText>Failed to load Track</AppText>
        <AppText>{error.message}</AppText>
        <AppButton title="Retry" onPress={() => refetch()} />
      </SafeAreaView>
    );
  }

  const assignments = trackAssignmentList?.assignments ?? [];

  return (
    <SafeAreaView style={styles.container}>
      <FlatList
        data={assignments}
        keyExtractor={(item) => item.id}
        renderItem={({ item: trackAssignment }) => (
          <AppText>{trackAssignment.trackTitle}</AppText>
        )}
        ListEmptyComponent={ListEmptyComponent}
        style={styles.list}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  list: {
    alignSelf: "stretch",
  },
  emptyText: {
    alignSelf: "center",
  },
});
