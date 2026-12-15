import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import { useAuth } from "@/utils/authContext";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function Login() {
  const authContext = useAuth();

  return (
    <SafeAreaView style={styles.container}>
      <AppText>Login screen</AppText>
      <AppButton title="Login" onPress={authContext.login} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
