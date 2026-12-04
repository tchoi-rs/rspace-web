import { expect, test, vi } from "vitest";
import type { ListOfMaterials } from "../../models/MaterialsModel";
import MaterialsStore from "../MaterialsStore";
import type { RootStore } from "../RootStore";

test.each(["field not loaded", "list absent"])("refetches authoritative field lists when the %s", async (scenario) => {
  const store = new MaterialsStore({} as RootStore);
  const refresh = vi.spyOn(store, "getFieldMaterialsListings").mockResolvedValue();
  if (scenario === "list absent") store.fieldLists.set(5, []);

  store.replaceListInField({ id: 9 } as ListOfMaterials, 5);

  expect(refresh).toHaveBeenCalledWith(5);
});
