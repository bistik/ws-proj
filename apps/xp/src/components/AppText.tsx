import { StyleSheet, Text, type TextProps } from "react-native";

export function AppText({ style, ...props }: TextProps) {
  return <Text style={[styles.defaultText, style]} {...props} />;
}

const styles = StyleSheet.create({
  defaultText: {
    fontSize: 20,
    color: "#111827",
  },
});
