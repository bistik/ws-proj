import { MultiTextQuestion } from "@/components/questions/MultiTextQuestion";
import { SingleTextQuestion } from "@/components/questions/SingleTextQuestion";
import type { ProgressAnswerSlot, ProgressQuestion } from "@/types/api";
import { render, screen } from "@testing-library/react-native";

type AnswerSlotFormat = {
  answerFormat?: "text" | "number";
  fieldSize?: "small" | "medium" | "large";
};

type TestAnswerSlot = ProgressAnswerSlot & AnswerSlotFormat;

function makeSingleTextQuestion(
  slotFormat: AnswerSlotFormat = {},
): ProgressQuestion {
  return {
    id: "question-1",
    position: 1,
    questionType: "short_text",
    promptText: "Explain your answer",
    promptImageUrl: null,
    points: 1,
    options: [],
    answerSlots: [
      { id: "slot-1", slotIndex: 1, slotLabel: "Answer", ...slotFormat },
    ],
    answer: null,
  } as ProgressQuestion;
}

function makeMultiTextQuestion(answerSlots: TestAnswerSlot[]): ProgressQuestion {
  return {
    id: "question-1",
    position: 1,
    questionType: "multi_text",
    promptText: "Name the places",
    promptImageUrl: null,
    points: 4,
    options: [],
    answerSlots,
    answer: null,
  } as ProgressQuestion;
}

const fieldWidths: Array<[AnswerSlotFormat["fieldSize"], string]> = [
  ["small", "25%"],
  ["medium", "50%"],
  ["large", "80%"],
  [undefined, "50%"],
];

describe("text question slot formatting", () => {
  test("maps each fieldSize value to the field width in SingleTextQuestion", async () => {
    const { rerender } = await render(
      <SingleTextQuestion
        question={makeSingleTextQuestion({ fieldSize: "small" })}
        mode="answer"
      />,
    );

    for (const [fieldSize, width] of fieldWidths) {
      await rerender(
        <SingleTextQuestion
          question={makeSingleTextQuestion({ fieldSize })}
          mode="answer"
        />,
      );

      expect(screen.getByLabelText("Answer").parent).toHaveStyle({ width });
    }
  });

  test("maps each fieldSize value to the field width in MultiTextQuestion", async () => {
    const question = makeMultiTextQuestion([
      {
        id: "slot-small",
        slotIndex: 1,
        slotLabel: "Small",
        fieldSize: "small",
      },
      {
        id: "slot-medium",
        slotIndex: 2,
        slotLabel: "Medium",
        fieldSize: "medium",
      },
      {
        id: "slot-large",
        slotIndex: 3,
        slotLabel: "Large",
        fieldSize: "large",
      },
      { id: "slot-default", slotIndex: 4, slotLabel: "Default" },
    ]);

    await render(<MultiTextQuestion question={question} mode="answer" />);

    expect(screen.getByLabelText("Small").parent).toHaveStyle({
      width: "25%",
    });
    expect(screen.getByLabelText("Medium").parent).toHaveStyle({
      width: "50%",
    });
    expect(screen.getByLabelText("Large").parent).toHaveStyle({
      width: "80%",
    });
    expect(screen.getByLabelText("Default").parent).toHaveStyle({
      width: "50%",
    });
  });

  test("applies answerFormat to the keyboard type in SingleTextQuestion", async () => {
    const { rerender } = await render(
      <SingleTextQuestion
        question={makeSingleTextQuestion({ answerFormat: "number" })}
        mode="answer"
      />,
    );

    expect(screen.getByLabelText("Answer")).toHaveProp(
      "keyboardType",
      "numeric",
    );

    await rerender(
      <SingleTextQuestion
        question={makeSingleTextQuestion({ answerFormat: "text" })}
        mode="answer"
      />,
    );

    expect(["default", undefined]).toContain(
      screen.getByLabelText("Answer").props.keyboardType,
    );
  });

  test("applies answerFormat to the keyboard type in MultiTextQuestion", async () => {
    const question = makeMultiTextQuestion([
      {
        id: "slot-number",
        slotIndex: 1,
        slotLabel: "Number",
        answerFormat: "number",
      },
      {
        id: "slot-text",
        slotIndex: 2,
        slotLabel: "Text",
        answerFormat: "text",
      },
    ]);

    await render(<MultiTextQuestion question={question} mode="answer" />);

    expect(screen.getByLabelText("Number")).toHaveProp(
      "keyboardType",
      "numeric",
    );
    expect(["default", undefined]).toContain(
      screen.getByLabelText("Text").props.keyboardType,
    );
  });
});
