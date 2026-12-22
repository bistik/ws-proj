import { MultiTextQuestion } from "@/components/questions/MultiTextQuestion";
import type { ProgressQuestion } from "@/types/api";
import { fireEvent, render, screen } from "@testing-library/react-native";

function makeMultiTextQuestion(
  overrides: Partial<ProgressQuestion> = {},
): ProgressQuestion {
  return {
    id: "question-1",
    position: 1,
    questionType: "multi_text",
    promptText: "Name the river and the lake",
    promptImageUrl: null,
    points: 2,
    options: [],
    answerSlots: [
      { id: "slot-1", slotIndex: 1, slotLabel: "River" },
      { id: "slot-2", slotIndex: 2, slotLabel: "Lake" },
    ],
    answer: null,
    ...overrides,
  };
}

describe("<MultiTextQuestion />", () => {
  test("submits one answer row for each slot in slot order", async () => {
    const onSubmit = jest.fn();
    const question = makeMultiTextQuestion();

    await render(
      <MultiTextQuestion
        question={question}
        mode="answer"
        onSubmit={onSubmit}
      />,
    );

    const river = screen.getByLabelText("River");
    const lake = screen.getByLabelText("Lake");
    expect(river).toHaveProp("editable", true);
    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();

    await fireEvent.changeText(river, "Nile");
    await fireEvent.changeText(lake, "Victoria");
    expect(screen.getByRole("button", { name: "Submit" })).toBeEnabled();

    await fireEvent.press(screen.getByText("Submit"));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      answers: [
        { slotId: "slot-1", answerText: "Nile" },
        { slotId: "slot-2", answerText: "Victoria" },
      ],
    });
  });

  test("submits non-empty slots in slotIndex order", async () => {
    const onSubmit = jest.fn();
    const question = makeMultiTextQuestion({
      answerSlots: [
        { id: "slot-2", slotIndex: 2, slotLabel: "Lake" },
        { id: "slot-1", slotIndex: 1, slotLabel: "River" },
      ],
    });

    await render(
      <MultiTextQuestion
        question={question}
        mode="answer"
        onSubmit={onSubmit}
      />,
    );

    const inputs = screen.getAllByLabelText(/River|Lake/);
    expect(inputs.map((input) => input.props.accessibilityLabel)).toEqual([
      "River",
      "Lake",
    ]);
    expect(inputs[0]).toHaveProp("editable", true);
    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();

    await fireEvent.changeText(screen.getByLabelText("Lake"), "   ");
    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();

    await fireEvent.changeText(screen.getByLabelText("River"), "Nile");
    expect(screen.getByRole("button", { name: "Submit" })).toBeEnabled();

    await fireEvent.press(screen.getByText("Submit"));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      answers: [{ slotId: "slot-1", answerText: "Nile" }],
    });
  });

  test("shows a grade per slot and the expected answer for a wrong slot", async () => {
    const question = makeMultiTextQuestion({
      answer: {
        selectedOptionIds: [],
        answers: [
          { slotId: "slot-1", answerText: "Nile", isSlotCorrect: true },
          { slotId: "slot-2", answerText: "Balkhash", isSlotCorrect: false },
        ],
        isCorrect: false,
        scoreAwarded: 1,
        correctOptionIds: [],
        expectedAnswers: [
          { slotId: "slot-1", expectedAnswer: "Nile" },
          { slotId: "slot-2", expectedAnswer: "Victoria" },
        ],
      },
    });

    await render(<MultiTextQuestion question={question} mode="review" />);

    const river = screen.getByDisplayValue("Nile");
    const lake = screen.getByDisplayValue("Balkhash");

    expect(river).toHaveProp("editable", false);
    expect(river).toHaveStyle({ backgroundColor: "#DCFCE7" });
    expect(lake).toHaveStyle({ backgroundColor: "#FEE2E2" });

    expect(screen.getByText("✓")).toHaveStyle({ color: "#15803d" });
    expect(screen.getByText("✗")).toHaveStyle({ color: "#b91c1c" });
    expect(screen.getByText("Correct answer: Victoria")).toBeTruthy();
    expect(screen.queryByText("Correct answer: Nile")).toBeNull();
    expect(screen.queryByText("Submit")).toBeNull();
  });

  test("shows a wrong grade for a missing slot in a partial review answer", async () => {
    const question = makeMultiTextQuestion({
      answer: {
        selectedOptionIds: [],
        answers: [
          { slotId: "slot-1", answerText: "Nile", isSlotCorrect: true },
        ],
        isCorrect: false,
        scoreAwarded: 0,
        correctOptionIds: [],
        expectedAnswers: [
          { slotId: "slot-1", expectedAnswer: "Nile" },
          { slotId: "slot-2", expectedAnswer: "Victoria" },
        ],
      },
    });

    await render(<MultiTextQuestion question={question} mode="review" />);

    const lake = screen.getByLabelText("Lake");
    expect(lake).toHaveProp("editable", false);
    expect(lake).toHaveProp("value", "");
    expect(lake).toHaveStyle({ backgroundColor: "#FEE2E2" });
    expect(screen.getByText("✓")).toHaveStyle({ color: "#15803d" });
    expect(screen.getByText("✗")).toHaveStyle({ color: "#b91c1c" });
    expect(screen.getByText("Correct answer: Victoria")).toBeTruthy();
  });

  test("shows no grade mark when a slot has no grade", async () => {
    const question = makeMultiTextQuestion({
      answer: {
        selectedOptionIds: [],
        answers: [
          { slotId: "slot-1", answerText: "Free text", isSlotCorrect: null },
          { slotId: "slot-2", answerText: "Other text", isSlotCorrect: null },
        ],
        isCorrect: null,
        scoreAwarded: null,
        correctOptionIds: [],
        expectedAnswers: [
          { slotId: "slot-1", expectedAnswer: "Expected" },
          { slotId: "slot-2", expectedAnswer: "Expected" },
        ],
      },
    });

    await render(<MultiTextQuestion question={question} mode="review" />);

    expect(screen.getByDisplayValue("Free text")).toHaveProp(
      "editable",
      false,
    );
    expect(screen.queryByText("✓")).toBeNull();
    expect(screen.queryByText("✗")).toBeNull();
    expect(screen.queryByText(/Correct answer:/)).toBeNull();
  });
});
