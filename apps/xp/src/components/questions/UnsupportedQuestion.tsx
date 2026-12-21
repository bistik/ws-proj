import { AppText } from "@/components/AppText";
import { ProgressQuestion, QuestionType } from "@/types/api";
import { StyleSheet, View } from "react-native";

type UnsupportedQuestionProps = {
  question: ProgressQuestion;
};

const questionTypeLabels: Record<QuestionType, string> = {
  short_text: "Short text",
  multi_text: "Multi text",
  single_choice: "Single choice",
  multiple_choice: "Multiple choice",
};

export function UnsupportedQuestion({ question }: UnsupportedQuestionProps) {
  const label = questionTypeLabels[question.questionType];

  return (
    <View style={styles.container}>
      {question.promptText !== null ? (
        <AppText>{question.promptText}</AppText>
      ) : null}
      <AppText>{label} questions are not supported yet.</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    alignItems: "center",
    gap: 12,
  },
});
