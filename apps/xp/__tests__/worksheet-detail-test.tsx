import { ApiError } from "@/api/client";
import IdScreen from "@/app/(protected)/worksheets/[id]";
import type {
  ProgressQuestion,
  WorksheetProgress,
} from "@/types/api";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";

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
const mockBack = jest.fn();
let mockCanGoBack = true;

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "worksheet-1" }),
  useFocusEffect: (effect: () => void) => {
    const { useEffect } = require("react") as typeof import("react");
    mockFocusEffect = effect;
    useEffect(effect, [effect]);
  },
  router: {
    replace: (...args: unknown[]) => mockReplace(...args),
    back: (...args: unknown[]) => mockBack(...args),
    canGoBack: () => mockCanGoBack,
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
      correctOptionIds: ["option-a"],
      expectedAnswers: [],
    },
    ...overrides,
  });
}

function makeTextQuestion(
  overrides: Partial<ProgressQuestion> = {},
): ProgressQuestion {
  return makeQuestion({
    questionType: "short_text",
    promptText: "Explain your answer",
    answerSlots: [{ id: "slot-1", slotIndex: 1, slotLabel: null }],
    ...overrides,
  });
}

function makeReviewedWorksheet(
  questions: ProgressQuestion[],
): WorksheetProgress {
  return makeWorksheet(questions, {
    correctCount: questions.length,
    answeredCount: questions.length,
  });
}

