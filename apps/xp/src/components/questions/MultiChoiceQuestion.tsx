import { ProgressQuestion } from "@/types/api";
import { Pressable, View } from "react-native";
import { questionStyles } from "@/components/questions/questionStyles";
import { AppText } from "@/components/AppText";
import { useState } from "react";
import { AppButton } from "../AppButton";

type MultiChoiceQuestionProps = {
  question: ProgressQuestion;
  isPending?: boolean;
  errorMessage?: string;
  onSubmit?: (optionIds: string[]) => void;
  mode: "answer" | "review";
};

export function MultiChoiceQuestion({
  question,
  isPending,
  errorMessage,
  onSubmit,
  mode,
}: MultiChoiceQuestionProps) {
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const answer = question.answer;
  const locked = mode === "review" || answer !== null;
  const activeOptionIds = answer?.selectedOptionIds ?? selectedOptionIds;
  const correctOptionIds = answer?.correctOptionIds ?? [];

  function handleSubmit() {
    if (locked || selectedOptionIds.length === 0 || !onSubmit) {
      return;
    }
    onSubmit(selectedOptionIds);
  }

  return (
    <View style={questionStyles.containerQuestion}>
      <View style={questionStyles.question}>
        {question.promptText !== null ? (
          <AppText style={questionStyles.prompt}>{question.promptText}</AppText>
        ) : null}

        {question.options.map((option) => {
          const selected = activeOptionIds.includes(option.id);
          const correct = locked && correctOptionIds.includes(option.id);
          const missed = correct && !selected;
          const wrong = locked && selected && !correct;
          const mark = correct ? "✓" : wrong ? "✗" : null;
          const accessibilityLabel = correct
            ? `${option.label}, correct, ${selected ? "selected" : "not selected"}`
            : undefined;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="checkbox"
              accessibilityLabel={accessibilityLabel}
              accessibilityState={{ checked: selected, disabled: locked }}
              disabled={locked}
              style={({ pressed }) => [
                questionStyles.option,
                selected && questionStyles.selected,
                correct && questionStyles.correct,
                missed && questionStyles.missedCorrect,
                wrong && questionStyles.wrong,
                pressed && questionStyles.pressed,
              ]}
              onPress={() =>
                setSelectedOptionIds((prev) =>
                  prev.includes(option.id)
                    ? prev.filter((id) => id !== option.id)
                    : [...prev, option.id],
                )
              }
            >
              <AppText>{option.label}</AppText>
              <View style={questionStyles.result}>
                {missed ? (
                  <AppText style={questionStyles.missedLabel}>Missed</AppText>
                ) : null}
                {mark ? (
                  <AppText style={questionStyles.mark}>{mark}</AppText>
                ) : null}
              </View>
            </Pressable>
          );
        })}

        {errorMessage ? <AppText>{errorMessage}</AppText> : null}
      </View>
      {locked ? null : (
        <AppButton
          title="Submit"
          onPress={handleSubmit}
          disabled={isPending || selectedOptionIds.length === 0}
        />
      )}
    </View>
  );
}
