import { describe, expect, test, vi } from "vitest";
import type { AxiosRequestConfig, AxiosResponse } from "@/common/axios";
import InvApiService from "../../../../common/InvApiService";
import { containerAttrs, makeMockContainer } from "./mocking";

vi.mock("../../../../common/InvApiService", () => ({
  default: {
    query: vi.fn(() => {}),
  },
}));
vi.mock("../../../../stores/stores/getRootStore", () => ({
  default: () => ({
    uiStore: {
      addAlert: () => {},
      setPageNavigationConfirmation: () => {},
      setDirty: () => {},
    },
  }),
}));
describe("fetchAdditionalInfo", () => {
  test("Subsequent invocations await the completion of prior in-progress invocations.", async () => {
    const container = makeMockContainer();
    vi.spyOn(InvApiService, "query").mockImplementation(() =>
      Promise.resolve({
        data: containerAttrs(),
        status: 200,
        statusText: "OK",
        headers: {},
        config: {} as AxiosRequestConfig,
      } as AxiosResponse),
    );
    let firstCallDone = false;
    await container.fetchAdditionalInfo().then(() => {
      firstCallDone = true;
    });
    await container.fetchAdditionalInfo();
    /*
     * The second call should not have resolved until the first resolved and
     * set firstCallDone to true
     */
    expect(firstCallDone).toBe(true);
  });

  test("clears loading when the locations image request fails", async () => {
    const container = makeMockContainer({ cType: "IMAGE" });
    vi.spyOn(InvApiService, "query").mockResolvedValue({
      data: containerAttrs({ cType: "IMAGE" }),
      status: 200,
      statusText: "OK",
      headers: {},
      config: {} as AxiosRequestConfig,
    } as AxiosResponse);
    vi.spyOn(container, "fetchImage").mockImplementation((name) =>
      name === "locationsImage" ? Promise.reject(new Error("image unavailable")) : Promise.resolve(null),
    );

    await expect(container.fetchAdditionalInfo()).rejects.toThrow("image unavailable");

    expect(container.loading).toBe(false);
  });
});
