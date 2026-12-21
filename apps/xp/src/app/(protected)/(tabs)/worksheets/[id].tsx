import { ApiError } from "@/api/client";
import { AppText } from "@/components/AppText";
import { MultipleChoiceQuestion } from "@/components/questions/MultipleChoiceQuestion";
import { MultiTextQuestion } from "@/components/questions/MultiTextQuestion";
import { questionStyles } from "@/components/questions/questionStyles";
import { ShortTextQuestion } from "@/components/questions/ShortTextQuestion";
import { SingleChoiceQuestion } from "@/components/questions/SingleChoiceQuestion";
import { EmptyView } from "@/components/status/EmptyView";
import { ErrorView } from "@/components/status/ErrorView";
import { LoadingView } from "@/components/status/LoadingView";
import { useAnswerQuestion } from "@/hooks/mutations/use-answer-question";
import { useWorksheetProgress } from "@/hooks/queries/use-worksheet-progress";
import { AnswerInput } from "@/types/api";
import { useLocalSearchParams } from "expo-router";
import { ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type QuestionMode = "answer" | "review";

export default function IdScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    data: worksheet,
    isPending,
    isError,
    error,
    refetch,
  } = useWorksheetProgress(id);
  const answerQuestion = useAnswerQuestion(id);

  function handleSubmit(questionId: string, input: AnswerInput) {
    answerQuestion.mutate(
      { questionId, input },
      {
        onError: (error: Error) => {
          if (
            error instanceof ApiError &&
            error.status === 409 &&
            (error.message === "Question already answered" ||
              error.message === "Submission is not in_progress")
          ) {
            refetch();
          }
        },
      },
    );
  }

  if (isPending) {
    return <LoadingView testId="worksheet-id-loading-indicator" />;
  }

  if (isError) {
    return (
      <ErrorView
        message="Failed to load worksheet"
        error={error}
        onRetry={() => refetch()}
      />
    );
  }

  if (!worksheet) {
    return <EmptyView message="No worksheet loaded" />;
  }

  const currentQuestion = worksheet.questions.find((q) => q.answer === null);
  const mode: QuestionMode = currentQuestion ? "answer" : "review";

  if (mode === "answer" && currentQuestion) {
    switch (currentQuestion.questionType) {
      case "multiple_choice":
        return <MultipleChoiceQuestion question={currentQuestion.promptText} />;
      case "single_choice":
        return (
          <SafeAreaView style={questionStyles.screen}>
            <ScrollView contentContainerStyle={questionStyles.container}>
              <SingleChoiceQuestion
                question={currentQuestion}
                isPending={answerQuestion.isPending}
                errorMessage={answerQuestion.error?.message}
                onSubmit={(optionIds) =>
                  handleSubmit(currentQuestion.id, { optionIds })
                }
                mode="answer"
              />
            </ScrollView>
          </SafeAreaView>
        );
      case "multi_text":
        return <MultiTextQuestion question={currentQuestion.promptText} />;
      case "short_text":
        return <ShortTextQuestion question={currentQuestion.promptText} />;
      default:
        return <EmptyView message="Unsupported question type" />;
    }
  }
  if (mode === "review") {
    return (
      <SafeAreaView style={questionStyles.screen}>
        <ScrollView contentContainerStyle={questionStyles.container}>
          <AppText>
            Score: {worksheet.totalScore} / {worksheet.maxScore}
          </AppText>
          {worksheet.questions.map((question) => (
            <SingleChoiceQuestion
              key={question.id}
              question={question}
              mode="review"
            />
          ))}
        </ScrollView>
      </SafeAreaView>
    );
  }
}
