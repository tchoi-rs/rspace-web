import { beforeEach, expect, test, vi } from "vitest";
import InvApiService from "../../../../common/InvApiService";
import type { Alert } from "../../../contexts/Alert";
import { makeMockSample } from "./mocking";

const addAlert = vi.hoisted(() => vi.fn());

vi.mock("../../../../common/InvApiService", () => ({
  default: { post: vi.fn() },
}));
vi.mock("../../../stores/getRootStore", () => ({
  default: () => ({
    uiStore: { addAlert },
    trackingStore: { trackEvent: vi.fn() },
    searchStore: { activeResult: null, search: { setActiveResult: vi.fn() } },
    peopleStore: { currentUser: null },
    unitStore: { getUnit: () => ({ label: "ml" }) },
  }),
}));

beforeEach(() => {
  addAlert.mockClear();
});

test("a validation failure on create retries create", async () => {
  vi.mocked(InvApiService.post).mockRejectedValue({
    response: {
      status: 400,
      data: { data: { validationErrors: [{ field: "name", message: "invalid" }] } },
    },
  });
  const sample = makeMockSample({ id: null, globalId: null });

  await expect(sample.create()).rejects.toBeDefined();

  const alert = addAlert.mock.calls
    .map(([candidate]) => candidate as Alert)
    .find((candidate) => candidate.retryFunction);
  expect(alert).toBeDefined();
  const create = vi.spyOn(sample, "create").mockResolvedValue();
  await alert?.retryFunction?.();
  expect(create).toHaveBeenCalledOnce();
});

test("acquiring or extending an edit lock clears the expired flag", () => {
  const sample = makeMockSample();
  sample.lockExpired = true;
  sample.lastEditInput = new Date();

  sample.handleLockExpiry(300);

  expect(sample.lockExpired).toBe(false);
  clearInterval(sample.expiryCheckInterval);
});
