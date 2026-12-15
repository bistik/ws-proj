import { Pressable, PressableProps, StyleSheet, Text } from "react-native";

type ButtonProps = PressableProps & {
  title: string;
  onPress?: () => void;
};

export function AppButton({ title, onPress, ...rest }: ButtonProps) {
  return (
    <Pressable style={styles.buttonStyle} onPress={onPress} {...rest}>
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
  defaultText: {
    fontSize: 20,
    color: "#eaeaea",
  },
});
