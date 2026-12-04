import { describe, expect, test, vi } from "vitest";
import { Optional } from "../../../../util/optional";
import { makeMockSample } from "./mocking";

vi.mock("../../../../common/InvApiService", () => ({ default: {} })); // break import cycle
vi.mock("../../../../stores/stores/getRootStore", () => ({
  default: () => ({
    unitStore: {
      getUnit: () => ({ label: "ml" }),
    },
  }),
}));
describe("method: validate", () => {
  describe("Asserts expiry date.", () => {
    test("Returns false when expiry date is an invalid date.", () => {
      const sample = makeMockSample({
        expiryDate: "2021-13-01",
      });
      expect(sample.validate().isOk).toBe(false);
    });
  });
  describe("Asserts description length.", () => {
    test("Returns true when the description is 2000 characters.", () => {
      const sample = makeMockSample({ description: "x".repeat(2000) });
      sample.currentlyEditableFields.add("description");
      expect(sample.validate().isOk).toBe(true);
    });
    test("Returns false when the description is 2001 characters.", () => {
      const sample = makeMockSample({ description: "x".repeat(2001) });
      sample.currentlyEditableFields.add("description");
      expect(sample.validate().isOk).toBe(false);
    });
  });

  describe("Asserts tag lengths.", () => {
    const tag = (value: string) => ({
      value,
      uri: Optional.empty<string>(),
      vocabulary: Optional.empty<string>(),
      version: Optional.empty<string>(),
    });
    const sampleWithTags = (tags: Array<ReturnType<typeof tag>>) => {
      const sample = makeMockSample();
      sample.tags = tags;
      sample.currentlyEditableFields.add("tags");
      return sample;
    };

    test("accepts 18 short tags instead of measuring object string representations", () => {
      const sample = sampleWithTags(Array.from({ length: 18 }, (_, index) => tag(`tag-${index}`)));

      expect(sample.validate().isOk).toBe(true);
    });

    test("accepts an 8000-character canonical comma-joined value", () => {
      const tags = [...Array.from({ length: 39 }, () => tag("x".repeat(200))), tag("x".repeat(161))];
      const sample = sampleWithTags(tags);

      expect(sample.validate().isOk).toBe(true);
    });

    test("rejects an 8001-character canonical comma-joined value", () => {
      const tags = [...Array.from({ length: 39 }, () => tag("x".repeat(200))), tag("x".repeat(162))];
      const sample = sampleWithTags(tags);

      expect(sample.validate().isOk).toBe(false);
    });

    test("rejects an individual tag over 200 characters", () => {
      const sample = sampleWithTags([tag("x".repeat(201))]);

      expect(sample.validate().isOk).toBe(false);
    });
  });
});
