import { ApiError } from "@/api/client";
import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import {
  CompletionResult,
  WorksheetCompletion,
} from "@/components/badges/WorksheetCompletion";
import { MultiChoiceQuestion } from "@/components/questions/MultiChoiceQuestion";
import { MultiTextQuestion } from "@/components/questions/MultiTextQuestion";
import { questionStyles } from "@/components/questions/questionStyles";
import { SingleChoiceQuestion } from "@/components/questions/SingleChoiceQuestion";
import { SingleTextQuestion } from "@/components/questions/SingleTextQuestion";
import { UnsupportedQuestion } from "@/components/questions/UnsupportedQuestion";
import { EmptyView } from "@/components/status/EmptyView";
import { ErrorView } from "@/components/status/ErrorView";
import { LoadingView } from "@/components/status/LoadingView";
import { useAnswerQuestion } from "@/hooks/mutations/use-answer-question";
import { useWorksheetProgress } from "@/hooks/queries/use-worksheet-progress";
import { AnswerInput, AnswerResponse, ProgressQuestion } from "@/types/api";
import * as ExpoRouter from "expo-router";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

// Fallback for test mocks that only expose the route helpers.
const useFocusEffect =
  ExpoRouter.useFocusEffect ??
  ((effect: () => void) => {
    useEffect(effect, [effect]);
  });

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
  const [closedForId, setClosedForId] = useState<string | null>(null);
  const [completionResult, setCompletionResult] =
    useState<CompletionResult | null>(null);

  useFocusEffect(
    useCallback(() => {
      setReviewIndex(0);
      setClosedForId(null);
      setCompletionResult(null);
    }, []),
  );

  function handleSubmit(questionId: string, input: AnswerInput) {
    answerQuestion.mutate(
      { questionId, input },
      {
        onError: (error: Error) => {
          if (error instanceof ApiError && error.status === 409) {
            if (error.message === "Submission is not in_progress") {
              setClosedForId(id);
            }
            if (
              error.message === "Question already answered" ||
              error.message === "Submission is not in_progress"
            ) {
              void refetch().then(
                () => answerQuestion.reset(),
                () => answerQuestion.reset(),
              );
            }
          }
        },
        onSuccess: (response: AnswerResponse) => {
          if (
            response.progress.answeredCount === response.progress.questionCount
          ) {
            setCompletionResult({
              correctCount: response.progress.correctCount,
              questionCount: response.progress.questionCount,
              award: response.award,
            });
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
      case "short_text":
        return (
          <SingleTextQuestion
            key={question.id}
            question={question}
            mode="review"
          />
        );
      case "multi_text":
        return (
          <MultiTextQuestion
            key={question.id}
            question={question}
            mode="review"
          />
        );
      case "multiple_choice":
        return (
          <MultiChoiceQuestion
            key={question.id}
            question={question}
            mode="review"
          />
        );
      default:
        return <UnsupportedQuestion key={question.id} question={question} />;
    }
  }

  function renderAnswerQuestion(question: ProgressQuestion) {
    switch (question.questionType) {
      case "single_choice":
        return (
          <SingleChoiceQuestion
            key={question.id}
            question={question}
            isPending={answerQuestion.isPending}
            errorMessage={answerQuestion.error?.message}
            onSubmit={(optionIds) => handleSubmit(question.id, { optionIds })}
            mode="answer"
          />
        );
      case "short_text":
        return (
          <SingleTextQuestion
            key={question.id}
            question={question}
            isPending={answerQuestion.isPending}
            errorMessage={answerQuestion.error?.message}
            onSubmit={(answer) =>
              handleSubmit(question.id, { answers: [answer] })
            }
            mode="answer"
          />
        );
      case "multi_text":
        return (
          <MultiTextQuestion
            key={question.id}
            question={question}
            isPending={answerQuestion.isPending}
            errorMessage={answerQuestion.error?.message}
            onSubmit={(answer) => handleSubmit(question.id, answer)}
            mode="answer"
          />
        );
      case "multiple_choice":
        return (
          <MultiChoiceQuestion
            key={question.id}
            question={question}
            isPending={answerQuestion.isPending}
            errorMessage={answerQuestion.error?.message}
            onSubmit={(optionIds) => handleSubmit(question.id, { optionIds })}
            mode="answer"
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

  // A finished submission stays in review mode when the worksheet
  // gets a new unanswered question after the submission closed.
  const isSubmissionClosed =
    closedForId === id ||
    worksheet.status === "submitted" ||
    worksheet.status === "graded";
  const currentQuestion = isSubmissionClosed
    ? undefined
    : worksheet.questions.find((q) => q.answer === null);
  const mode: QuestionMode = currentQuestion ? "answer" : "review";
  const orderedQuestions = [...worksheet.questions].sort(
    (a, b) => a.position - b.position,
  );

  if (completionResult) {
    return (
      <SafeAreaView style={questionStyles.screen}>
        <WorksheetCompletion
          completionResult={completionResult}
          onReview={() => {
            setReviewIndex(0);
            setCompletionResult(null);
          }}
          onHome={() => router.replace("/")}
        />
      </SafeAreaView>
    );
  }
  if (mode === "answer" && currentQuestion) {
    const currentIndex = Math.max(
      orderedQuestions.findIndex((q) => q.id === currentQuestion.id),
      0,
    );
    const position = (
      <AppText style={styles.position}>
        {currentIndex + 1} of {orderedQuestions.length}
      </AppText>
    );

    return (
      <SafeAreaView style={questionStyles.screen}>
        {position}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={questionStyles.container}
        >
          {renderAnswerQuestion(currentQuestion)}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (mode === "review") {
    const currentIndex = Math.min(reviewIndex, orderedQuestions.length - 1);
    const reviewQuestion = orderedQuestions[currentIndex];
    const isLast = currentIndex === orderedQuestions.length - 1;

    return (
      <SafeAreaView style={questionStyles.screen}>
        <AppText style={styles.position}>
          {currentIndex + 1} of {orderedQuestions.length}
        </AppText>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={questionStyles.container}
        >
          {reviewQuestion ? renderReviewQuestion(reviewQuestion) : null}
          {isLast ? (
            <AppButton title="Home" onPress={() => router.replace("/")} />
          ) : (
            <AppButton
              title="Next"
              onPress={() => setReviewIndex(currentIndex + 1)}
            />
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }
}

const styles = StyleSheet.create({
  position: {
    paddingTop: 12,
    textAlign: "center",
    fontSize: 16,
    color: "#6B7280",
  },
  scroll: {
    flex: 1,
  },
});
