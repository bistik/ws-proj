import { NativeTabs } from "expo-router/native-tabs";

export default function TabLayout() {
  return (
    <NativeTabs tintColor="#2776f5" backgroundColor="#25292e">
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "house", selected: "house.fill" }}
          md="home"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="worksheets">
        <NativeTabs.Trigger.Label>Worksheet</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{
            default: "list.bullet",
            selected: "list.bullet.rectangle.fill",
          }}
          md="info"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="badges">
        <NativeTabs.Trigger.Label>Badges</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{
            default: "medal",
            selected: "medal.fill",
          }}
          md="workspace_premium"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="user">
        <NativeTabs.Trigger.Label>User</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{
            default: "person.crop.circle",
            selected: "person.crop.circle.fill",
          }}
          md="account_circle"
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
