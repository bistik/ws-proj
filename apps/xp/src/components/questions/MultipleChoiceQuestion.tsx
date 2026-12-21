import { SafeAreaView } from "react-native-safe-area-context";
import { questionStyles } from "./questionStyles";
import { AppText } from "@/components/AppText";
import { AppButton } from "@/components/AppButton";

type MultipleChoiceQuestionProps = {
  question: string | null;
};
export function MultipleChoiceQuestion({
  question,
}: MultipleChoiceQuestionProps) {
  return (
    <SafeAreaView style={questionStyles.container}>
      <AppText>{question}</AppText>
      <AppButton title="Check" onPress={() => {}} disabled={true} />
    </SafeAreaView>
  );
}
