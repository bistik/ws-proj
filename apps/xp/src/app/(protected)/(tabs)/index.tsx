import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import { ListEmptyComponent } from "@/components/ListEmptyComponent";
import { useLatestTrack } from "@/hooks/queries/use-latest-track";
import { Link } from "expo-router";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function Index() {
  const {
    data: latestTrack,
    isPending,
    isError,
    error,
    refetch,
  } = useLatestTrack();

  if (isPending) {
    return (
      <SafeAreaView style={[styles.screen, styles.content]}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  if (isError) {
    return (
      <SafeAreaView style={[styles.screen, styles.content]}>
        <AppText>Failed to load Track</AppText>
        <AppText>{error.message}</AppText>
        <AppButton title="Retry" onPress={() => refetch()} />
      </SafeAreaView>
    );
  }

  if (!latestTrack) {
    return (
      <SafeAreaView style={styles.screen}>
        <ListEmptyComponent />
      </SafeAreaView>
    );
  }

  if (latestTrack.units.length === 0) {
    return (
      <SafeAreaView style={[styles.screen, styles.content]}>
        <AppText>Track is empty</AppText>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <AppText>{latestTrack.trackTitle}</AppText>
        {latestTrack.units.map((unit) => (
          <View key={unit.id} style={styles.padLeft}>
            <AppText>{unit.title}</AppText>
            {unit.worksheets.map((worksheet) => (
              <Link
                key={worksheet.id}
                href={{
                  pathname: "/worksheets/[id]",
                  params: { id: worksheet.id },
                }}
                style={styles.padLeft}
                asChild
              >
                <Pressable
                  style={({ pressed }) => [
                    styles.worksheetRow,
                    pressed && styles.pressed,
                  ]}
                >
                  <AppText style={styles.worksheetLink}>
                    {worksheet.title}
                  </AppText>
                </Pressable>
              </Link>
            ))}
          </View>
        ))}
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
    marginTop: 48,
    gap: 12,
  },
  padLeft: {
    paddingLeft: 32,
    fontSize: 18,
  },
  worksheetLink: {
    color: "blue",
    fontSize: 18,
  },
  pressed: {
    opacity: 0.6,
  },
  worksheetRow: {
    color: "blue",
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 4,
  },
});
