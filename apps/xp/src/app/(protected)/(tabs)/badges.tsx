import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import { BadgeCard } from "@/components/badges/BadgeCard";
import { EmptyView } from "@/components/status/EmptyView";
import { ErrorView } from "@/components/status/ErrorView";
import { LoadingView } from "@/components/status/LoadingView";
import { useBadgeEarnings } from "@/hooks/queries/use-badge-earnings";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function BadgesScreen() {
  const {
    data,
    isPending,
    isError,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useBadgeEarnings();

  const badges = data
    ? Array.from(
        new Map(
          data.pages
            .flatMap((page) => page.badges)
            .map((badge) => [badge.id, badge] as const),
        ).values(),
      )
    : [];
  const total = data?.pages[0]?.total ?? 0;

  if (isPending) {
    return <LoadingView testId="badges-loading-indicator" />;
  }

  if (isError && !data) {
    return (
      <ErrorView
        message="Failed to load badges"
        error={error}
        onRetry={() => refetch()}
      />
    );
  }

  if (!data || total === 0) {
    return (
      <EmptyView message="No badges yet. Complete a worksheet to earn a badge." />
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <AppText style={styles.title}>Your badges</AppText>
        <View testID="badges-grid" style={styles.grid}>
          {badges.map((badge) => (
            <BadgeCard key={badge.id} badge={badge} />
          ))}
        </View>
        {isFetchNextPageError ? (
          <AppText>Could not load more badges.</AppText>
        ) : null}
        {hasNextPage ? (
          <AppButton
            title={
              isFetchingNextPage
                ? "Loading..."
                : isFetchNextPageError
                  ? "Retry"
                  : "Load more"
            }
            disabled={isFetchingNextPage}
            onPress={() => void fetchNextPage()}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 12,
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
});
