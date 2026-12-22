import { StyleSheet } from "react-native";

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
});
