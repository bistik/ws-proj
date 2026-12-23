import { StyleSheet } from "react-native";

type FieldSize = "small" | "medium" | "large";

export function getFieldWidth(fieldSize: FieldSize = "medium") {
  if (fieldSize === "small") {
    return "25%";
  }
  if (fieldSize === "large") {
    return "80%";
  }
  return "50%";
}

export const questionStyles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingTop: 16,
    paddingBottom: 48,
    gap: 24,
  },
  prompt: {
    fontSize: 24,
    marginBottom: 12,
  },
  containerQuestion: {
    width: "100%",
    flexGrow: 1,
    alignItems: "center",
    gap: 12,
  },
  question: {
    width: "100%",
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  input: {
    width: "100%",
    textAlign: "center",
  },
  fieldContainer: {
    width: "50%",
    alignItems: "center",
  },
  gradeMark: {
    fontSize: 20,
    fontWeight: "bold",
    textAlign: "center",
  },
  correctMark: {
    color: "#15803d",
  },
  wrongMark: {
    color: "#b91c1c",
  },
  correct: {
    borderColor: "#15803d",
    backgroundColor: "#DCFCE7",
  },
  wrong: {
    borderColor: "#b91c1c",
    backgroundColor: "#FEE2E2",
  },
  option: {
    width: "100%",
    padding: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  selected: {
    borderColor: "#4052d6",
    backgroundColor: "#EEF2FF",
  },
  pressed: {
    opacity: 0.7,
  },
  mark: {
    fontSize: 20,
    fontWeight: "bold",
  },
});
