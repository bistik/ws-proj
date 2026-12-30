import { ApiError } from "@/api/client";
import IdScreen from "@/app/(protected)/worksheets/[id]";
import type {
  AnswerResponse,
  ProgressBadge,
  ProgressQuestion,
  WorksheetProgress,
} from "@/types/api";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";

type MutateOptions = {
  onError?: (error: Error) => void;
  onSuccess?: (response: AnswerResponse) => void;
};

let mockProgressResult: {
  data: WorksheetProgress;
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  refetch: jest.Mock;
};
let mockMutationError: Error | null = null;
let mockFocusEffect: (() => void) | undefined;

const mockMutate = jest.fn();
const mockReset = jest.fn();
const mockReplace = jest.fn();

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "worksheet-1" }),
  useFocusEffect: (effect: () => void) => {
    const { useEffect } = require("react") as typeof import("react");
    mockFocusEffect = effect;
    useEffect(effect, [effect]);
  },
  router: {
    replace: (...args: unknown[]) => mockReplace(...args),
  },
}));

jest.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {
    status: number;

    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

jest.mock("expo-image", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  type MockImageProps = {
    source?: unknown;
    style?: unknown;
    accessibilityLabel?: string;
    accessible?: boolean;
    onError?: () => void;
  };
  return {
    Image: ({ source: _source, ...rest }: MockImageProps) =>
      React.createElement(View, {
        ...rest,
        testID: "worksheet-badge-image",
      } as never),
  };
});

jest.mock("@/hooks/queries/use-worksheet-progress", () => ({
  useWorksheetProgress: () => mockProgressResult,
}));

jest.mock("@/hooks/mutations/use-answer-question", () => ({
  useAnswerQuestion: () => ({
    mutate: mockMutate,
    reset: mockReset,
    isPending: false,
    error: mockMutationError,
  }),
}));

const congratsHeading =
  /^(High five!|Yay, you did it!|Awesome work!|All done, superstar!)$/;

function makeQuestion(
  overrides: Partial<ProgressQuestion> = {},
): ProgressQuestion {
  return {
    id: "question-1",
    position: 1,
    questionType: "single_choice",
    promptText: "Choose an option",
    promptImageUrl: null,
    options: [{ id: "option-a", label: "A", position: 1 }],
    answerSlots: [],
    answer: null,
    ...overrides,
  };
}

function makeAnsweredQuestion(
  overrides: Partial<ProgressQuestion> = {},
): ProgressQuestion {
  const question = makeQuestion(overrides);
  return {
    ...question,
    answer: {
      selectedOptionIds: ["option-a"],
      answers: [],
      isCorrect: true,
      correctOptionIds: ["option-a"],
      expectedAnswers: [],
    },
  };
}

function makeWorksheet(
  questions: ProgressQuestion[],
  overrides: Partial<WorksheetProgress> = {},
): WorksheetProgress {
  return {
    worksheetId: "worksheet-1",
    title: "Worksheet",
    correctCount: 0,
    answeredCount: 0,
    questionCount: questions.length,
    earnedBadges: [],
    questions,
    ...overrides,
  };
}

function mockWorksheet(worksheet: WorksheetProgress, refetch = jest.fn()) {
  mockProgressResult = {
    data: worksheet,
    isPending: false,
    isError: false,
    error: null,
    refetch,
  };
  return refetch;
}

function makeBadge(overrides: Partial<ProgressBadge> = {}): ProgressBadge {
  return {
    id: "badge-earning-1",
    badgeId: "badge-1",
    title: "Gold",
    url: "http://192.168.1.10:8787/api/dev/static/badge.png",
    earnedAt: "2026-12-24T00:00:00.000Z",
    ...overrides,
  };
}

function chooseOptionAndSubmit(label = "A") {
  return (async () => {
    await fireEvent.press(screen.getByText(label));
    await fireEvent.press(screen.getByRole("button", { name: "Submit" }));
  })();
}

