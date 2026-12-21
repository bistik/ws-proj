import { AppText } from "@/components/AppText";
import { AppButton } from "@/components/AppButton";
import { questionStyles } from "@/components/questions/questionStyles";
import { ProgressQuestion } from "@/types/api";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

type SingleChoiceQuestionProps = {
  question: ProgressQuestion;
  isPending?: boolean;
  errorMessage?: string;
  onSubmit?: (optionIds: string[]) => void;
  mode: "answer" | "review";
};

export function SingleChoiceQuestion({
  question,
  isPending,
  errorMessage,
  onSubmit,
  mode,
}: SingleChoiceQuestionProps) {
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const answer = question.answer;
  // An answered question stays locked. Review mode also locks an
  // unanswered question, for example one added after the submission.
  const locked = mode === "review" || answer !== null;
  const activeOptionId =
    mode === "review"
      ? (answer?.selectedOptionIds[0] ?? null)
      : (answer?.selectedOptionIds[0] ?? selectedOptionId);
  const correctOptionIds = answer?.correctOptionIds ?? [];

  function handleSubmit() {
    if (locked || selectedOptionId === null || !onSubmit) {
      return;
    }
    onSubmit([selectedOptionId]);
  }

  return (
    <View style={styles.container}>
      <View style={styles.question}>
        {question.promptText !== null ? (
          <AppText style={questionStyles.prompt}>
            {question.promptText}
          </AppText>
        ) : null}

        {question.options.map((option) => {
          const selected = activeOptionId === option.id;
          const correct = locked && correctOptionIds.includes(option.id);
          const wrong = locked && selected && !correct;
          const mark = correct ? "✓" : wrong ? "✗" : null;

          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled: locked }}
              disabled={locked}
              onPress={() => setSelectedOptionId(option.id)}
              style={[
                styles.option,
                selected && styles.selected,
                correct && styles.correct,
                wrong && styles.wrong,
              ]}
            >
              <AppText>{option.label}</AppText>
              {mark ? <AppText style={styles.mark}>{mark}</AppText> : null}
            </Pressable>
          );
        })}

        {errorMessage ? <AppText>{errorMessage}</AppText> : null}
      </View>

      {locked ? null : (
        <AppButton
          title="Submit"
          onPress={handleSubmit}
          disabled={isPending || selectedOptionId === null}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    flexGrow: 1,
    alignItems: "center",
    gap: 12,
  },
  question: {
    width: "100%",
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  option: {
    width: "100%",
    padding: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  selected: {
    borderColor: "#4052d6",
    backgroundColor: "#EEF2FF",
  },
  correct: {
    borderColor: "#15803d",
    backgroundColor: "#DCFCE7",
  },
  wrong: {
    borderColor: "#b91c1c",
    backgroundColor: "#FEE2E2",
  },
  mark: {
    fontSize: 20,
    fontWeight: "bold",
  },
});
