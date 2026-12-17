import { StyleSheet, TextInput, View } from "react-native";
import type { StyleProp, TextInputProps, ViewStyle } from "react-native";
import { AppText } from "@/components/AppText";

type AppTextFieldProps = TextInputProps & {
  label?: string;
  containerStyle?: StyleProp<ViewStyle>;
};

export function AppTextField({
  label,
  style,
  containerStyle,
  placeholderTextColor = "#6B7280",
  ...rest
}: AppTextFieldProps) {
  return (
    <View style={[styles.container, containerStyle]}>
      {label ? <AppText style={styles.label}>{label}</AppText> : null}
      <TextInput
        accessibilityLabel={rest.accessibilityLabel ?? label}
        placeholderTextColor={placeholderTextColor}
        style={[styles.input, style]}
        {...rest}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    gap: 6,
  },
  label: {
    fontSize: 16,
    color: "#374151",
  },
  input: {
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    fontSize: 20,
    color: "#111827",
  },
});
