import { beforeEach, expect, test, vi } from "vitest";
import type { AxiosResponse } from "@/common/axios";
import InvApiService from "../../../../common/InvApiService";
import { ListOfMaterials } from "../../MaterialsModel";
import { sampleAttrs } from "../SampleModel/mocking";

const trackEvent = vi.hoisted(() => vi.fn());

vi.mock("../../../../common/InvApiService", () => ({
  default: {
    update: vi.fn(),
  },
}));
vi.mock("../../../stores/getRootStore", () => ({
  default: () => ({
    materialsStore: { canEdit: true },
    trackingStore: { trackEvent },
    uiStore: { addAlert: vi.fn() },
    unitStore: { getUnit: () => ({ label: "ml" }) },
  }),
}));

beforeEach(() => {
  trackEvent.mockClear();
  vi.mocked(InvApiService.update).mockResolvedValue({ data: undefined } as AxiosResponse);
});

test("tracks inventory quantity updates after their deltas are reset", async () => {
  const list = new ListOfMaterials({
    id: 1,
    name: "Materials",
    description: "",
    elnFieldId: 2,
    materials: [{ invRec: sampleAttrs(), usedQuantity: { numericValue: 1, unitId: 3 } }],
  });
  const material = list.materials[0];
  material.selected = true;
  material.updateInventoryQuantity = true;
  material.usedQuantityDelta = 1;

  await list.update();

  expect(material.usedQuantityDelta).toBe(0);
  expect(trackEvent).toHaveBeenCalledWith("user:update_quantities:list_of_materials:document_editor", {
    id: 1,
    elnFieldId: 2,
  });
});
