import { StyleSheet, View } from "react-native";
import { questionStyles } from "@/components/questions/questionStyles";
import { getWidthStyle } from "@/components/questions/utils";
import { ProgressQuestion } from "@/types/api";
import { AppText } from "@/components/AppText";
import { AppTextField } from "@/components/AppTextField";
import { useState } from "react";
import type { SingleTextAnswer } from "@/components/questions/SingleTextQuestion";
import { AppButton } from "@/components/AppButton";

type MultiTextAnswer = {
  answers: SingleTextAnswer[];
};

type MultiTextQuestionProps = {
  question: ProgressQuestion;
  isPending?: boolean;
  errorMessage?: string;
  onSubmit?: (answer: MultiTextAnswer) => void;
  mode: "review" | "answer";
};

type AnswerRow = {
  answerText: string;
  index: number;
};

export function MultiTextQuestion({
  question,
  mode,
  onSubmit,
  isPending,
  errorMessage,
}: MultiTextQuestionProps) {
  const [answerTexts, setAnswerTexts] = useState<AnswerRow[]>([]);
  const locked = mode === "review" || question.answer !== null;
  const savedAnswers = question.answer?.answers ?? [];
  const orderedSlots = [...question.answerSlots].sort(
    (first, second) => first.slotIndex - second.slotIndex,
  );

  const filledAnswers = orderedSlots
    .map((slot) => {
      const row = answerTexts.find((item) => item.index === slot.slotIndex);
      return {
        slotId: slot.id,
        answerText: row?.answerText ?? "",
      };
    })
    .filter((row) => row.answerText.trim().length > 0);
  const canSubmit = !locked && filledAnswers.length > 0;

  function handleChangeText(slotIndex: number, text: string) {
    setAnswerTexts((rows) => {
      const row = rows.find((item) => item.index === slotIndex);
      if (row) {
        return rows.map((item) =>
          item.index === slotIndex ? { ...item, answerText: text } : item,
        );
      }
      return [...rows, { index: slotIndex, answerText: text }];
    });
  }

  function handleSubmit() {
    if (locked || !onSubmit || isPending || !canSubmit) {
      return;
    }
    onSubmit({ answers: filledAnswers });
  }

  return (
    <View style={questionStyles.containerQuestion}>
      <View style={questionStyles.question}>
        {question.promptText !== null ? (
          <AppText style={questionStyles.prompt}>{question.promptText}</AppText>
        ) : null}

        {orderedSlots.map((slot) => {
          const answer = answerTexts.find(
            (answer) => answer.index === slot.slotIndex,
          );
          const answerText = answer?.answerText ?? "";
          const savedAnswer = savedAnswers.find(
            (item) => item.slotId === slot.id,
          );
          const shownText = locked
            ? (savedAnswer?.answerText ?? answerText)
            : answerText;
          const expectedAnswer = question.answer?.expectedAnswers.find(
            (item) => item.slotId === slot.id,
          )?.expectedAnswer;
          const missingGradableSlot =
            mode === "review" &&
            question.answer !== null &&
            savedAnswer === undefined &&
            (expectedAnswer?.trim() ?? "").length > 0;
          const correct = locked && savedAnswer?.isSlotCorrect === true;
          const wrong =
            locked &&
            (savedAnswer?.isSlotCorrect === false || missingGradableSlot);
          const gradeMark = locked
            ? correct
              ? "✓"
              : wrong
                ? "✗"
                : null
            : null;
          return (
            <View key={slot.id} style={styles.slotGroup}>
              <View style={styles.slotRow}>
                <AppTextField
                  label={slot?.slotLabel ?? undefined}
                  containerStyle={[
                    questionStyles.fieldContainer,
                    getWidthStyle(slot.fieldSize),
                  ]}
                  style={[
                    questionStyles.input,
                    correct && questionStyles.correct,
                    wrong && questionStyles.wrong,
                  ]}
                  value={shownText}
                  onChangeText={(text) =>
                    handleChangeText(slot.slotIndex, text)
                  }
                  editable={!locked}
                  keyboardType={
                    slot.answerFormat === "number" ? "numeric" : "default"
                  }
                />
                {gradeMark ? (
                  <AppText
                    accessibilityLabel={correct ? "Correct" : "Incorrect"}
                    style={[
                      questionStyles.gradeMark,
                      correct
                        ? questionStyles.correctMark
                        : questionStyles.wrongMark,
                    ]}
                  >
                    {gradeMark}
                  </AppText>
                ) : null}
              </View>
              {locked && wrong && expectedAnswer ? (
                <AppText style={styles.expectedAnswer}>
                  {`Correct answer: ${expectedAnswer}`}
                </AppText>
              ) : null}
            </View>
          );
        })}
      </View>
      {errorMessage ? <AppText>{errorMessage}</AppText> : null}
      {locked ? null : (
        <AppButton
          title="Submit"
          onPress={handleSubmit}
          disabled={isPending || !canSubmit}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  slotGroup: {
    width: "100%",
    alignItems: "center",
    gap: 6,
  },
  slotRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  expectedAnswer: {
    maxWidth: "80%",
    textAlign: "center",
  },
});
