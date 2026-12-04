import { cleanup, render } from "@testing-library/react";
import { delay } from "msw";
import { HttpResponse, http } from "msw/http";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { worker } from "@/__tests__/browserMocks";
import AddTag from "../AddTag";
import { FINAL_DATA_SIGNAL } from "../ParseEncodedTagStrings";
import { makeTags, ontologyTagsHandler } from "./mocks/tagsComboboxMocks";
import { TagsComboboxPage } from "./pageObjects/TagsComboboxPage";

const pageObj = new TagsComboboxPage();
let requestedPositions: Array<number>;

beforeEach(() => {
  requestedPositions = [];
  // 50 tags over a 40-per-page window: page 0 has 40 (no end signal), page 1
  // has the last 10. With LOAD_MORE_THRESHOLD=15 the first render does not
  // auto-load page 1, so scrolling is what triggers it.
  worker.use(ontologyTagsHandler({ allTags: makeTags(50), pageSize: 40, requestedPositions }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TagsCombobox (ontologies, paginated)", () => {
  test("cancels the pending filter request when unmounted", async () => {
    const requestedFilters: Array<string> = [];
    worker.use(ontologyTagsHandler({ allTags: makeTags(50), pageSize: 40, requestedPositions, requestedFilters }));
    const { unmount } = render(<AddTag onSelection={vi.fn()} value={[]} enforceOntologies={false} />);
    await pageObj.open();
    await expect.element(pageObj.option("tag-000")).toBeVisible();

    pageObj.filter("tag-04");
    // Let React commit the new filter, which starts its 300 ms debounce, then unmount before it fires.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(requestedFilters).not.toContain("tag-04");
  });

  test.each([
    { pages: "one page", tagCount: 10 },
    { pages: "two pages", tagCount: 50 },
  ])("keeps the first page of suggestions after the debounce fires ($pages)", async ({ tagCount }) => {
    worker.use(ontologyTagsHandler({ allTags: makeTags(tagCount), pageSize: 40, requestedPositions }));
    render(<AddTag onSelection={vi.fn()} value={[]} enforceOntologies={false} />);
    await pageObj.open();
    await expect.element(pageObj.option("tag-000")).toBeVisible();

    await new Promise((resolve) => setTimeout(resolve, 500));

    await expect.element(pageObj.option("tag-000")).toBeVisible();
    expect(requestedPositions).not.toContain(1);
  });

  test("never lists a suggestion twice while a new filter loads", async () => {
    worker.use(ontologyTagsHandler({ allTags: makeTags(5), pageSize: 40, requestedPositions }));
    render(<AddTag onSelection={vi.fn()} value={[]} enforceOntologies={false} />);
    await pageObj.open();
    await expect.element(pageObj.option("tag-000")).toBeVisible();
    const listings: Array<Array<string>> = [];
    const observer = new MutationObserver(() => {
      listings.push([...document.querySelectorAll("[role=option]")].map((o) => o.getAttribute("data-tag-value") ?? ""));
    });
    observer.observe(document.body, { childList: true, subtree: true });

    pageObj.filter("tag-00");
    await new Promise((resolve) => setTimeout(resolve, 600));
    observer.disconnect();

    expect(listings.filter((values) => new Set(values).size !== values.length)).toEqual([]);
  });

  test("renders virtualised tag options when opened", async () => {
    render(<AddTag onSelection={vi.fn()} value={[]} enforceOntologies={false} />);

    await pageObj.open();

    await expect.element(pageObj.option("tag-000")).toBeVisible();
    await expect.element(pageObj.option("tag-005")).toBeVisible();
  });

  test("filters server-side as the user types", async () => {
    render(<AddTag onSelection={vi.fn()} value={[]} enforceOntologies={false} />);
    await pageObj.open();
    await expect.element(pageObj.option("tag-000")).toBeVisible();

    pageObj.filter("tag-04");

    // The matching page (tag-040..tag-049) is fetched and shown; the previously
    // visible non-matching tag-000 is gone.
    await expect.element(pageObj.option("tag-040")).toBeVisible();
    await expect.element(pageObj.option("tag-000")).not.toBeInTheDocument();
  });

  test("encodes special characters in tag filters", async () => {
    const requestedFilters: Array<string> = [];
    worker.use(ontologyTagsHandler({ allTags: [], requestedPositions, requestedFilters }));
    render(<AddTag onSelection={vi.fn()} value={[]} enforceOntologies={false} />);
    await pageObj.open();

    pageObj.filter("alpha&beta?gamma=#delta");

    await expect.poll(() => requestedFilters).toContain("alpha&beta?gamma=#delta");
  });

  test("keeps newer results when an older request finishes later", async () => {
    const requestedFilters: Array<string> = [];
    worker.use(
      http.get("/workspace/editor/structuredDocument/userTagsAndOntologies", async ({ request }) => {
        const tagFilter = new URL(request.url).searchParams.get("tagFilter") ?? "";
        requestedFilters.push(tagFilter);
        if (tagFilter === "old") {
          await delay(700);
          return HttpResponse.json({ data: ["old-result", FINAL_DATA_SIGNAL] });
        }
        if (tagFilter === "new") {
          return HttpResponse.json({ data: ["new-result", FINAL_DATA_SIGNAL] });
        }
        return HttpResponse.json({ data: ["initial", FINAL_DATA_SIGNAL] });
      }),
    );
    render(<AddTag onSelection={vi.fn()} value={[]} enforceOntologies={false} />);
    await pageObj.open();
    await expect.element(pageObj.option("initial")).toBeVisible();

    pageObj.filter("old");
    await expect.poll(() => requestedFilters).toContain("old");
    pageObj.filter("new");
    await expect.element(pageObj.option("new-result")).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 750));

    await expect.element(pageObj.option("new-result")).toBeVisible();
    await expect.element(pageObj.option("old-result")).not.toBeInTheDocument();
  });

  test("does not surface an obsolete request failure after a newer search", async () => {
    const requestedFilters: Array<string> = [];
    worker.use(
      http.get("/workspace/editor/structuredDocument/userTagsAndOntologies", async ({ request }) => {
        const tagFilter = new URL(request.url).searchParams.get("tagFilter") ?? "";
        requestedFilters.push(tagFilter);
        if (tagFilter === "old") {
          await delay(700);
          return HttpResponse.error();
        }
        if (tagFilter === "new") {
          return HttpResponse.json({ data: ["new-result", FINAL_DATA_SIGNAL] });
        }
        return HttpResponse.json({ data: ["initial", FINAL_DATA_SIGNAL] });
      }),
    );
    render(<AddTag onSelection={vi.fn()} value={[]} enforceOntologies={false} />);
    await pageObj.open();
    await expect.element(pageObj.option("initial")).toBeVisible();

    pageObj.filter("old");
    await expect.poll(() => requestedFilters).toContain("old");
    pageObj.filter("new");
    await expect.element(pageObj.option("new-result")).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 750));

    await expect.element(pageObj.option("new-result")).toBeVisible();
    expect(document.body).not.toHaveTextContent("common:tags.errorFetchingTags");
  });

  test("an actively cancelled request cannot mutate the newer request's state", async () => {
    const requests: Array<string> = [];
    const oldRequest: { signal: AbortSignal | null } = { signal: null };
    const jsonResponse = (data: Array<string>) =>
      new Response(JSON.stringify({ data }), {
        headers: { "Content-Type": "application/json" },
      });
    vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
      const requestUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const searchParams = new URL(requestUrl, window.location.origin).searchParams;
      const tagFilter = searchParams.get("tagFilter") ?? "";
      const position = searchParams.get("pos") ?? "0";
      requests.push(`${tagFilter}:${position}`);
      if (tagFilter === "old") {
        oldRequest.signal = init?.signal ?? null;
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(resolve, 1_000);
          oldRequest.signal?.addEventListener(
            "abort",
            () => {
              window.clearTimeout(timer);
              reject(oldRequest.signal?.reason ?? new DOMException("Request aborted", "AbortError"));
            },
            { once: true },
          );
        });
        return jsonResponse(["old-result", FINAL_DATA_SIGNAL]);
      }
      if (tagFilter === "new" && position === "0") {
        await new Promise((resolve) => window.setTimeout(resolve, 250));
        return jsonResponse(Array.from({ length: 40 }, (_, index) => `new-result-${String(index).padStart(3, "0")}`));
      }
      if (tagFilter === "new" && position === "1") {
        return jsonResponse(["new-page-1", FINAL_DATA_SIGNAL]);
      }
      return jsonResponse(["initial", FINAL_DATA_SIGNAL]);
    });
    render(<AddTag onSelection={vi.fn()} value={[]} enforceOntologies={false} />);
    await pageObj.open();
    await expect.element(pageObj.option("initial")).toBeVisible();

    pageObj.filter("old");
    await expect.poll(() => requests).toContain("old:0");
    pageObj.filter("new");
    await expect.poll(() => requests).toContain("new:0");

    expect(oldRequest.signal).not.toBeNull();
    expect(oldRequest.signal?.aborted).toBe(true);
    await expect.element(pageObj.loadingSpinner).toBeVisible();
    expect(document.body).not.toHaveTextContent("common:tags.errorFetchingTags");

    await expect.element(pageObj.option("new-result-000")).toBeVisible();
    await expect.element(pageObj.loadingSpinner).not.toBeVisible();
    await expect.element(pageObj.option("old-result")).not.toBeInTheDocument();
    await pageObj.scrollListToBottom();

    await expect.poll(() => requests).toContain("new:1");
    await expect.element(pageObj.loadingSpinner).not.toBeVisible();
    await expect.element(pageObj.option("new-result-039")).toBeVisible();
    expect(document.body).not.toHaveTextContent("common:tags.errorFetchingTags");
  });

  test("keeps keyboard navigation within the available options", async () => {
    const onSelection = vi.fn();
    worker.use(ontologyTagsHandler({ allTags: makeTags(3), pageSize: 40, requestedPositions }));
    render(<AddTag onSelection={onSelection} value={[]} enforceOntologies={false} />);
    await pageObj.open();
    await expect.element(pageObj.option("tag-000")).toBeVisible();

    await pageObj.filterInput.click();
    for (let press = 0; press < 6; press++) await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{Enter}");

    expect(onSelection).toHaveBeenCalledWith(expect.objectContaining({ value: "tag-002" }));
  });

  test("loads the next page when scrolled near the end (List.onRowsRendered)", async () => {
    render(<AddTag onSelection={vi.fn()} value={[]} enforceOntologies={false} />);
    await pageObj.open();
    await expect.element(pageObj.option("tag-000")).toBeVisible();

    // The first render shows page 0 only; page 1 has not been requested yet.
    expect(requestedPositions).not.toContain(1);

    await pageObj.scrollListToBottom();

    // Scrolling near the end triggers a fetch for pos=1, and a page-1 tag near
    // the scrolled position becomes visible.
    await expect.poll(() => requestedPositions, { timeout: 10000 }).toContain(1);
    await expect.element(pageObj.option("tag-040")).toBeVisible();
  });

  test("selecting an option calls onSelection with the chosen tag", async () => {
    const onSelection = vi.fn();
    render(<AddTag onSelection={onSelection} value={[]} enforceOntologies={false} />);
    await pageObj.open();
    await expect.element(pageObj.option("tag-003")).toBeVisible();

    await pageObj.selectOption("tag-003");

    await expect.poll(() => onSelection.mock.calls.length).toBeGreaterThan(0);
    expect(onSelection).toHaveBeenCalledWith(expect.objectContaining({ value: "tag-003" }));
  });
});
