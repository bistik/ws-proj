import { TrackAssignment } from "@/types/api";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/components/AppText";
import { AppButton } from "@/components/AppButton";

type TrackAssignmentPendingRowProps = {
  assignment: TrackAssignment;
  isPending: boolean;
  onAccept: () => void;
  onDecline: () => void;
};

export function TrackAssignmentPendingRow({
  assignment,
  isPending,
  onAccept,
  onDecline,
}: TrackAssignmentPendingRowProps) {
  return (
    <View style={styles.row}>
      <AppText style={styles.pendingTitle} numberOfLines={1}>
        {assignment.trackTitle}
      </AppText>
      <View style={styles.actions}>
        <AppButton
          title="Accept"
          style={styles.smallButton}
          disabled={isPending}
          onPress={onAccept}
        />
        <AppButton
          title="Decline"
          style={styles.smallButton}
          disabled={isPending}
          onPress={onDecline}
        />
      </View>
    </View>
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
  pendingTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 18,
    fontWeight: "600",
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 0,
  },
  smallButton: {
    minHeight: 36,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
});
