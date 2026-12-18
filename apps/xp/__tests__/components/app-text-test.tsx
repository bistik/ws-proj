import { AppText } from "@/components/AppText";
import { render } from "@testing-library/react-native";

describe("<AppText />", () => {
  test("Text renders correctly on AppText", async () => {
    const { getByText } = await render(<AppText>Hello</AppText>);

    getByText("Hello");
  });
});
