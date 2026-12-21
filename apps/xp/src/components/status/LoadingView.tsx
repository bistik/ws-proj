import { ActivityIndicator, type ActivityIndicatorProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { statusStyles } from "@/components/status/statusStyles";

type LoadingViewProps = {
  testId: string;
  size?: ActivityIndicatorProps["size"];
};

export function LoadingView({ testId, size = "large" }: LoadingViewProps) {
  return (
    <SafeAreaView style={statusStyles.container}>
      <ActivityIndicator testID={testId} size={size} />
    </SafeAreaView>
  );
}
