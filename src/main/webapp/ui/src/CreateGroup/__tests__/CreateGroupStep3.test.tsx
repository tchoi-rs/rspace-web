import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { silenceConsole } from "@/__tests__/helpers/silenceConsole";
import CreateGroupStep3 from "../CreateGroupStep3";

const { mockGet } = vi.hoisted(() => ({
  mockGet: vi.fn(),
}));

vi.mock("@/common/axios", () => ({
  default: { get: mockGet },
}));

beforeEach(() => {
  mockGet.mockReset();
  mockGet.mockResolvedValue({ data: { data: [] } });
});

afterEach(() => vi.unstubAllGlobals());

test("passes user searches through Axios query parameters", async () => {
  vi.stubGlobal("$", (selector: string) => document.querySelectorAll(selector));
  const component = new CreateGroupStep3({});
  component.displayExistingUsers = vi.fn();

  component.getCurrentUsers("person+lab?@example.com");

  expect(mockGet).toHaveBeenCalledWith("/cloud/ajax/searchPublicUserInfoList", {
    params: { term: "person+lab?@example.com" },
  });
  await waitFor(() => expect(component.displayExistingUsers).toHaveBeenCalledWith([]));
});

test("keeps invitations unique across repeated entry, case variants and both panels", async () => {
  const user = userEvent.setup();
  const updateInvitedMembers = vi.fn();
  vi.stubGlobal("$", (selector: string) => document.querySelectorAll(selector));
  // The legacy chip list has no React keys.
  const restoreConsole = silenceConsole(["error"], ['Each child in a list should have a unique "key" prop']);
  try {
    render(
      <CreateGroupStep3
        existingUsers={["member@example.com"]}
        newUsers={[]}
        updateInvitedMembers={updateInvitedMembers}
      />,
    );
    const input = screen.getByRole("textbox");
    const invite = async (email: string) => {
      await user.click(input);
      await user.paste(email);
      await user.keyboard("{Enter}");
    };
    await invite("invite@example.com");
    await invite("invite@example.com");
    await invite("INVITE@example.com");
    await invite("member@example.com");

    expect(input).toHaveValue("");
    expect(screen.getAllByRole("button", { name: "invite@example.com" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "member@example.com" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "INVITE@example.com" })).not.toBeInTheDocument();
    expect(updateInvitedMembers).toHaveBeenLastCalledWith(["member@example.com"], ["invite@example.com"]);
  } finally {
    restoreConsole();
  }
});
