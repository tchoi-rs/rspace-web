import { describe, expect, test, vi } from "vitest";
import { CELSIUS } from "../../../definitions/Units";
import { makeMockSample } from "./mocking";

vi.mock("../../../../common/InvApiService", () => ({ default: {} }));
vi.mock("../../../stores/getRootStore", () => ({
  default: () => ({
    unitStore: { getUnit: () => ({ label: "ml" }) },
  }),
}));

describe("sample create options", () => {
  test.each([
    [1, true],
    [100, true],
    [0, false],
    [101, false],
  ])("validates the new subsample count %i", (count, expected) => {
    const sample = makeMockSample();
    sample.createOptionsParametersState.split.copies = 2;
    sample.createOptionsParametersState.newSubsamplesCount.count = count;
    const countParameter = sample.createOptions[0].parameters?.[0];

    expect(countParameter?.validState()).toBe(expected);
  });
});

test("a template with unspecified temperatures clears stale values", () => {
  const sample = makeMockSample({
    storageTempMin: { numericValue: 2, unitId: CELSIUS },
    storageTempMax: { numericValue: 8, unitId: CELSIUS },
  });

  sample.overrideTemp(null, null);

  expect(sample.storageTempMin).toBeNull();
  expect(sample.storageTempMax).toBeNull();
});
