import { SafeAreaView } from "react-native-safe-area-context";
import { statusStyles } from "@/components/status/statusStyles";
import { AppText } from "../AppText";

type EmptyViewProps = {
  message: string;
};

export function EmptyView({ message }: EmptyViewProps) {
  return (
    <SafeAreaView style={statusStyles.container}>
      <AppText>{message}</AppText>
    </SafeAreaView>
  );
}
