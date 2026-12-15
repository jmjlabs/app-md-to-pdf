import { compileMarkdownToPdf } from "./pdf-writer";
import type { PageFormat, PaginatedPage, PdfFontKey } from "./types";

const SAMPLE_SPEC_MD = `# Native PDF 1.4 Typesetting Engine

Most browser Markdown-to-PDF tools rely on headless Chromium print dialogs or multi-megabyte third-party bundles. **app-md-to-pdf** compiles CommonMark & GFM AST blocks directly into a binary **ISO 32000-1 (PDF 1.4)** byte stream with exact byte-offset cross-reference tables.

## Architectural Pipeline

1. **Inline & Block AST Parser:** Extracts headings, paragraphs, code blocks, GFM tables, lists, and styled runs.
2. **AFM Metric Line Wrapper:** Measures proportional Type-1 character widths in points (1/72 inch) and breaks lines cleanly.
3. **Multi-Page Paginator:** Tracks bottom-up Cartesian coordinates and emits automatic page breaks with running headers & footers.

## Standard Type-1 Font Mapping

| PDF Resource | PostScript BaseFont | Usage Role |
| --- | --- | --- |
| /F1 | Helvetica | Body prose & running headers |
| /F2 | Helvetica-Bold | Headings, table headers & emphasis |
| /F3 | Helvetica-Oblique | Italicized terms & citations |
| /F4 | Courier | Monospace code blocks & inline spans |

## Binary Serialization Sample

\`\`\`typescript
const { pdfBytes, pages } = compileMarkdownToPdf(source, {
  format: "A4",
  marginPt: 54,
});
\`\`\`

> Every downloaded PDF embeds exact 10-digit xref byte offsets and renders identically in Preview, Acrobat, and browser PDF viewers without external font downloads.
`;

function cssFontForKey(font: PdfFontKey, sizePt: number): string {
  switch (font) {
    case "F2":
      return `700 ${sizePt}px Helvetica, Arial, sans-serif`;
    case "F3":
      return `italic 400 ${sizePt}px Helvetica, Arial, sans-serif`;
    case "F4":
      return `400 ${sizePt}px ui-monospace, Menlo, Courier, monospace`;
    default:
      return `400 ${sizePt}px Helvetica, Arial, sans-serif`;
  }
}

function rgbTupleToCss(rgb: [number, number, number]): string {
  return `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;
}

function renderPageProofCanvas(page: PaginatedPage): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.className = "page-canvas";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(page.widthPt * dpr);
  canvas.height = Math.round(page.heightPt * dpr);
  canvas.style.width = `${Math.round(page.widthPt * 0.88)}px`;

  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, page.widthPt, page.heightPt);

  // Render exact PDF bottom-up coordinates onto top-down HTML5 Canvas (`canvasY = heightPt - pdfY`)
  for (const op of page.ops) {
    if (op.kind === "rect") {
      const topY = page.heightPt - op.y - op.height;
      if (op.fillRgb) {
        ctx.fillStyle = rgbTupleToCss(op.fillRgb);
        ctx.fillRect(op.x, topY, op.width, op.height);
      }
      if (op.strokeRgb) {
        ctx.strokeStyle = rgbTupleToCss(op.strokeRgb);
        ctx.lineWidth = op.lineWidth ?? 1;
        ctx.strokeRect(op.x, topY, op.width, op.height);
      }
    } else if (op.kind === "line") {
      ctx.strokeStyle = rgbTupleToCss(op.strokeRgb);
      ctx.lineWidth = op.lineWidth;
      ctx.beginPath();
      ctx.moveTo(op.x1, page.heightPt - op.y1);
      ctx.lineTo(op.x2, page.heightPt - op.y2);
      ctx.stroke();
    } else if (op.kind === "text") {
      ctx.fillStyle = rgbTupleToCss(op.colorRgb);
      ctx.font = cssFontForKey(op.font, op.sizePt);
      ctx.fillText(op.text, op.x, page.heightPt - op.y);
    }
  }

  return canvas;
}

function bootstrap(): void {
  const mdInput = document.getElementById("md-source") as HTMLTextAreaElement | null;
  const formatSelect = document.getElementById("format-select") as HTMLSelectElement | null;
  const fontSizeSelect = document.getElementById("fontsize-select") as HTMLSelectElement | null;
  const headerInput = document.getElementById("header-input") as HTMLInputElement | null;
  const dlBtn = document.getElementById("download-pdf-btn");
  const sheetsScroll = document.getElementById("sheets-scroll");
  const telemetry = document.getElementById("pdf-telemetry");

  if (!mdInput || !sheetsScroll) {
    throw new Error("Missing md-to-pdf studio elements");
  }

  mdInput.value = SAMPLE_SPEC_MD;
  let latestPdfBytes = new Uint8Array(0);

  const recompile = (): void => {
    const format = (formatSelect?.value ?? "A4") as PageFormat;
    const baseFontSizePt = Number(fontSizeSelect?.value ?? "10.5");
    const headerTitle = headerInput?.value.trim() || undefined;

    const { pdfBytes, pages } = compileMarkdownToPdf(mdInput.value, {
      format,
      baseFontSizePt,
      headerTitle,
      showPageNumbers: true,
    });
    latestPdfBytes = new Uint8Array(pdfBytes);

    sheetsScroll.innerHTML = "";
    for (const page of pages) {
      sheetsScroll.appendChild(renderPageProofCanvas(page));
    }

    if (telemetry) {
      const kb = (pdfBytes.byteLength / 1024).toFixed(1);
      telemetry.textContent = `${pages.length} ${pages.length === 1 ? "page" : "pages"} · ${kb} KB PDF 1.4`;
    }
  };

  mdInput.addEventListener("input", recompile);
  formatSelect?.addEventListener("change", recompile);
  fontSizeSelect?.addEventListener("change", recompile);
  headerInput?.addEventListener("input", recompile);

  dlBtn?.addEventListener("click", () => {
    recompile();
    const blob = new Blob([latestPdfBytes], { type: "application/pdf" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `document-${Date.now()}.pdf`;
    a.click();
  });

  recompile();
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  bootstrap();
}
