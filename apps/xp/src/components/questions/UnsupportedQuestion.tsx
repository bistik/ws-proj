import { AppText } from "@/components/AppText";
import { questionStyles } from "@/components/questions/questionStyles";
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
        <AppText style={questionStyles.prompt}>{question.promptText}</AppText>
      ) : null}
      <AppText>{label} questions are not supported yet.</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
});
