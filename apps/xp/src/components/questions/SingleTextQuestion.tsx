import { ProgressQuestion } from "@/types/api";
import { AppText } from "@/components/AppText";
import { AppTextField } from "@/components/AppTextField";
import { StyleSheet, View } from "react-native";
import { questionStyles } from "./questionStyles";
import { useState } from "react";
import { AppButton } from "../AppButton";

type SingleTextAnswer = {
  slotId: string;
  answerText: string;
};

type SingleTextQuestionProps = {
  question: ProgressQuestion;
  isPending?: boolean;
  errorMessage?: string;
  onSubmit?: (answer: SingleTextAnswer) => void;
  mode: "answer" | "review";
};

export function SingleTextQuestion({
  question,
  isPending,
  errorMessage,
  onSubmit,
  mode,
}: SingleTextQuestionProps) {
  const [answerText, setAnswerText] = useState<string>("");
  const slot = question.answerSlots[0];
  const savedAnswer = slot
    ? question.answer?.answers.find((item) => item.slotId === slot.id)
    : undefined;
  const expectedAnswer = slot
    ? question.answer?.expectedAnswers.find((item) => item.slotId === slot.id)
        ?.expectedAnswer
    : undefined;
  const locked = mode === "review" || question.answer !== null;
  const correct = locked && savedAnswer?.isSlotCorrect === true;
  const wrong = locked && savedAnswer?.isSlotCorrect === false;
  const shownAnswer = locked
    ? (savedAnswer?.answerText ?? answerText)
    : answerText;
  const gradeMark = locked
    ? savedAnswer?.isSlotCorrect === true
      ? "✓"
      : savedAnswer?.isSlotCorrect === false
        ? "✗"
        : null
    : null;

  function handleSubmit() {
    if (locked || !slot || !onSubmit || answerText.trim().length === 0) {
      return;
    }
    onSubmit({ slotId: slot.id, answerText });
  }
  return (
    <View style={questionStyles.containerQuestion}>
      <View style={questionStyles.question}>
        {question.promptText !== null ? (
          <AppText style={questionStyles.prompt}>{question.promptText}</AppText>
        ) : null}

        <AppTextField
          label={slot?.slotLabel ?? undefined}
          containerStyle={styles.fieldContainer}
          style={[
            styles.input,
            correct && styles.correct,
            wrong && styles.wrong,
          ]}
          value={shownAnswer}
          onChangeText={setAnswerText}
          editable={!locked}
        />

        {gradeMark ? (
          <AppText
            accessibilityLabel={correct ? "Correct" : "Incorrect"}
            style={[
              styles.gradeMark,
              correct ? styles.correctMark : styles.wrongMark,
            ]}
          >
            {gradeMark}
          </AppText>
        ) : null}

        {locked && wrong && expectedAnswer ? (
          <AppText>{`Correct answer: ${expectedAnswer}`}</AppText>
        ) : null}

        {errorMessage ? <AppText>{errorMessage}</AppText> : null}
      </View>
      {locked ? null : (
        <AppButton
          title="Submit"
          onPress={handleSubmit}
          disabled={isPending || answerText.trim().length === 0}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fieldContainer: {
    width: "50%",
    alignItems: "center",
  },
  input: {
    width: "100%",
    textAlign: "center",
  },
  gradeMark: {
    fontSize: 20,
    fontWeight: "bold",
    textAlign: "center",
  },
  correctMark: {
    color: "#15803d",
  },
  wrongMark: {
    color: "#b91c1c",
  },
  correct: {
    borderColor: "#15803d",
    backgroundColor: "#DCFCE7",
  },
  wrong: {
    borderColor: "#b91c1c",
    backgroundColor: "#FEE2E2",
  },
});
