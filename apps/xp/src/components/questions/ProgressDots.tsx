import { StyleSheet, View } from "react-native";
import { AppButton } from "../AppButton";
import { AppText } from "../AppText";
import { ProgressQuestion } from "@/types/api";
import { questionStyles } from "./questionStyles";

type ProgressDotsProps = {
  questions: ProgressQuestion[];
  currentQuestionId: string;
  onClose?: () => void;
};

function getDotState(question: ProgressQuestion) {
  if (question.answer === null) {
    return "unanswered";
  }
  if (question.answer.isCorrect === true) {
    return "correct";
  }
  if (question.answer.isCorrect === false) {
    return "wrong";
  }
  return "pending";
}

export function ProgressDots({
  questions,
  currentQuestionId,
  onClose,
}: ProgressDotsProps) {
  return (
    <View style={styles.header}>
      {onClose ? (
        <View style={styles.closeButtonContainer}>
          <AppButton
            title="✕"
            testID="worksheet-back-button"
            accessibilityLabel="Back to home"
            accessibilityHint="Returns to Home"
            hitSlop={8}
            onPress={onClose}
            style={styles.closeButton}
          />
        </View>
      ) : null}
      <View style={styles.container}>
        {questions.map((question, index) => {
          const state = getDotState(question);
          const isCurrent = currentQuestionId === question.id;
          const stateLabel = state === "pending" ? "pending grade" : state;
          const letter =
            state === "correct"
              ? "✓"
              : state === "wrong"
                ? "✗"
                : state === "pending"
                  ? "?"
                  : null;
          return (
            <View
              key={question.id}
              accessible
              accessibilityLabel={`Question ${index + 1} of ${questions.length}, ${
                isCurrent ? "current" : stateLabel
              }`}
              style={[
                styles.dot,
                isCurrent && styles.currentDot,
                state === "correct" && questionStyles.correct,
                state === "wrong" && questionStyles.wrong,
                state === "pending" && styles.pending,
              ]}
            >
              {letter ? (
                <AppText
                  style={[styles.letter, isCurrent && styles.currentLetter]}
                >
                  {letter}
                </AppText>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    position: "relative",
    minHeight: 60,
    justifyContent: "center",
  },
  closeButtonContainer: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 12,
    zIndex: 1,
    justifyContent: "center",
  },
  closeButton: {
    width: 32,
    height: 32,
    minHeight: 32,
    paddingVertical: 0,
    paddingHorizontal: 0,
  },
  container: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 60,
  },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
  },
  currentDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderStyle: "solid",
    opacity: 0.8,
  },
  pending: {
    borderColor: "#9CA3AF",
    backgroundColor: "#F3F4F6",
  },
  letter: {
    fontWeight: "600",
    fontSize: 9,
    opacity: 0.4,
  },
  currentLetter: {
    fontWeight: "900",
    opacity: 0.75,
  },
});