describe("Worksheet completion", () => {
  beforeEach(() => {
    mockMutate.mockReset();
    mockReset.mockReset();
    mockReplace.mockReset();
    mockFocusEffect = undefined;
    mockMutationError = null;
  });

  test("shows the heading, count, badge image, and actions after an award", async () => {
    const first = makeAnsweredQuestion({
      id: "question-1",
      position: 1,
      promptText: "First prompt",
    });
    const second = makeQuestion({
      id: "question-2",
      position: 2,
      promptText: "Second prompt",
      options: [{ id: "option-b", label: "B", position: 1 }],
    });
    const badge = makeBadge();
    mockWorksheet(
      makeWorksheet([first, second], {
        correctCount: 1,
        answeredCount: 1,
        questionCount: 2,
      }),
    );
    mockMutate.mockImplementation(
      (_variables: unknown, options: MutateOptions) => {
        options.onSuccess?.({
          question: makeAnsweredQuestion({
            id: "question-2",
            position: 2,
            promptText: "Second prompt",
            options: [{ id: "option-b", label: "B", position: 1 }],
          }),
          progress: { correctCount: 2, answeredCount: 2, questionCount: 2 },
          earnedBadges: [badge],
          award: badge,
        });
      },
    );

    await render(<IdScreen />);
    await chooseOptionAndSubmit("B");

    expect(screen.getByText(congratsHeading)).toBeTruthy();
    expect(screen.getByText("2 of 2")).toBeTruthy();
    expect(screen.getByTestId("worksheet-badge-image")).toBeTruthy();
    expect(screen.getByLabelText("New badge")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Review answers" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Home" })).toBeTruthy();
  });

  test("shows completion without a badge section when award is null", async () => {
    mockWorksheet(makeWorksheet([makeQuestion()]));
    mockMutate.mockImplementation(
      (_variables: unknown, options: MutateOptions) => {
        options.onSuccess?.({
          question: makeAnsweredQuestion(),
          progress: { correctCount: 0, answeredCount: 1, questionCount: 1 },
          earnedBadges: [],
          award: null,
        });
      },
    );

    await render(<IdScreen />);
    await chooseOptionAndSubmit();

    expect(screen.getByText(congratsHeading)).toBeTruthy();
    expect(screen.getByText("0 of 1")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Review answers" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Home" })).toBeTruthy();
    expect(screen.queryByLabelText("New badge")).toBeNull();
    expect(screen.queryByTestId("worksheet-badge-image")).toBeNull();
  });

  test("does not show completion after an earlier answer", async () => {
    const first = makeQuestion({
      id: "question-1",
      position: 1,
      promptText: "First prompt",
    });
    const second = makeQuestion({
      id: "question-2",
      position: 2,
      promptText: "Second prompt",
    });
    mockWorksheet(makeWorksheet([first, second]));
    mockMutate.mockImplementation(
      (_variables: unknown, options: MutateOptions) => {
        options.onSuccess?.({
          question: makeAnsweredQuestion({ id: "question-1", position: 1 }),
          progress: { correctCount: 1, answeredCount: 1, questionCount: 2 },
          earnedBadges: [],
          award: null,
        });
      },
    );

    await render(<IdScreen />);
    await chooseOptionAndSubmit();

    expect(screen.queryByText(congratsHeading)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Review answers" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Home" })).toBeNull();
  });

  test("opens the review flow at the first question from Review answers", async () => {
    const first = makeAnsweredQuestion({
      id: "question-1",
      position: 1,
      promptText: "First prompt",
    });
    const second = makeQuestion({
      id: "question-2",
      position: 2,
      promptText: "Second prompt",
      options: [{ id: "option-b", label: "B", position: 1 }],
    });
    const answeredSecond = makeAnsweredQuestion({
      id: "question-2",
      position: 2,
      promptText: "Second prompt",
    });
    const badge = makeBadge();
    mockWorksheet(
      makeWorksheet([first, second], {
        correctCount: 1,
        answeredCount: 1,
        questionCount: 2,
      }),
    );
    mockMutate.mockImplementation(
      (_variables: unknown, options: MutateOptions) => {
        mockWorksheet(
          makeWorksheet([first, answeredSecond], {
            correctCount: 2,
            answeredCount: 2,
            questionCount: 2,
          }),
        );
        options.onSuccess?.({
          question: answeredSecond,
          progress: { correctCount: 2, answeredCount: 2, questionCount: 2 },
          earnedBadges: [badge],
          award: badge,
        });
      },
    );

    await render(<IdScreen />);
    await chooseOptionAndSubmit("B");
    expect(screen.getByText(congratsHeading)).toBeTruthy();

    await fireEvent.press(
      screen.getByRole("button", { name: "Review answers" }),
    );

    expect(screen.getByText("First prompt")).toBeTruthy();
    expect(screen.getByLabelText("Question 1 of 2, current")).toBeTruthy();
    expect(screen.queryByText("Second prompt")).toBeNull();
    expect(screen.queryByText(congratsHeading)).toBeNull();
    expect(screen.getByRole("button", { name: "Next" })).toBeTruthy();
  });

  test("navigates to Home from the completion view", async () => {
    const badge = makeBadge();
    mockWorksheet(makeWorksheet([makeQuestion()]));
    mockMutate.mockImplementation(
      (_variables: unknown, options: MutateOptions) => {
        options.onSuccess?.({
          question: makeAnsweredQuestion(),
          progress: { correctCount: 1, answeredCount: 1, questionCount: 1 },
          earnedBadges: [badge],
          award: badge,
        });
      },
    );

    await render(<IdScreen />);
    await chooseOptionAndSubmit();

    await fireEvent.press(screen.getByRole("button", { name: "Home" }));

    expect(mockReplace).toHaveBeenCalledWith("/");
  });

  test("shows review when a completed worksheet opens again", async () => {
    const first = makeAnsweredQuestion({
      id: "question-1",
      position: 1,
      promptText: "First prompt",
    });
    const second = makeAnsweredQuestion({
      id: "question-2",
      position: 2,
      promptText: "Second prompt",
    });
    mockWorksheet(
      makeWorksheet([first, second], {
        correctCount: 2,
        answeredCount: 2,
        questionCount: 2,
      }),
    );

    await render(<IdScreen />);

    expect(screen.queryByText(congratsHeading)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Review answers" }),
    ).toBeNull();
    expect(screen.getByText("First prompt")).toBeTruthy();
    expect(screen.getByLabelText("Question 1 of 2, current")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next" })).toBeTruthy();
  });

  test("does not show completion after a 409 retry of the final answer", async () => {
    const question = makeQuestion();
    const answered = makeAnsweredQuestion();
    const refetch = jest.fn(() => Promise.resolve());
    mockWorksheet(makeWorksheet([question]), refetch);
    mockMutate.mockImplementation(
      (_variables: unknown, options: MutateOptions) => {
        mockWorksheet(
          makeWorksheet([answered], {
            correctCount: 1,
            answeredCount: 1,
            questionCount: 1,
          }),
          refetch,
        );
        options.onError?.(new ApiError(409, "Submission is not in_progress"));
      },
    );

    await render(<IdScreen />);
    await chooseOptionAndSubmit();

    await waitFor(() => {
      expect(refetch).toHaveBeenCalledTimes(1);
      expect(mockReset).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText(congratsHeading)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Review answers" }),
    ).toBeNull();
    expect(screen.getByLabelText("Question 1 of 1, current")).toBeTruthy();
    expect(screen.getByTestId("worksheet-back-button")).toBeTruthy();
    expect(screen.queryByText("Home")).toBeNull();
  });

  test("shows a fallback tile when the badge image fails to load", async () => {
    const badge = makeBadge();
    mockWorksheet(makeWorksheet([makeQuestion()]));
    mockMutate.mockImplementation(
      (_variables: unknown, options: MutateOptions) => {
        options.onSuccess?.({
          question: makeAnsweredQuestion(),
          progress: { correctCount: 1, answeredCount: 1, questionCount: 1 },
          earnedBadges: [badge],
          award: badge,
        });
      },
    );

    await render(<IdScreen />);
    await chooseOptionAndSubmit();

    await fireEvent(screen.getByTestId("worksheet-badge-image"), "error");

    expect(screen.queryByTestId("worksheet-badge-image")).toBeNull();
    const fallback = screen.getByLabelText("New badge");
    expect(fallback).toBeTruthy();
    expect(fallback).toHaveStyle({
      borderWidth: 1,
      borderColor: "#CBD5E1",
      borderRadius: 12,
    });
  });

  test("exposes the badge image to accessibility", async () => {
    const badge = makeBadge();
    mockWorksheet(makeWorksheet([makeQuestion()]));
    mockMutate.mockImplementation(
      (_variables: unknown, options: MutateOptions) => {
        options.onSuccess?.({
          question: makeAnsweredQuestion(),
          progress: { correctCount: 1, answeredCount: 1, questionCount: 1 },
          earnedBadges: [badge],
          award: badge,
        });
      },
    );

    await render(<IdScreen />);
    await chooseOptionAndSubmit();

    const image = screen.getByLabelText("New badge");
    expect(image).toBeTruthy();
    expect(image).toHaveProp("accessible", true);
  });

  test("clears the completion view after a focus change", async () => {
    const badge = makeBadge();
    mockWorksheet(makeWorksheet([makeQuestion()]));
    mockMutate.mockImplementation(
      (_variables: unknown, options: MutateOptions) => {
        mockWorksheet(
          makeWorksheet([makeAnsweredQuestion()], {
            correctCount: 1,
            answeredCount: 1,
            questionCount: 1,
          }),
        );
        options.onSuccess?.({
          question: makeAnsweredQuestion(),
          progress: { correctCount: 1, answeredCount: 1, questionCount: 1 },
          earnedBadges: [badge],
          award: badge,
        });
      },
    );

    await render(<IdScreen />);
    await chooseOptionAndSubmit();
    expect(screen.getByText(congratsHeading)).toBeTruthy();

    await act(async () => {
      mockFocusEffect?.();
    });

    expect(screen.queryByText(congratsHeading)).toBeNull();
    expect(screen.queryByLabelText("New badge")).toBeNull();
    expect(screen.getByLabelText("Question 1 of 1, current")).toBeTruthy();
    expect(screen.getByTestId("worksheet-back-button")).toBeTruthy();
    expect(screen.queryByText("Home")).toBeNull();
  });
});
