import { TrackAssignment } from "@/types/api";
import { Pressable, StyleSheet } from "react-native";
import { AppText } from "@/components/AppText";

export function TrackAssignmentRow({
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
        isCurrent ? `${assignment.trackTitle}, current` : assignment.trackTitle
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
});
