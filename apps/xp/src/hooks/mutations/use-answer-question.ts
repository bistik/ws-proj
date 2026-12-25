import { SubmissionsApi } from "@/api/endpoints/submissions";
import type { AnswerInput, WorksheetProgress } from "@/types/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";

type AnswerQuestionVariables = {
  questionId: string;
  input: AnswerInput;
};

function cleanAnswerInput(input: AnswerInput): AnswerInput {
  if ("optionIds" in input) {
    return { optionIds: input.optionIds };
  }
  return {
    answers: input.answers.filter((row) => row.answerText.trim().length > 0),
  };
}

export function useAnswerQuestion(worksheetId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ questionId, input }: AnswerQuestionVariables) =>
      SubmissionsApi.answerQuestion(
        worksheetId,
        questionId,
        cleanAnswerInput(input),
      ),
    onSuccess: (response) => {
      queryClient.setQueryData<WorksheetProgress>(
        ["worksheets", worksheetId, "progress"],
        (current) => {
          if (!current) {
            return current;
          }
          return {
            ...current,
            ...response.progress,
            earnedBadges: response.earnedBadges,
            questions: current.questions.map((question) =>
              question.id === response.question.id
                ? response.question
                : question,
            ),
          };
        },
      );
      if (response.award) {
        void queryClient.invalidateQueries({ queryKey: ["badge-earnings"] });
      }
      if (response.progress.answeredCount === response.progress.questionCount) {
        void queryClient.invalidateQueries({
          queryKey: ["track-assignments", "latest"],
        });
      }
    },
  });
}
