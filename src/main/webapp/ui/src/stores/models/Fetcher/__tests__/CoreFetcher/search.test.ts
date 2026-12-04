import { describe, expect, test, vi } from "vitest";
import { silenceConsole } from "@/__tests__/helpers/silenceConsole";
import InvApiService from "../../../../../common/InvApiService";
import { mockFactory } from "../../../../definitions/__tests__/Factory/mocking";
import type { Factory } from "../../../../definitions/Factory";
import CoreFetcher from "../../CoreFetcher";
import "@/__tests__/assertUrlSearchParams";
import type { AxiosResponse } from "axios";

vi.mock("../../../../stores/getRootStore", () => ({
  default: () => ({
    uiStore: {
      addAlert: vi.fn(),
    },
  }),
}));
vi.mock("../../../../../common/InvApiService", () => ({
  default: {
    query: vi.fn(
      () =>
        new Promise<AxiosResponse>((resolve) =>
          resolve({
            data: {
              containers: [],
              totalHits: 0,
            },
            status: 200,
            statusText: "OK",
            headers: {},
            // biome-ignore lint/suspicious/noExplicitAny: initial biome migration
            config: {} as any,
          }),
        ),
    ),
  },
}));
describe("search", () => {
  test.each([{ pageSize: 0 }, { loading: false }, { query: "" }, { pageSize: undefined }])(
    "keeps explicitly supplied falsey parameters: %j",
    (params) => {
      const fetcher = new CoreFetcher(mockFactory(), null);
      expect(fetcher.applySearchParams(params)).toMatchObject(params);
    },
  );

  describe("When a new search is performed,", () => {
    test("a new factory should be created.", async () => {
      const mockNewFactory = vi.fn().mockReturnValue({});
      const factory = mockFactory({
        newFactory: mockNewFactory,
      });
      const fetcher = new CoreFetcher(factory, null);

      await fetcher.search(null, () => {});
      expect(mockNewFactory).toHaveBeenCalled();
    });
    test("and a page size is not specified, then 10 is passed in API call.", async () => {
      const querySpy = vi.spyOn(InvApiService, "query").mockImplementation(() =>
        Promise.resolve({
          data: { containers: [] },
          status: 200,
          statusText: "OK",
          headers: {},
          // biome-ignore lint/suspicious/noExplicitAny: initial biome migration
          config: {} as any,
        }),
      );

      const mockNewFactory = vi.fn<() => Factory>().mockReturnValue({} as Factory);
      const factory = mockFactory({
        newFactory: mockNewFactory,
      });

      const fetcher = new CoreFetcher(factory, null);
      await fetcher.search({}, () => {});
      expect(querySpy).toHaveBeenCalledWith("containers", expect.urlSearchParamContaining({ pageSize: "10" }));
    });

    test("an older response cannot replace a newer search", async () => {
      let resolveOlder: (response: AxiosResponse) => void = () => {};
      let resolveNewer: (response: AxiosResponse) => void = () => {};
      const older = new Promise<AxiosResponse>((resolve) => {
        resolveOlder = resolve;
      });
      const newer = new Promise<AxiosResponse>((resolve) => {
        resolveNewer = resolve;
      });
      vi.spyOn(InvApiService, "query").mockReturnValueOnce(older).mockReturnValueOnce(newer);
      const record = { populateFromJson: vi.fn() };
      const resultFactory = mockFactory({ newRecord: vi.fn().mockReturnValue(record) });
      const fetcher = new CoreFetcher(mockFactory({ newFactory: vi.fn().mockReturnValue(resultFactory) }), null);
      const storeOlder = vi.fn();
      const storeNewer = vi.fn();

      const olderSearch = fetcher.search({ resultType: "CONTAINER", pageNumber: 0 }, storeOlder);
      const newerSearch = fetcher.search({ resultType: "CONTAINER", pageNumber: 1 }, storeNewer);
      resolveNewer({ data: { containers: [{ globalId: "IC2" }], totalHits: 2 } } as AxiosResponse);
      await newerSearch;
      resolveOlder({ data: { containers: [{ globalId: "IC1" }], totalHits: 1 } } as AxiosResponse);
      await olderSearch;

      expect(fetcher.count).toBe(2);
      expect(storeNewer).toHaveBeenCalledOnce();
      expect(storeOlder).not.toHaveBeenCalled();
      expect(fetcher.loading).toBe(false);
    });

    test("an older failure cannot clear newer results or loading state", async () => {
      let rejectOlder: (error: Error) => void = () => {};
      let resolveNewer: (response: AxiosResponse) => void = () => {};
      const older = new Promise<AxiosResponse>((_resolve, reject) => {
        rejectOlder = reject;
      });
      const newer = new Promise<AxiosResponse>((resolve) => {
        resolveNewer = resolve;
      });
      vi.spyOn(InvApiService, "query").mockReturnValueOnce(older).mockReturnValueOnce(newer);
      const record = { populateFromJson: vi.fn() };
      const resultFactory = mockFactory({ newRecord: vi.fn().mockReturnValue(record) });
      const fetcher = new CoreFetcher(mockFactory({ newFactory: vi.fn().mockReturnValue(resultFactory) }), null);
      const storeNewer = vi.fn();

      const olderSearch = fetcher.search({ resultType: "CONTAINER", pageNumber: 0 }, vi.fn());
      const newerSearch = fetcher.search({ resultType: "CONTAINER", pageNumber: 1 }, storeNewer);
      resolveNewer({ data: { containers: [{ globalId: "IC2" }], totalHits: 2 } } as AxiosResponse);
      await newerSearch;
      rejectOlder(new Error("older request failed"));
      await olderSearch;

      expect(fetcher.count).toBe(2);
      expect(storeNewer).toHaveBeenCalledOnce();
      expect(fetcher.loading).toBe(false);
    });

    test("a failed current search clears its loading state", async () => {
      vi.spyOn(InvApiService, "query").mockRejectedValue(new Error("current request failed"));
      const fetcher = new CoreFetcher(mockFactory(), null);
      const restoreConsole = silenceConsole(["error"], ["Could not perform search with parameters"]);

      try {
        const search = fetcher.search({ resultType: "CONTAINER" }, vi.fn());
        expect(fetcher.loading).toBe(true);

        await search;

        expect(fetcher.loading).toBe(false);
      } finally {
        restoreConsole();
      }
    });
  });
});
