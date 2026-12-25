import { MultiChoiceQuestion } from "@/components/questions/MultiChoiceQuestion";
import type { ProgressQuestion } from "@/types/api";
import {
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";

function makeMultiChoiceQuestion(
  overrides: Partial<ProgressQuestion> = {},
): ProgressQuestion {
  return {
    id: "question-1",
    position: 1,
    questionType: "multiple_choice",
    promptText: "Choose all correct options",
    promptImageUrl: null,
    options: [
      { id: "option-a", label: "A", position: 1 },
      { id: "option-b", label: "B", position: 2 },
      { id: "option-c", label: "C", position: 3 },
    ],
    answerSlots: [],
    answer: null,
    ...overrides,
  };
}

function makeReviewQuestion(): ProgressQuestion {
  return makeMultiChoiceQuestion({
    options: [
      { id: "option-a", label: "A", position: 1 },
      { id: "option-b", label: "B", position: 2 },
      { id: "option-c", label: "C", position: 3 },
      { id: "option-d", label: "D", position: 4 },
    ],
    answer: {
      selectedOptionIds: ["option-a", "option-c"],
      answers: [],
      isCorrect: false,
      correctOptionIds: ["option-a", "option-b"],
      expectedAnswers: [],
    },
  });
}

describe("<MultiChoiceQuestion />", () => {
  test("shows options in API order and toggles multiple selections", async () => {
    const question = makeMultiChoiceQuestion();

    await render(<MultiChoiceQuestion question={question} mode="answer" />);

    const optionLabels = screen
      .getAllByText(/^[ABC]$/)
      .map((node) => node.props.children);
    expect(optionLabels).toEqual(["A", "B", "C"]);

    const optionA = screen.getByRole("checkbox", { name: "A" });
    const optionB = screen.getByRole("checkbox", { name: "B" });
    expect(optionA).not.toHaveStyle({ backgroundColor: "#EEF2FF" });

    await fireEvent.press(optionA);
    await fireEvent.press(optionB);

    expect(screen.getByRole("checkbox", { name: "A" })).toHaveStyle({
      backgroundColor: "#EEF2FF",
    });
    expect(screen.getByRole("checkbox", { name: "B" })).toHaveStyle({
      backgroundColor: "#EEF2FF",
    });

    await fireEvent.press(screen.getByRole("checkbox", { name: "A" }));

    expect(screen.getByRole("checkbox", { name: "A" })).not.toHaveStyle({
      backgroundColor: "#EEF2FF",
    });
    expect(screen.getByRole("checkbox", { name: "B" })).toHaveStyle({
      backgroundColor: "#EEF2FF",
    });
  });

  test("submits all selected option ids", async () => {
    const onSubmit = jest.fn();
    const question = makeMultiChoiceQuestion();

    await render(
      <MultiChoiceQuestion
        question={question}
        mode="answer"
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();

    await fireEvent.press(screen.getByRole("checkbox", { name: "A" }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "C" }));

    expect(screen.getByRole("button", { name: "Submit" })).toBeEnabled();
    await fireEvent.press(screen.getByRole("button", { name: "Submit" }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(["option-a", "option-c"]);
  });

  test("disables Submit while the submission is pending", async () => {
    const question = makeMultiChoiceQuestion();

    await render(
      <MultiChoiceQuestion question={question} mode="answer" isPending />,
    );

    await fireEvent.press(screen.getByRole("checkbox", { name: "A" }));

    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
  });

  test("shows selected and correct options in review mode", async () => {
    const question = makeMultiChoiceQuestion({
      answer: {
        selectedOptionIds: ["option-a", "option-b"],
        answers: [],
        isCorrect: false,
        correctOptionIds: ["option-a", "option-c"],
        expectedAnswers: [],
      },
    });

    await render(<MultiChoiceQuestion question={question} mode="review" />);

    expect(screen.getByRole("checkbox", { name: /^A/ })).toHaveProp(
      "accessibilityState",
      { checked: true, disabled: true },
    );
    expect(screen.getByRole("checkbox", { name: /^A/ })).toHaveStyle({
      backgroundColor: "#DCFCE7",
    });
    expect(screen.getByRole("checkbox", { name: /^B/ })).toHaveStyle({
      backgroundColor: "#FEE2E2",
    });
    expect(screen.getByRole("checkbox", { name: /^C/ })).toHaveStyle({
      backgroundColor: "#DCFCE7",
    });
    expect(screen.getAllByText("✓")).toHaveLength(2);
    expect(screen.getByText("✗")).toBeTruthy();
    expect(screen.queryByText("Submit")).toBeNull();
  });

  test("renders distinct states for correct and wrong options in review mode", async () => {
    await render(
      <MultiChoiceQuestion question={makeReviewQuestion()} mode="review" />,
    );

    const selectedCorrect = screen.getByRole("checkbox", { name: /^A/ });
    expect(selectedCorrect).toHaveStyle({ backgroundColor: "#DCFCE7" });
    expect(selectedCorrect).not.toHaveStyle({ borderStyle: "dashed" });
    expect(within(selectedCorrect).getByText("✓")).toBeTruthy();
    expect(within(selectedCorrect).queryByText("Missed")).toBeNull();

    const missedCorrect = screen.getByRole("checkbox", { name: /^B/ });
    expect(missedCorrect).toHaveStyle({
      backgroundColor: "#DCFCE7",
      borderStyle: "dashed",
    });
    expect(within(missedCorrect).getByText("✓")).toBeTruthy();
    expect(within(missedCorrect).getByText("Missed")).toBeTruthy();

    const selectedWrong = screen.getByRole("checkbox", { name: /^C/ });
    expect(selectedWrong).toHaveStyle({ backgroundColor: "#FEE2E2" });
    expect(within(selectedWrong).getByText("✗")).toBeTruthy();
    expect(within(selectedWrong).queryByText("Missed")).toBeNull();

    const unselectedWrong = screen.getByRole("checkbox", { name: /^D/ });
    expect(unselectedWrong).not.toHaveStyle({ backgroundColor: "#DCFCE7" });
    expect(unselectedWrong).not.toHaveStyle({ backgroundColor: "#FEE2E2" });
    expect(unselectedWrong).not.toHaveStyle({ backgroundColor: "#EEF2FF" });
    expect(within(unselectedWrong).queryByText(/[✓✗]/)).toBeNull();
    expect(within(unselectedWrong).queryByText("Missed")).toBeNull();
  });

  test("announces a missed correct option as correct but not selected", async () => {
    await render(
      <MultiChoiceQuestion question={makeReviewQuestion()} mode="review" />,
    );

    const missedCorrect = screen.getByRole("checkbox", { name: /^B/ });
    expect(missedCorrect).toHaveAccessibleName(/correct.*not selected/i);

    const selectedCorrect = screen.getByRole("checkbox", { name: /^A/ });
    expect(selectedCorrect).not.toHaveAccessibleName(/not selected/i);
  });

  test("shows the submit error message", async () => {
    const question = makeMultiChoiceQuestion();

    await render(
      <MultiChoiceQuestion
        question={question}
        mode="answer"
        errorMessage="Question already answered"
      />,
    );

    expect(screen.getByText("Question already answered")).toBeTruthy();
  });
});
