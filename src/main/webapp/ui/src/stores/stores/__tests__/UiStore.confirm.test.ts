import { expect, test, vi } from "vitest";
import type { RootStore } from "../RootStore";
import UiStore from "../UiStore";

const makeStore = () => new UiStore({} as RootStore);

test("closing a confirmation externally settles it as false", async () => {
  const store = makeStore();
  const result = store.confirm("Title", "Message");

  store.closeConfirmationDialog();

  await expect(result).resolves.toBe(false);
});

test("completion of a closed confirmation cannot close a newer dialog", async () => {
  let finishOldAction: () => void = () => {};
  const oldAction = new Promise<void>((resolve) => {
    finishOldAction = resolve;
  });
  const store = makeStore();
  const oldResult = store.confirm("Old", "Old message", "Yes", "No", () => oldAction);
  store.confirmationDialogProps?.yes();
  store.closeConfirmationDialog();
  await expect(oldResult).resolves.toBe(false);

  const newResult = store.confirm("New", "New message");
  finishOldAction();
  await oldAction;
  await vi.waitFor(() => expect(store.confirmationDialogProps?.title).toBe("New"));

  store.confirmationDialogProps?.no();
  await expect(newResult).resolves.toBe(false);
});
