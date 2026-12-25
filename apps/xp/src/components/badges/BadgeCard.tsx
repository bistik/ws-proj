import { AppText } from "@/components/AppText";
import type { BadgeEarning } from "@/types/api";
import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

type BadgeCardProps = {
  badge: BadgeEarning;
};

export function BadgeCard({ badge }: BadgeCardProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageFailed = failedUrl === badge.url;
  const accessibilityLabel =
    badge.count > 1
      ? `${badge.title}, earned ${badge.count} times`
      : badge.title;

  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      testID={`badge-card-${badge.id}`}
      style={styles.card}
    >
      {imageFailed ? (
        <View testID={`badge-fallback-${badge.id}`} style={styles.fallback}>
          <AppText style={styles.fallbackTitle} numberOfLines={2}>
            {badge.title}
          </AppText>
        </View>
      ) : (
        <>
          <Image
            source={badge.url}
            style={styles.image}
            testID={`badge-image-${badge.id}`}
            onError={() => setFailedUrl(badge.url)}
          />
          <AppText style={styles.title} numberOfLines={2}>
            {badge.title}
          </AppText>
        </>
      )}
      {badge.count > 1 ? (
        <AppText style={styles.count}>×{badge.count}</AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "48%",
    minHeight: 184,
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
  },
  image: {
    width: 80,
    height: 80,
  },
  fallback: {
    width: 80,
    height: 80,
    alignItems: "center",
    justifyContent: "center",
    padding: 4,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
  },
  fallbackTitle: {
    fontSize: 12,
    textAlign: "center",
  },
  title: {
    fontSize: 16,
    fontWeight: "600",
    textAlign: "center",
  },
  count: {
    marginTop: "auto",
    fontSize: 14,
  },
});