describe("Worksheet detail", () => {
  beforeEach(() => {
    mockMutate.mockReset();
    mockReset.mockReset();
    mockReplace.mockReset();
    mockBack.mockReset();
    mockCanGoBack = true;
    mockFocusEffect = undefined;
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
  }, 15000);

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

  test("submits a multiple choice answer with all selected option ids", async () => {
    const question = makeQuestion({
      questionType: "multiple_choice",
      promptText: "Choose all answers",
      options: [
        { id: "option-a", label: "A", position: 1 },
        { id: "option-b", label: "B", position: 2 },
        { id: "option-c", label: "C", position: 3 },
      ],
    });
    mockWorksheet(makeWorksheet([question]));

    await render(<IdScreen />);

    expect(screen.getByText("Choose all answers")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();

    await fireEvent.press(screen.getByRole("checkbox", { name: "A" }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "C" }));
    await fireEvent.press(screen.getByText("Submit"));

    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate).toHaveBeenCalledWith(
      {
        questionId: "question-1",
        input: { optionIds: ["option-a", "option-c"] },
      },
      expect.any(Object),
    );
  });

  test("renders multiple choice review mode with locked markings", async () => {
    const question = makeQuestion({
      questionType: "multiple_choice",
      promptText: "Choose all answers",
      options: [
        { id: "option-a", label: "A", position: 1 },
        { id: "option-b", label: "B", position: 2 },
        { id: "option-c", label: "C", position: 3 },
      ],
      answer: {
        selectedOptionIds: ["option-a", "option-b"],
        answers: [],
        isCorrect: false,
        correctOptionIds: ["option-a", "option-c"],
        expectedAnswers: [],
      },
    });
    mockWorksheet(makeReviewedWorksheet([question]));

    await render(<IdScreen />);

    expect(screen.getByText("Choose all answers")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /^A/ })).toHaveStyle({
      backgroundColor: "#DCFCE7",
    });
    expect(screen.getByRole("checkbox", { name: /^B/ })).toHaveStyle({
      backgroundColor: "#FEE2E2",
    });
    expect(screen.getByRole("checkbox", { name: /^C/ })).toHaveStyle({
      backgroundColor: "#DCFCE7",
    });
    expect(screen.queryByText("Submit")).toBeNull();
  });

  test("shows the multiple choice mutation error message", async () => {
    const question = makeQuestion({
      questionType: "multiple_choice",
      promptText: "Choose all answers",
      options: [{ id: "option-a", label: "A", position: 1 }],
    });
    mockMutationError = new Error("Question already answered");
    mockWorksheet(makeWorksheet([question]));

    await render(<IdScreen />);

    expect(screen.getByText("Question already answered")).toBeTruthy();
  });

  test("submits a short text answer", async () => {
    const question = makeTextQuestion();
    mockWorksheet(makeWorksheet([question]));

    await render(<IdScreen />);

    const input = screen.getByDisplayValue("");
    expect(screen.getByText("Explain your answer")).toBeTruthy();
    expect(input).toHaveProp("editable", true);
    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();

    await fireEvent.changeText(input, "Because");

    expect(screen.getByRole("button", { name: "Submit" })).toBeEnabled();
    await fireEvent.press(screen.getByText("Submit"));

    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate).toHaveBeenCalledWith(
      {
        questionId: "question-1",
        input: { answers: [{ slotId: "slot-1", answerText: "Because" }] },
      },
      expect.any(Object),
    );
  });

  test("submits a multi text answer with non-empty slots in slotIndex order", async () => {
    const question = makeQuestion({
      questionType: "multi_text",
      promptText: "Name the lakes",
      answerSlots: [
        { id: "slot-2", slotIndex: 2, slotLabel: "Second" },
        { id: "slot-1", slotIndex: 1, slotLabel: "First" },
      ],
    });
    mockWorksheet(makeWorksheet([question]));

    await render(<IdScreen />);

    const inputs = screen.getAllByLabelText(/First|Second/);
    expect(inputs.map((input) => input.props.accessibilityLabel)).toEqual([
      "First",
      "Second",
    ]);
    await fireEvent.changeText(screen.getByLabelText("Second"), "Lake");
    await fireEvent.press(screen.getByText("Submit"));

    expect(mockMutate).toHaveBeenCalledWith(
      {
        questionId: "question-1",
        input: { answers: [{ slotId: "slot-2", answerText: "Lake" }] },
      },
      expect.any(Object),
    );
  });

  test("renders multi text review mode with grades and expected answers", async () => {
    const question = makeQuestion({
      questionType: "multi_text",
      promptText: "Name the river and lake",
      answerSlots: [
        { id: "slot-1", slotIndex: 1, slotLabel: "River" },
        { id: "slot-2", slotIndex: 2, slotLabel: "Lake" },
      ],
      answer: {
        selectedOptionIds: [],
        answers: [
          { slotId: "slot-1", answerText: "Nile", isSlotCorrect: true },
          { slotId: "slot-2", answerText: "Wrong", isSlotCorrect: false },
        ],
        isCorrect: false,
        correctOptionIds: [],
        expectedAnswers: [
          { slotId: "slot-1", expectedAnswer: "Nile" },
          { slotId: "slot-2", expectedAnswer: "Victoria" },
        ],
      },
    });
    mockWorksheet(makeReviewedWorksheet([question]));

    await render(<IdScreen />);

    expect(screen.getByDisplayValue("Nile")).toHaveStyle({
      backgroundColor: "#DCFCE7",
    });
    expect(screen.getByDisplayValue("Wrong")).toHaveStyle({
      backgroundColor: "#FEE2E2",
    });
    expect(screen.getByText("✓")).toBeTruthy();
    expect(screen.getAllByText("✗").at(-1)).toBeTruthy();
    expect(screen.getByText("Correct answer: Victoria")).toBeTruthy();
    expect(screen.queryByText("Submit")).toBeNull();
  });

  test("keeps Submit disabled for a whitespace-only short text answer", async () => {
    const question = makeTextQuestion();
    mockWorksheet(makeWorksheet([question]));

    await render(<IdScreen />);

    const input = screen.getByDisplayValue("");
    await fireEvent.changeText(input, "   ");

    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
    await fireEvent.press(screen.getByText("Submit"));
    expect(mockMutate).not.toHaveBeenCalled();
  });

  test("shows the answer slot label when it is not null", async () => {
    const question = makeTextQuestion({
      answerSlots: [{ id: "slot-1", slotIndex: 1, slotLabel: "Your answer" }],
    });
    mockWorksheet(makeWorksheet([question]));

    await render(<IdScreen />);

    expect(screen.getByText("Your answer")).toBeTruthy();
    expect(screen.getByLabelText("Your answer")).toBeTruthy();
  });

  test("dispatches review mode by question type", async () => {
    const singleChoiceQuestion = makeQuestion({
      options: [{ id: "option-a", label: "A", position: 1 }],
      answer: {
        selectedOptionIds: ["option-a"],
        answers: [],
        isCorrect: true,
        correctOptionIds: ["option-a"],
        expectedAnswers: [],
      },
    });
    const textQuestion = makeTextQuestion({
      id: "question-2",
      position: 2,
      answer: {
        selectedOptionIds: [],
        answers: [
          { slotId: "slot-1", answerText: "Because", isSlotCorrect: true },
        ],
        isCorrect: true,
        correctOptionIds: [],
        expectedAnswers: [{ slotId: "slot-1", expectedAnswer: "Because" }],
      },
    });
    mockWorksheet(
      makeWorksheet([singleChoiceQuestion, textQuestion], {
        correctCount: 2,
        answeredCount: 2,
      }),
    );

    await render(<IdScreen />);

    expect(screen.getByLabelText("Question 1 of 2, current")).toBeTruthy();
    expect(screen.queryByText("Correct")).toBeNull();
    expect(screen.queryByText(/Score:/)).toBeNull();
    expect(screen.queryByText(/Correct answer:/)).toBeNull();

    await fireEvent.press(screen.getByText("Next"));

    expect(screen.getByLabelText("Question 2 of 2, current")).toBeTruthy();
    expect(screen.getByText("Explain your answer")).toBeTruthy();
    expect(screen.getByDisplayValue("Because")).toBeTruthy();
    expect(screen.getByDisplayValue("Because")).toHaveProp("editable", false);
    expect(screen.getByDisplayValue("Because")).toHaveStyle({
      backgroundColor: "#DCFCE7",
    });
    expect(screen.getAllByText("✓").at(-1)).toHaveStyle({ color: "#15803d" });
    expect(screen.queryByText(/Correct answer:/)).toBeNull();
    expect(screen.queryByText("Submit")).toBeNull();
  });

  test("styles short text answers from the slot grade", async () => {
    const answered = (
      id: string,
      position: number,
      answerText: string,
      isSlotCorrect: boolean | null,
    ) =>
      makeTextQuestion({
        id,
        position,
        promptText: `Prompt ${position}`,
        answer: {
          selectedOptionIds: [],
          answers: [{ slotId: "slot-1", answerText, isSlotCorrect }],
          isCorrect: isSlotCorrect,
          correctOptionIds: [],
          expectedAnswers: [
            { slotId: "slot-1", expectedAnswer: "Expected" },
          ],
        },
      });
    mockWorksheet(
      makeReviewedWorksheet([
        answered("question-1", 1, "Correct", true),
        answered("question-2", 2, "Wrong", false),
        answered("question-3", 3, "Pending", null),
      ]),
    );

    await render(<IdScreen />);

    expect(screen.getByDisplayValue("Correct")).toHaveStyle({
      backgroundColor: "#DCFCE7",
    });
    expect(screen.getAllByText("✓").at(-1)).toHaveStyle({ color: "#15803d" });
    expect(screen.queryByText(/Correct answer:/)).toBeNull();

    await fireEvent.press(screen.getByText("Next"));
    expect(screen.getByDisplayValue("Wrong")).toHaveStyle({
      backgroundColor: "#FEE2E2",
    });
    expect(screen.getAllByText("✗").at(-1)).toHaveStyle({ color: "#b91c1c" });
    expect(screen.getByText("Correct answer: Expected")).toBeTruthy();

    await fireEvent.press(screen.getByText("Next"));
    const pendingInput = screen.getByDisplayValue("Pending");
    expect(pendingInput).not.toHaveStyle({ backgroundColor: "#DCFCE7" });
    expect(pendingInput).not.toHaveStyle({ backgroundColor: "#FEE2E2" });
    expect(screen.getAllByText("✓")).toHaveLength(1);
    expect(screen.getAllByText("✗")).toHaveLength(1);
    expect(screen.queryByText(/Correct answer:/)).toBeNull();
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
    expect(screen.getByLabelText("Question 1 of 2, current")).toBeTruthy();
    expect(screen.queryByText("Second prompt")).toBeNull();
  });

  test("shows dot states in answer mode", async () => {
    const correctQuestion = makeAnsweredQuestion({
      id: "question-1",
      position: 1,
    });
    const wrongQuestion = makeQuestion({
      id: "question-2",
      position: 2,
      options: [{ id: "option-a", label: "A", position: 1 }],
      answer: {
        selectedOptionIds: ["option-a"],
        answers: [],
        isCorrect: false,
        correctOptionIds: ["option-a"],
        expectedAnswers: [],
      },
    });
    const currentQuestion = makeQuestion({
      id: "question-3",
      position: 3,
      options: [{ id: "option-a", label: "A", position: 1 }],
    });
    const emptyQuestion = makeQuestion({
      id: "question-4",
      position: 4,
      options: [{ id: "option-a", label: "A", position: 1 }],
    });
    mockWorksheet(
      makeWorksheet(
        [correctQuestion, wrongQuestion, currentQuestion, emptyQuestion],
        {
          status: "in_progress",
          correctCount: 1,
          answeredCount: 2,
          questionCount: 4,
        },
      ),
    );

    await render(<IdScreen />);

    const correctDot = screen.getByLabelText("Question 1 of 4, correct");
    const wrongDot = screen.getByLabelText("Question 2 of 4, wrong");
    expect(correctDot).toBeTruthy();
    expect(within(correctDot).getByText("✓")).toBeTruthy();
    expect(wrongDot).toBeTruthy();
    expect(within(wrongDot).getByText("✗")).toBeTruthy();
    expect(screen.getByLabelText("Question 3 of 4, current")).toBeTruthy();
    expect(screen.getByLabelText("Question 4 of 4, unanswered")).toBeTruthy();
  });

  test("shows dot states in review mode", async () => {
    const correctQuestion = makeAnsweredQuestion({
      id: "question-1",
      position: 1,
    });
    const wrongQuestion = makeQuestion({
      id: "question-2",
      position: 2,
      options: [{ id: "option-a", label: "A", position: 1 }],
      answer: {
        selectedOptionIds: ["option-a"],
        answers: [],
        isCorrect: false,
        correctOptionIds: ["option-a"],
        expectedAnswers: [],
      },
    });
    const pendingQuestion = makeQuestion({
      id: "question-3",
      position: 3,
      options: [{ id: "option-a", label: "A", position: 1 }],
      answer: {
        selectedOptionIds: ["option-a"],
        answers: [],
        isCorrect: null,
        correctOptionIds: ["option-a"],
        expectedAnswers: [],
      },
    });
    const lastCorrectQuestion = makeAnsweredQuestion({
      id: "question-4",
      position: 4,
    });
    mockWorksheet(
      makeReviewedWorksheet([
        correctQuestion,
        wrongQuestion,
        pendingQuestion,
        lastCorrectQuestion,
      ]),
    );

    await render(<IdScreen />);

    const wrongDot = screen.getByLabelText("Question 2 of 4, wrong");
    const pendingDot = screen.getByLabelText("Question 3 of 4, pending grade");
    const correctDot = screen.getByLabelText("Question 4 of 4, correct");
    expect(screen.getByLabelText("Question 1 of 4, current")).toBeTruthy();
    expect(within(wrongDot).getByText("✗")).toBeTruthy();
    expect(within(pendingDot).getByText("?")).toBeTruthy();
    expect(within(correctDot).getByText("✓")).toBeTruthy();

    await fireEvent.press(screen.getByText("Next"));

    expect(screen.getByLabelText("Question 1 of 4, correct")).toBeTruthy();
    expect(screen.getByLabelText("Question 2 of 4, current")).toBeTruthy();
  });

  test("resets the review position when the screen gains focus", async () => {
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
    mockWorksheet(makeReviewedWorksheet([firstQuestion, secondQuestion]));

    await render(<IdScreen />);

    await fireEvent.press(screen.getByText("Next"));
    expect(screen.getByLabelText("Question 2 of 2, current")).toBeTruthy();

    await act(async () => {
      mockFocusEffect?.();
    });

    expect(screen.getByLabelText("Question 1 of 2, current")).toBeTruthy();
    expect(screen.getByText("First prompt")).toBeTruthy();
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
    expect(screen.getByLabelText("Question 1 of 2, current")).toBeTruthy();
    expect(screen.queryByText("Second prompt")).toBeNull();

    await fireEvent.press(screen.getByText("Next"));

    expect(screen.getByText("Second prompt")).toBeTruthy();
    expect(screen.getByLabelText("Question 2 of 2, current")).toBeTruthy();
    expect(screen.queryByText("First prompt")).toBeNull();
  });

  test("does not show Submit in review mode", async () => {
    const question = makeAnsweredQuestion({ promptText: "First prompt" });
    mockWorksheet(makeReviewedWorksheet([question]));

    await render(<IdScreen />);

    expect(screen.queryByText("Home")).toBeNull();
    expect(screen.queryByText("Submit")).toBeNull();
    expect(screen.getByTestId("worksheet-back-button")).toBeTruthy();
  });

  test("does not show Next or Home on the last question", async () => {
    const question = makeAnsweredQuestion({ promptText: "Only prompt" });
    mockWorksheet(makeReviewedWorksheet([question]));

    await render(<IdScreen />);

    expect(screen.queryByText("Next")).toBeNull();
    expect(screen.queryByText("Home")).toBeNull();
    expect(screen.getByTestId("worksheet-back-button")).toBeTruthy();
  });

  test("shows the back button in answer mode", async () => {
    mockWorksheet(makeWorksheet([makeQuestion()]));

    await render(<IdScreen />);

    expect(screen.getByTestId("worksheet-back-button")).toBeTruthy();
  });

  test("calls router.back when the back button is pressed with history", async () => {
    mockWorksheet(makeWorksheet([makeQuestion()]));

    await render(<IdScreen />);
    await fireEvent.press(screen.getByTestId("worksheet-back-button"));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test("replaces with home when the back button is pressed without history", async () => {
    mockCanGoBack = false;
    mockWorksheet(makeWorksheet([makeQuestion()]));

    await render(<IdScreen />);
    await fireEvent.press(screen.getByTestId("worksheet-back-button"));

    expect(mockReplace).toHaveBeenCalledWith("/");
    expect(mockBack).not.toHaveBeenCalled();
  });

  test("shows answer mode for a question added after completion", async () => {
    const answered = makeAnsweredQuestion({
      id: "question-1",
      position: 1,
      promptText: "Old prompt",
    });
    const added = makeQuestion({
      id: "question-2",
      position: 2,
      promptText: "New prompt",
      options: [{ id: "option-b", label: "B", position: 1 }],
    });
    mockWorksheet(
      makeWorksheet([answered, added], {
        status: "in_progress",
        correctCount: 1,
        answeredCount: 1,
        questionCount: 2,
      }),
    );

    await render(<IdScreen />);

    expect(screen.getByText("New prompt")).toBeTruthy();
    expect(screen.getByLabelText("Question 2 of 2, current")).toBeTruthy();
    expect(screen.queryByText("Old prompt")).toBeNull();
    expect(screen.getByText("Submit")).toBeTruthy();
    expect(screen.queryByText("Not answered")).toBeNull();

    await fireEvent.press(screen.getByText("B"));
    await fireEvent.press(screen.getByText("Submit"));

    expect(mockMutate).toHaveBeenCalledWith(
      { questionId: "question-2", input: { optionIds: ["option-b"] } },
      expect.any(Object),
    );
  });

  test("switches to review mode after a not in progress 409", async () => {
    const question = makeQuestion({
      options: [{ id: "option-a", label: "A", position: 1 }],
    });
    mockWorksheet(
      makeWorksheet([question]),
      jest.fn(() => Promise.resolve()),
    );
    mockMutate.mockImplementation(
      (
        _variables: unknown,
        options: { onError?: (error: Error) => void },
      ) => {
        options.onError?.(
          new ApiError(409, "Submission is not in_progress"),
        );
      },
    );

    await render(<IdScreen />);

    await fireEvent.press(screen.getByText("A"));
    await fireEvent.press(screen.getByText("Submit"));

    await waitFor(() => {
      expect(screen.queryByText("Submit")).toBeNull();
    });
    expect(screen.getByTestId("worksheet-back-button")).toBeTruthy();
    expect(screen.queryByText("Home")).toBeNull();
  });
});
