import { describe, expect, test, vi } from "vitest";
import "@/__tests__/__mocks__/matchMedia";
import { ThemeProvider } from "@mui/material/styles";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeMockSample } from "../../../../../stores/models/__tests__/SampleModel/mocking";
import materialTheme from "../../../../../theme";
import Fields from "../Fields";

vi.mock("../../../../../components/Ketcher/KetcherDialog", () => ({
  default: vi.fn(() => <div></div>),
}));
vi.mock("../../../../../components/Inputs/TimeField", () => ({
  default: ({ onChange, value }: { onChange: (event: { target: { value: string } }) => void; value: string }) => (
    <input aria-label="time field" value={value} onChange={onChange} />
  ),
  isValidTimeFieldValue: (value: string | null) =>
    value === null || value === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(value),
}));
describe("Fields", () => {
  describe("Sample with number field behaves correctly.", () => {
    test("Checks validity of input", () => {
      const INITIAL_VALUE = "2";
      const activeResult = makeMockSample({
        fields: [
          {
            attachment: null,
            columnIndex: 1,
            content: INITIAL_VALUE,
            definition: null,
            globalId: "SF19",
            id: 19,
            mandatory: false,
            name: "MyNumber",
            selectedOptions: null,
            type: "number",
          },
        ],
      });
      vi.spyOn(activeResult, "setAttributesDirty").mockImplementation(() => {});
      const { container } = render(
        <ThemeProvider theme={materialTheme}>
          <Fields onErrorStateChange={() => {}} sample={activeResult} />
        </ThemeProvider>,
      );
      const input = screen.getByDisplayValue(INITIAL_VALUE);
      fireEvent.input(input, {
        target: {
          checkValidity: () => false,
        },
      });
      expect(container).toMatchTextContent("Invalid value. Please enter a valid value.");
    });
    test("Keeps a valid decimal number valid", () => {
      const activeResult = makeMockSample({
        fields: [
          {
            attachment: null,
            columnIndex: 1,
            content: "2",
            definition: null,
            globalId: "SF19",
            id: 19,
            mandatory: false,
            name: "MyNumber",
            selectedOptions: null,
            type: "number",
          },
        ],
      });
      render(
        <ThemeProvider theme={materialTheme}>
          <Fields onErrorStateChange={() => {}} sample={activeResult} />
        </ThemeProvider>,
      );

      const input = screen.getByDisplayValue("2");
      fireEvent.input(input, { target: { value: "12.5" } });

      expect(activeResult.fields[0].error).toBe(false);
    });
    test("Passed step='any' to input", () => {
      const INITIAL_VALUE = "2";
      const activeResult = makeMockSample({
        fields: [
          {
            attachment: null,
            columnIndex: 1,
            content: INITIAL_VALUE,
            definition: null,
            globalId: "SF19",
            id: 19,
            mandatory: false,
            name: "MyNumber",
            selectedOptions: null,
            type: "number",
          },
        ],
      });
      vi.spyOn(activeResult, "setAttributesDirty").mockImplementation(() => {});
      render(
        <ThemeProvider theme={materialTheme}>
          <Fields onErrorStateChange={() => {}} sample={activeResult} />
        </ThemeProvider>,
      );
      const input = screen.getByDisplayValue(INITIAL_VALUE);
      expect(input).toHaveAttribute("step", "any");
    });
  });

  test("Accepts a valid HH:mm time", async () => {
    const user = userEvent.setup();
    const activeResult = makeMockSample({
      fields: [
        {
          attachment: null,
          columnIndex: 1,
          content: "10:00",
          definition: null,
          globalId: "SF20",
          id: 20,
          mandatory: false,
          name: "Start time",
          selectedOptions: null,
          type: "time",
        },
      ],
    });
    render(
      <ThemeProvider theme={materialTheme}>
        <Fields onErrorStateChange={() => {}} sample={activeResult} />
      </ThemeProvider>,
    );

    const input = screen.getByRole("textbox", { name: "time field" });
    await user.clear(input);
    await user.type(input, "12:34");

    expect(activeResult.fields[0].error).toBe(false);
  });
});
