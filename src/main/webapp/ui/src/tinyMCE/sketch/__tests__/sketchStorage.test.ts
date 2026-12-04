import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));

type StoredTemplate = { data: string; storageKey: string };
type SketchDialog = {
  calculateNextIndex: () => number;
  listTemplates: (done: (templates: Array<StoredTemplate>) => void) => void;
  storeTemplate: (data: string, index: number, done: () => void) => void;
};

function loadSketchStorage() {
  const entries = new Map<string, string>([
    ["template-0", "legacy template"],
    ["template-4", "another legacy template"],
  ]);
  const localStorage = {
    get length() {
      return entries.size;
    },
    key(index: number) {
      return Array.from(entries.keys())[index] ?? null;
    },
    getItem(key: string) {
      return entries.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      entries.set(key, value);
    },
    removeItem(key: string) {
      entries.delete(key);
    },
  };
  const parent = { currentUserId: "101" };
  const $ = vi.fn(() => ({ ready: vi.fn() }));
  const sandbox: Record<string, unknown> = {
    $,
    document: {},
    localStorage,
    parent,
    window: {},
    setTimeout(callback: () => void) {
      callback();
      return 1;
    },
  };
  const source = readFileSync(
    resolve(__dirname, "../../../../../scripts/externalTinymcePlugins/sketch/js/main.js"),
    "utf8",
  );
  runInNewContext(source, sandbox);
  return {
    entries,
    parent,
    dialog: sandbox.sketchDialog as SketchDialog,
    deleteTemplate: sandbox.deleteSketchTemplate as (storageKey: string) => void,
  };
}

function listTemplates(dialog: SketchDialog): Array<StoredTemplate> {
  let templates: Array<StoredTemplate> = [];
  dialog.listTemplates((items) => {
    templates = Array.from(items, ({ data, storageKey }) => ({ data, storageKey }));
  });
  return templates;
}

describe("sketch template storage", () => {
  it("keeps templates in a user namespace and ignores legacy unscoped keys", () => {
    const { entries, parent, dialog } = loadSketchStorage();
    dialog.storeTemplate("user one", 0, vi.fn());
    dialog.storeTemplate("user one second", 2, vi.fn());

    expect(listTemplates(dialog)).toEqual([
      { data: "user one", storageKey: "rspace:sketch:v1:user:101:template:0" },
      { data: "user one second", storageKey: "rspace:sketch:v1:user:101:template:2" },
    ]);
    expect(dialog.calculateNextIndex()).toBe(3);

    parent.currentUserId = "202";
    expect(listTemplates(dialog)).toEqual([]);
    expect(entries.get("template-0")).toBe("legacy template");
    expect(entries.get("template-4")).toBe("another legacy template");
  });

  it("deletes the actual storage key for a non-sequential template index", () => {
    const { dialog, deleteTemplate } = loadSketchStorage();
    dialog.storeTemplate("first", 0, vi.fn());
    dialog.storeTemplate("third", 2, vi.fn());

    deleteTemplate("rspace:sketch:v1:user:101:template:2");

    expect(listTemplates(dialog)).toEqual([{ data: "first", storageKey: "rspace:sketch:v1:user:101:template:0" }]);
    expect(dialog.calculateNextIndex()).toBe(1);
  });
});
