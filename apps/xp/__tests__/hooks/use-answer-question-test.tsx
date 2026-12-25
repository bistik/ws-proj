import { SubmissionsApi } from "@/api/endpoints/submissions";
import { useAnswerQuestion } from "@/hooks/mutations/use-answer-question";
import type { AnswerResponse, ProgressBadge } from "@/types/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

jest.mock("@/api/endpoints/submissions", () => ({
  SubmissionsApi: {
    answerQuestion: jest.fn(),
  },
}));

const mockAnswerQuestion = jest.mocked(SubmissionsApi.answerQuestion);

function createQueryClient() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  queryClient.setQueryData(["track-assignments", "latest"], {
    trackId: "track-1",
    trackTitle: "Math",
    units: [],
  });
  return queryClient;
}

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

function makeResponse(
  answeredCount: number,
  questionCount: number,
  award: ProgressBadge | null = null,
): AnswerResponse {
  return {
    question: {
      id: "question-1",
      position: 1,
      questionType: "single_choice",
      promptText: "Choose an option",
      promptImageUrl: null,
      options: [],
      answerSlots: [],
      answer: null,
    },
    progress: {
      correctCount: 1,
      answeredCount,
      questionCount,
    },
    earnedBadges: [],
    award,
  };
}

describe("useAnswerQuestion", () => {
  beforeEach(() => {
    mockAnswerQuestion.mockReset();
  });

  test("does not invalidate the track outline before the last answer", async () => {
    mockAnswerQuestion.mockResolvedValue(makeResponse(1, 2));
    const queryClient = createQueryClient();
    const { result } = await renderHook(
      () => useAnswerQuestion("worksheet-1"),
      { wrapper: createWrapper(queryClient) },
    );

    await act(async () => {
      await result.current.mutateAsync({
        questionId: "question-1",
        input: { optionIds: ["option-a"] },
      });
    });

    expect(
      queryClient.getQueryState(["track-assignments", "latest"])
        ?.isInvalidated,
    ).toBe(false);
  });

  test("invalidates the track outline after the last answer", async () => {
    mockAnswerQuestion.mockResolvedValue(makeResponse(2, 2));
    const queryClient = createQueryClient();
    const { result } = await renderHook(
      () => useAnswerQuestion("worksheet-1"),
      { wrapper: createWrapper(queryClient) },
    );

    await act(async () => {
      await result.current.mutateAsync({
        questionId: "question-1",
        input: { optionIds: ["option-a"] },
      });
    });

    await waitFor(() => {
      expect(
        queryClient.getQueryState(["track-assignments", "latest"])
          ?.isInvalidated,
      ).toBe(true);
    });
  });

  test("invalidates the badge summary when an answer returns an award", async () => {
    mockAnswerQuestion.mockResolvedValue(
      makeResponse(1, 2, {
        id: "badge-1",
        badgeId: "badge-definition-1",
        title: "Gold star",
        url: "https://example.com/badge.png",
        earnedAt: "2026-12-25T00:00:00.000Z",
      }),
    );
    const queryClient = createQueryClient();
    queryClient.setQueryData(["badge-earnings"], {
      pages: [],
      pageParams: [],
    });
    const { result } = await renderHook(
      () => useAnswerQuestion("worksheet-1"),
      { wrapper: createWrapper(queryClient) },
    );

    await act(async () => {
      await result.current.mutateAsync({
        questionId: "question-1",
        input: { optionIds: ["option-a"] },
      });
    });

    await waitFor(() => {
      expect(
        queryClient.getQueryState(["badge-earnings"])?.isInvalidated,
      ).toBe(true);
    });
  });
});
