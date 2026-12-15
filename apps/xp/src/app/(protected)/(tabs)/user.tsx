import { AppButton } from "@/components/AppButton";
import { AppText } from "@/components/AppText";
import { useAuth } from "@/utils/authContext";
import { Link } from "expo-router";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function Index() {
  const authContext = useAuth();

  return (
    <SafeAreaView style={styles.container}>
      <AppText>User index</AppText>
      <Link href="/">Home</Link>
      <AppButton title="Logout" onPress={authContext.logout} />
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
