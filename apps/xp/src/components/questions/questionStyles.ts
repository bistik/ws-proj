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
});
