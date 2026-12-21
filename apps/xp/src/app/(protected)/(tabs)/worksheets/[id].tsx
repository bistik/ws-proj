import { ApiError } from "@/api/client";
import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import { questionStyles } from "@/components/questions/questionStyles";
import { SingleChoiceQuestion } from "@/components/questions/SingleChoiceQuestion";
import { UnsupportedQuestion } from "@/components/questions/UnsupportedQuestion";
import { EmptyView } from "@/components/status/EmptyView";
import { ErrorView } from "@/components/status/ErrorView";
import { LoadingView } from "@/components/status/LoadingView";
import { useAnswerQuestion } from "@/hooks/mutations/use-answer-question";
import { useWorksheetProgress } from "@/hooks/queries/use-worksheet-progress";
import { AnswerInput, ProgressQuestion } from "@/types/api";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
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
  const [reviewIndex, setReviewIndex] = useState(0);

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
            void refetch().then(
              () => answerQuestion.reset(),
              () => answerQuestion.reset(),
            );
          }
        },
      },
    );
  }

  function renderReviewQuestion(question: ProgressQuestion) {
    switch (question.questionType) {
      case "single_choice":
        return (
          <SingleChoiceQuestion
            key={question.id}
            question={question}
            mode="review"
          />
        );
      default:
        return <UnsupportedQuestion key={question.id} question={question} />;
    }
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
    if (currentQuestion.questionType !== "single_choice") {
      return (
        <SafeAreaView style={questionStyles.screen}>
          <ScrollView contentContainerStyle={questionStyles.container}>
            <UnsupportedQuestion question={currentQuestion} />
          </ScrollView>
        </SafeAreaView>
      );
    }
    return (
      <SafeAreaView style={questionStyles.screen}>
        <ScrollView contentContainerStyle={questionStyles.container}>
          <SingleChoiceQuestion
            key={currentQuestion.id}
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
  }
  if (mode === "review") {
    const questions = [...worksheet.questions].sort(
      (a, b) => a.position - b.position,
    );
    const currentIndex = Math.min(reviewIndex, questions.length - 1);
    const reviewQuestion = questions[currentIndex];
    const isLast = currentIndex === questions.length - 1;

    return (
      <SafeAreaView style={questionStyles.screen}>
        <ScrollView contentContainerStyle={questionStyles.container}>
          <AppText>
            Score: {worksheet.totalScore} / {worksheet.maxScore}
          </AppText>
          {reviewQuestion ? renderReviewQuestion(reviewQuestion) : null}
          <AppButton
            title="Next"
            disabled={isLast}
            onPress={() => setReviewIndex(currentIndex + 1)}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }
}
