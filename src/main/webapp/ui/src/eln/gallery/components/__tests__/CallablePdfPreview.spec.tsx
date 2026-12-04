import { cleanup, render } from "@testing-library/react";
import { HttpResponse, http } from "msw/http";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { worker } from "@/__tests__/browserMocks";
import { galleryAppShellHandlers } from "@/__tests__/mocks/galleryMocks";
import { expectNoAxeViolations } from "@/__tests__/pageObjects/accessibility";
import { mountedPdfPageNumbers } from "../CallablePdfPreview";
import {
  CallablePdfPreviewStory,
  CallablePdfPreviewWithCorruptedFile,
  CallablePdfPreviewWithError,
  CallablePdfPreviewWithLargePdf,
} from "../CallablePdfPreview.story";
import multiPageSamplePdf from "./fixtures/multi-page-sample.pdf?url";
import singlePageSamplePdf from "./fixtures/single-page-sample.pdf?url";
import { CallablePdfPreviewPage } from "./pageObjects/CallablePdfPreviewPage";

/*
 * PDF MOCKING: react-pdf (pdf.js) loads the PDF URL via a real fetch. We serve
 * each test-document URL with the bytes of a real sample PDF file (imported via
 * Vite `?url` from ./fixtures): a 1-page sample for the single-page cases and a
 * 5-page sample for the multi-page / large cases. The invalid-URL case returns
 * a 404 so pdf.js fires its onLoadError handler, rendering the "Failed to load
 * PDF file" message. The corrupted-URL case returns bytes that are not a valid
 * PDF, triggering the same error path.
 *
 * Gallery app-shell endpoints (preference*, property*, SVG assets, etc.) are
 * handled by galleryAppShellHandlers(); analyticsProperties is in the global
 * appShellHandlers() from browserMocks.ts.
 */

/*
 * Fetch a sample PDF (served by Vite from ./fixtures via the `?url` import)
 * once and cache its bytes, so each handler invocation can hand pdf.js a fresh
 * response from the same buffer. The fixture URL is not under /test-documents,
 * so MSW lets the fetch pass through to Vite (onUnhandledFrame: "bypass").
 */
const pdfBytesCache = new Map<string, Promise<ArrayBuffer>>();
let largePdfRequests = 0;

