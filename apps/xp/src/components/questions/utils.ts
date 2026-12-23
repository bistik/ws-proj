import { questionStyles } from "./questionStyles";

type FieldSize = "small" | "medium" | "large";

export function getWidthStyle(fieldSize?: FieldSize) {
  if (fieldSize === "small") {
    return questionStyles.smallWidth;
  }
  if (fieldSize === "large") {
    return questionStyles.largeWidth;
  }
  return questionStyles.mediumWidth;
}
