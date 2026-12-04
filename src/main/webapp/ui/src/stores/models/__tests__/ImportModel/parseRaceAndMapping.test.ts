import { beforeEach, expect, test, vi } from "vitest";
import type { AxiosResponse } from "@/common/axios";
import InvApiService from "../../../../common/InvApiService";
import ImportModel from "../../ImportModel";

vi.mock("../../../../common/InvApiService", () => ({
  default: { post: vi.fn() },
}));
vi.mock("../../../stores/getRootStore", () => ({
  default: () => ({
    uiStore: { setDirty: vi.fn(), unsetDirty: vi.fn() },
  }),
}));

const containerParse = (columnName: string): AxiosResponse =>
  ({
    data: {
      columnNames: [columnName],
      columnsWithoutBlankValue: [columnName],
      blankColumns: [],
      fieldMappings: {},
    },
  }) as AxiosResponse;

beforeEach(() => {
  vi.mocked(InvApiService.post).mockReset();
});

test("a stale CSV parse cannot replace mappings for a newer file", async () => {
  let resolveFirst: (value: ReturnType<typeof containerParse>) => void = () => {};
  let resolveSecond: (value: ReturnType<typeof containerParse>) => void = () => {};
  const first = new Promise<ReturnType<typeof containerParse>>((resolve) => {
    resolveFirst = resolve;
  });
  const second = new Promise<ReturnType<typeof containerParse>>((resolve) => {
    resolveSecond = resolve;
  });
  vi.mocked(InvApiService.post).mockReturnValueOnce(first).mockReturnValueOnce(second);
  const model = new ImportModel("CONTAINERS");

  model.setFile(new File(["first"], "first.csv"));
  model.setFile(new File(["second"], "second.csv"));
  resolveSecond(containerParse("second-column"));
  await vi.waitFor(() =>
    expect(model.containersMappings.map(({ columnName }) => columnName)).toEqual(["second-column"]),
  );
  resolveFirst(containerParse("first-column"));
  await first;

  expect(model.fileByRecordType?.name).toBe("second.csv");
  expect(model.containersMappings.map(({ columnName }) => columnName)).toEqual(["second-column"]);
});

test("renaming a field preserves its mapping to the original template field", async () => {
  vi.mocked(InvApiService.post).mockResolvedValue({
    data: {
      columnNames: ["column-a", "column-b"],
      columnsWithoutBlankValue: ["column-a", "column-b"],
      blankColumns: [],
      fieldNameForColumnName: { "column-a": "Original A", "column-b": "Original B" },
      templateInfo: {
        name: "Imported template",
        fields: [
          { name: "Original A", type: "string", content: "first" },
          { name: "Original B", type: "number", content: "second" },
        ],
      },
      quantityUnitForColumn: {},
      radioOptionsForColumn: {},
      fieldMappings: {},
    },
  } as AxiosResponse);
  const model = new ImportModel("SAMPLES");
  model.samplesFile = new File(["sample"], "sample.csv");
  await model.parseCsvFile();

  model.samplesMappings[0].setFieldName("Renamed A");
  const transformed = model.transformTemplateInfoForSubmission();

  expect("fields" in transformed ? transformed.fields : []).toEqual([
    expect.objectContaining({ name: "Renamed A", content: "first" }),
    expect.objectContaining({ name: "Original B", content: "second" }),
  ]);
});
