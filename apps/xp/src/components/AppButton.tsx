import { Pressable, PressableProps, StyleSheet, Text } from "react-native";

type ButtonProps = PressableProps & {
  title: string;
};

export function AppButton({ title, style, ...rest }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      style={(state) => [
        styles.buttonStyle,
        typeof style === "function" ? style(state) : style,
        state.pressed ? styles.pressedStyle : undefined,
      ]}
      {...rest}
    >
      <Text style={styles.defaultText}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  buttonStyle: {
    backgroundColor: "#4052d6",
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderStyle: "solid",
    borderRadius: 12,
  },
  pressedStyle: {
    opacity: 0.7,
  },
  defaultText: {
    fontSize: 20,
    color: "#eaeaea",
  },
});
