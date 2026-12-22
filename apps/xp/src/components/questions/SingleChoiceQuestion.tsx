import { AppText } from "@/components/AppText";
import { AppButton } from "@/components/AppButton";
import { questionStyles } from "@/components/questions/questionStyles";
import { ProgressQuestion } from "@/types/api";
import { useState } from "react";
import { Pressable, View } from "react-native";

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
    <View style={questionStyles.containerQuestion}>
      <View style={questionStyles.question}>
        {question.promptText !== null ? (
          <AppText style={questionStyles.prompt}>{question.promptText}</AppText>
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
              style={({ pressed }) => [
                questionStyles.option,
                selected && questionStyles.selected,
                correct && questionStyles.correct,
                wrong && questionStyles.wrong,
                pressed && questionStyles.pressed,
              ]}
            >
              <AppText>{option.label}</AppText>
              {mark ? (
                <AppText style={questionStyles.mark}>{mark}</AppText>
              ) : null}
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
