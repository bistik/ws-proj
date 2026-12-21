import { ApiError } from "@/api/client";
import IdScreen from "@/app/(protected)/(tabs)/worksheets/[id]";
import type {
  ProgressQuestion,
  WorksheetProgress,
} from "@/types/api";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

let mockProgressResult: {
  data: WorksheetProgress;
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  refetch: jest.Mock;
};
let mockMutationError: Error | null = null;

const mockMutate = jest.fn();
const mockReset = jest.fn();

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "worksheet-1" }),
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

function makeQuestion(
  overrides: Partial<ProgressQuestion> = {},
): ProgressQuestion {
  return {
    id: "question-1",
    position: 1,
    questionType: "single_choice",
    promptText: "Choose an option",
    promptImageUrl: null,
    points: 1,
    options: [],
    answerSlots: [],
    answer: null,
    ...overrides,
  };
}

function makeWorksheet(
  questions: ProgressQuestion[],
  overrides: Partial<WorksheetProgress> = {},
): WorksheetProgress {
  return {
    worksheetId: "worksheet-1",
    title: "Worksheet",
    totalScore: 0,
    maxScore: questions.length,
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

function makeAnsweredQuestion(
  overrides: Partial<ProgressQuestion> = {},
): ProgressQuestion {
  return makeQuestion({
    options: [{ id: "option-a", label: "A", position: 1 }],
    answer: {
      selectedOptionIds: ["option-a"],
      answers: [],
      isCorrect: true,
      scoreAwarded: 1,
      correctOptionIds: ["option-a"],
      expectedAnswers: [],
    },
    ...overrides,
  });
}

function makeReviewedWorksheet(
  questions: ProgressQuestion[],
): WorksheetProgress {
  return makeWorksheet(questions, {
    totalScore: questions.length,
    maxScore: questions.length,
    correctCount: questions.length,
    answeredCount: questions.length,
  });
}

describe("Worksheet detail", () => {
  beforeEach(() => {
    mockMutate.mockReset();
    mockReset.mockReset();
    mockMutationError = null;
  });

  test("resets the selected option when the next question becomes active", async () => {
    const firstQuestion = makeQuestion({
      options: [{ id: "option-a", label: "A", position: 1 }],
    });
    const secondQuestion = makeQuestion({
      id: "question-2",
      position: 2,
      promptText: "Choose another option",
      options: [{ id: "option-b", label: "B", position: 1 }],
    });
    const worksheet = makeWorksheet([firstQuestion, secondQuestion]);
    mockWorksheet(worksheet);

    const { rerender } = await render(<IdScreen />);

    await fireEvent.press(screen.getByText("A"));
    await fireEvent.press(screen.getByText("Submit"));

    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate).toHaveBeenCalledWith(
      { questionId: "question-1", input: { optionIds: ["option-a"] } },
      expect.any(Object),
    );

    mockWorksheet(
      makeWorksheet([
        {
          ...firstQuestion,
          answer: {
            selectedOptionIds: ["option-a"],
            answers: [],
            isCorrect: true,
            scoreAwarded: 1,
            correctOptionIds: ["option-a"],
            expectedAnswers: [],
          },
        },
        secondQuestion,
      ]),
    );
    await rerender(<IdScreen />);

    expect(screen.getByText("Choose another option")).toBeTruthy();
    await fireEvent.press(screen.getByText("Submit"));
    expect(mockMutate).toHaveBeenCalledTimes(1);
  });

  test("clears the mutation error after a 409 refetch settles", async () => {
    const question = makeQuestion({
      options: [{ id: "option-a", label: "A", position: 1 }],
    });
    let resolveRefetch: (() => void) | undefined;
    const refetch = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRefetch = resolve;
        }),
    );
    mockWorksheet(makeWorksheet([question]), refetch);
    mockMutate.mockImplementation(
      (
        _variables: unknown,
        options: { onError?: (error: Error) => void },
      ) => {
        options.onError?.(new ApiError(409, "Question already answered"));
      },
    );

    await render(<IdScreen />);

    await fireEvent.press(screen.getByText("A"));
    await fireEvent.press(screen.getByText("Submit"));

    await waitFor(() => {
      expect(refetch).toHaveBeenCalledTimes(1);
    });
    expect(mockReset).not.toHaveBeenCalled();

    resolveRefetch?.();

    await waitFor(() => {
      expect(mockReset).toHaveBeenCalledTimes(1);
    });
  });

  test("shows an explicit unsupported state in answer mode", async () => {
    const question = makeQuestion({
      questionType: "short_text",
      promptText: "Explain your answer",
    });
    mockWorksheet(makeWorksheet([question]));

    await render(<IdScreen />);

    expect(screen.getByText("Explain your answer")).toBeTruthy();
    expect(
      screen.getByText("Short text questions are not supported yet."),
    ).toBeTruthy();
    expect(screen.queryByText("Check")).toBeNull();
    expect(screen.queryByText("Submit")).toBeNull();
  });

  test("dispatches review mode by question type", async () => {
    const singleChoiceQuestion = makeQuestion({
      options: [{ id: "option-a", label: "A", position: 1 }],
      answer: {
        selectedOptionIds: ["option-a"],
        answers: [],
        isCorrect: true,
        scoreAwarded: 1,
        correctOptionIds: ["option-a"],
        expectedAnswers: [],
      },
    });
    const textQuestion = makeQuestion({
      id: "question-2",
      position: 2,
      questionType: "short_text",
      promptText: "Explain your answer",
      answer: {
        selectedOptionIds: [],
        answers: [
          { slotId: "slot-1", answerText: "Because", isSlotCorrect: true },
        ],
        isCorrect: true,
        scoreAwarded: 1,
        correctOptionIds: [],
        expectedAnswers: [{ slotId: "slot-1", expectedAnswer: "Because" }],
      },
    });
    mockWorksheet(
      makeWorksheet([singleChoiceQuestion, textQuestion], {
        totalScore: 2,
        maxScore: 2,
        correctCount: 2,
        answeredCount: 2,
      }),
    );

    await render(<IdScreen />);

    expect(screen.getByText("Correct")).toBeTruthy();
    expect(screen.getAllByText(/Correct answer:/)).toHaveLength(1);

    await fireEvent.press(screen.getByText("Next"));

    expect(
      screen.getByText("Short text questions are not supported yet."),
    ).toBeTruthy();
  });

  test("shows only the first question in review mode", async () => {
    const firstQuestion = makeAnsweredQuestion({ promptText: "First prompt" });
    const secondQuestion = makeAnsweredQuestion({
      id: "question-2",
      position: 2,
      promptText: "Second prompt",
      options: [{ id: "option-b", label: "B", position: 1 }],
    });
    mockWorksheet(makeReviewedWorksheet([firstQuestion, secondQuestion]));

    await render(<IdScreen />);

    expect(screen.getByText("First prompt")).toBeTruthy();
    expect(screen.queryByText("Second prompt")).toBeNull();
  });

  test("shows the next question in position order when Next is pressed", async () => {
    const firstQuestion = makeAnsweredQuestion({
      id: "question-1",
      position: 1,
      promptText: "First prompt",
    });
    const secondQuestion = makeAnsweredQuestion({
      id: "question-2",
      position: 2,
      promptText: "Second prompt",
      options: [{ id: "option-b", label: "B", position: 1 }],
    });
    mockWorksheet(makeReviewedWorksheet([secondQuestion, firstQuestion]));

    await render(<IdScreen />);

    expect(screen.getByText("First prompt")).toBeTruthy();
    expect(screen.queryByText("Second prompt")).toBeNull();

    await fireEvent.press(screen.getByText("Next"));

    expect(screen.getByText("Second prompt")).toBeTruthy();
    expect(screen.queryByText("First prompt")).toBeNull();
  });

  test("does not show Submit in review mode", async () => {
    const question = makeAnsweredQuestion({ promptText: "First prompt" });
    mockWorksheet(makeReviewedWorksheet([question]));

    await render(<IdScreen />);

    expect(screen.getByText("Next")).toBeTruthy();
    expect(screen.queryByText("Submit")).toBeNull();
  });

  test("disables Next on the last question", async () => {
    const question = makeAnsweredQuestion({ promptText: "Only prompt" });
    mockWorksheet(makeReviewedWorksheet([question]));

    await render(<IdScreen />);

    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });
});
