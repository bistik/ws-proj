import { Link } from "expo-router";
import { StyleSheet, Text } from "react-native";
import { View } from "react-native";

export default function XpScreen() {
  return (
    <View style={styles.container}>
      <Text>XP screen</Text>
      <Link href="/">Home</Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
