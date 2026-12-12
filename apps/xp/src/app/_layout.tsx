import { Slot, Stack } from "expo-router";
import { Text, View } from "react-native";

export default function RootLayout() {
  return (
    <Slot />
    // <Stack>
    //   <Text>Layout</Text>
    //   {/* <Stack /> */}
    // </Stack>
  );
  // return <Stack />;
}
