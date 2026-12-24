import { ProgressBadge } from "@/types/api";
import { Image } from "expo-image";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { AppButton } from "../AppButton";
import { AppText } from "../AppText";
import { questionStyles } from "../questions/questionStyles";

export type CompletionResult = {
  correctCount: number;
  questionCount: number;
  award: ProgressBadge | null;
};

type WorksheetCompletionProps = {
  completionResult: CompletionResult;
  onReview: () => void;
  onHome: () => void;
};

function pickRandomMessage() {
  const congratsMessages = [
    "High five!",
    "Yay, you did it!",
    "Awesome work!",
    "All done, superstar!",
  ];
  const index = Math.floor(Math.random() * congratsMessages.length);
  return congratsMessages[index];
}

export function WorksheetCompletion({
  completionResult,
  onReview,
  onHome,
}: WorksheetCompletionProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const [message] = useState(pickRandomMessage);
  const badge = completionResult.award;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={questionStyles.container}
    >
      <AppText style={styles.congratsText}>{message}</AppText>
      {badge ? (
        imageFailed ? (
          <View
            style={[styles.imageSize, styles.fallback]}
            accessible
            accessibilityLabel="New badge"
          />
        ) : (
          <Image
            source={badge.url}
            style={styles.imageSize}
            onError={() => setImageFailed(true)}
            accessible
            accessibilityLabel="New badge"
          />
        )
      ) : null}
      <AppText>
        {completionResult.correctCount} of {completionResult.questionCount}
      </AppText>
      <AppButton title="Review answers" onPress={onReview} />
      <AppButton title="Home" onPress={onHome} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  imageSize: {
    width: 150,
    height: 150,
    marginVertical: 32,
  },
  fallback: {
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
  },
  congratsText: {
    fontSize: 32,
    fontWeight: "bold",
  },
});