/** Builds an ASCII-only PDF with enough blank pages to exercise page-window turnover. */
function makeBlankPdf(pageCount: number): Uint8Array {
  const contentObject = pageCount + 3;
  const pageObjects = Array.from({ length: pageCount }, (_, index) => index + 3);
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    `2 0 obj\n<< /Type /Pages /Count ${pageCount} /Kids [${pageObjects
      .map((objectNumber) => `${objectNumber} 0 R`)
      .join(" ")}] >>\nendobj\n`,
    ...pageObjects.map(
      (objectNumber) =>
        `${objectNumber} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents ${contentObject} 0 R >>\nendobj\n`,
    ),
    `${contentObject} 0 obj\n<< /Length 0 >>\nstream\nendstream\nendobj\n`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object) => {
    const offset = pdf.length;
    pdf += object;
    return offset;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

const largePdf = makeBlankPdf(12);

function loadSamplePdf(url: string): Promise<ArrayBuffer> {
  let bytes = pdfBytesCache.get(url);
  if (!bytes) {
    bytes = fetch(url).then((response) => response.arrayBuffer());
    pdfBytesCache.set(url, bytes);
  }
  return bytes;
}

async function servePdf(url: string) {
  return new HttpResponse(await loadSamplePdf(url), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

const pdfHandlers = () => [
  http.get("/test-documents/sample.pdf", () => servePdf(singlePageSamplePdf)),
  http.get("/test-documents/single-page.pdf", () => servePdf(singlePageSamplePdf)),
  http.get("/test-documents/multi-page.pdf", () => servePdf(multiPageSamplePdf)),
  http.get("/test-documents/large-document.pdf", () => {
    largePdfRequests += 1;
    return new HttpResponse(largePdf.slice(), {
      status: 200,
      headers: { "Content-Type": "application/pdf", "Access-Control-Allow-Origin": "*" },
    });
  }),
  http.get("/test-documents/invalid.pdf", () => new HttpResponse("Not Found", { status: 404 })),
  // Deliberately not a valid PDF, to exercise pdf.js's load-error path.
  http.get(
    "/test-documents/corrupted.pdf",
    () =>
      new HttpResponse(new TextEncoder().encode("This is not a valid PDF file"), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Access-Control-Allow-Origin": "*",
        },
      }),
  ),
];

const preview = new CallablePdfPreviewPage();

beforeEach(() => {
  largePdfRequests = 0;
  worker.use(...galleryAppShellHandlers(), ...pdfHandlers());
});

afterEach(() => {
  cleanup();
});

describe("CallablePdfPreview", () => {
  describe("Component mounting and rendering", () => {
    test("Should render the component without errors", async () => {
      render(<CallablePdfPreviewStory />);
      await expect.element(preview.openPdfButton).toBeVisible();
    });

    test("Should render all interactive buttons", async () => {
      render(<CallablePdfPreviewStory />);
      await expect.element(preview.openPdfButton).toBeVisible();
      await expect.element(preview.openPdfButton).toBeEnabled();
      await expect.element(preview.openMultiPagePdfButton).toBeVisible();
      await expect.element(preview.openMultiPagePdfButton).toBeEnabled();
      await expect.element(preview.openSinglePagePdfButton).toBeVisible();
      await expect.element(preview.openSinglePagePdfButton).toBeEnabled();
    });
  });

  describe("PDF dialog functionality", () => {
    test("Should open PDF dialog when preview is triggered", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
    });

    test("Should load and display PDF document", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForDocument();
      await expect.element(preview.pdfDocument).toBeVisible();
      await preview.waitForFirstPage();
      await expect.element(preview.firstPage).toBeVisible();
    });

    test("Should close dialog with close button", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.clickClose();
      await expect.element(preview.dialog).not.toBeInTheDocument();
    });

    test("Should close dialog with escape key", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.pressEscape();
      await expect.element(preview.dialog).not.toBeInTheDocument();
    });
  });

  describe("Zoom functionality", () => {
    test("Should display zoom controls", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
      await expect.element(preview.zoomInButton).toBeVisible();
      await expect.element(preview.zoomOutButton).toBeVisible();
      await expect.element(preview.resetZoomButton).toBeVisible();
    });

    test("Should have reset zoom button disabled initially", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
      await expect.element(preview.resetZoomButton).toBeDisabled();
    });

    test("Should zoom in when zoom in button is clicked", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForFirstPage();

      const pageEl = preview.firstPage.element();
      const initialWidth = pageEl.getBoundingClientRect().width;

      await preview.clickZoomIn();

      await expect.poll(() => preview.firstPage.element().getBoundingClientRect().width).toBeGreaterThan(initialWidth);
    });

    test("Should enable reset zoom button after zooming", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForFirstPage();
      await preview.clickZoomIn();
      await expect.element(preview.resetZoomButton).toBeEnabled();
    });

    test("Should zoom out when zoom out button is clicked", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForFirstPage();

      // Zoom in twice first so there is room to zoom back out
      await preview.clickZoomIn();
      await preview.clickZoomIn();

      const pageEl = preview.firstPage.element();
      const zoomedInWidth = pageEl.getBoundingClientRect().width;

      await preview.clickZoomOut();

      await expect.poll(() => preview.firstPage.element().getBoundingClientRect().width).toBeLessThan(zoomedInWidth);
    });

    test("Should reset zoom level when reset button is clicked", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForFirstPage();

      const pageEl = preview.firstPage.element();
      const initialWidth = pageEl.getBoundingClientRect().width;

      await preview.clickZoomIn();
      await expect.poll(() => preview.firstPage.element().getBoundingClientRect().width).toBeGreaterThan(initialWidth);

      await preview.clickResetZoom();

      // After reset the button should be disabled again
      await expect.element(preview.resetZoomButton).toBeDisabled();
    });
  });

  describe("Multi-page PDF support", () => {
    test("Should open dialog for multi-page PDF", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenMultiPagePdf();
      await expect.element(preview.dialog).toBeVisible();
    });

    test("Should load multi-page PDF document", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenMultiPagePdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForDocument();
      await expect.element(preview.pdfDocument).toBeVisible();
    });

    test("Should render multiple pages for multi-page PDF", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenMultiPagePdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForDocument();
      const pageCount = await preview.waitForMultiplePages();
      expect(pageCount).toBeGreaterThan(1);
    });

    test("Should open dialog for single page PDF", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenSinglePagePdf();
      await expect.element(preview.dialog).toBeVisible();
    });

    test("Should load single page PDF document", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenSinglePagePdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForDocument();
      await expect.element(preview.pdfDocument).toBeVisible();
    });

    test("Should display single page PDF", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenSinglePagePdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForDocument();
      await preview.waitForFirstPage();
      await expect.element(preview.firstPage).toBeVisible();
    });
  });

  describe("Large PDF handling", () => {
    test("Computes a bounded five-page render window for large documents", () => {
      expect(mountedPdfPageNumbers(1000, 500)).toEqual([498, 499, 500, 501, 502]);
    });

    test("turns over a bounded canvas window while scrolling a large document", async () => {
      render(<CallablePdfPreviewWithLargePdf />);
      await preview.clickOpenLargePdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForDocument();
      await preview.waitForFirstPage();
      await expect.element(preview.canvasForPage(1)).toBeVisible();
      const firstCanvas = preview.canvasForPage(1).element();

      expect(preview.renderedCanvasCount).toBeLessThanOrEqual(5);
      expect(largePdfRequests).toBe(1);

      await preview.scrollToPage(10);
      await expect.element(preview.canvasForPage(10)).toBeVisible();

      expect(preview.renderedPageNumbers).toContain(10);
      expect(preview.renderedPageNumbers).not.toContain(1);
      expect(preview.renderedCanvasCount).toBeLessThanOrEqual(5);
      expect(firstCanvas).not.toBeInTheDocument();
      expect(largePdfRequests).toBe(1);

      await preview.clickClose();
      await expect.element(preview.dialog).not.toBeInTheDocument();
      expect(preview.renderedCanvasCount).toBe(0);
      expect(largePdfRequests).toBe(1);
    });
  });

  describe("Error handling", () => {
    test("Should open dialog for invalid PDF URLs", async () => {
      render(<CallablePdfPreviewWithError />);
      await preview.clickOpenInvalidPdf();
      await expect.element(preview.dialog).toBeVisible();
    });

    test("Should display error message for invalid PDF URLs", async () => {
      render(<CallablePdfPreviewWithError />);
      await preview.clickOpenInvalidPdf();
      await expect.element(preview.dialog).toBeVisible();
      await expect.element(preview.loadErrorText).toBeVisible();
    });

    test("Should open dialog for corrupted PDF files", async () => {
      render(<CallablePdfPreviewWithCorruptedFile />);
      await preview.clickOpenCorruptedPdf();
      await expect.element(preview.dialog).toBeVisible();
    });

    test("Should display error message for corrupted PDF files", async () => {
      render(<CallablePdfPreviewWithCorruptedFile />);
      await preview.clickOpenCorruptedPdf();
      await expect.element(preview.dialog).toBeVisible();
      await expect.element(preview.loadErrorText).toBeVisible();
    });
  });

  describe("Accessibility", () => {
    test("Should have no axe violations", async () => {
      render(<CallablePdfPreviewStory />);
      await expect.element(preview.openPdfButton).toBeVisible();
      await expectNoAxeViolations();
    });

    test("Should have no axe violations in open dialog", async () => {
      render(<CallablePdfPreviewStory />);
      await preview.clickOpenPdf();
      await expect.element(preview.dialog).toBeVisible();
      await preview.waitForFirstPage();
      // Axe must measure the final colors, not the dialog's fade-in opacity.
      await Promise.allSettled(document.getAnimations().map((animation) => animation.finished));
      await expectNoAxeViolations();
    });
  });
});
