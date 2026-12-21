import { SafeAreaView } from "react-native-safe-area-context";
import { AppText } from "@/components/AppText";
import { AppButton } from "@/components/AppButton";
import { statusStyles } from "@/components/status/statusStyles";

type ErrorViewProps = {
  message: string;
  error: Error;
  onRetry: () => void;
};

export function ErrorView({ message, error, onRetry }: ErrorViewProps) {
  return (
    <SafeAreaView style={[statusStyles.container]}>
      <AppText>{message}</AppText>
      <AppText>{error.message}</AppText>
      <AppButton title="Retry" onPress={() => onRetry()} />
    </SafeAreaView>
  );
}
