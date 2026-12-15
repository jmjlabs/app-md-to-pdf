import { parseMarkdownToBlocks } from "./markdown-ast";
import type {
  InlineRun,
  InlineStyle,
  PageDimensions,
  PageDrawOp,
  PageFormat,
  PaginatedPage,
  PdfFontKey,
  PdfLayoutOptions,
} from "./types";

export const PAGE_SIZES: Record<PageFormat, PageDimensions> = {
  A4: { widthPt: 595.28, heightPt: 841.89 },
  LETTER: { widthPt: 612.0, heightPt: 792.0 },
};

export function styleToFontKey(style: InlineStyle): PdfFontKey {
  switch (style) {
    case "bold":
      return "F2";
    case "italic":
      return "F3";
    case "code":
      return "F4";
    default:
      return "F1";
  }
}

/**
 * Estimates character advance width in points using Adobe Standard Type-1 AFM
 * proportional character class widths (Courier = fixed 0.60em; Helvetica proportional).
 */
export function measureTextWidthPt(text: string, font: PdfFontKey, sizePt: number): number {
  if (font === "F4") {
    return text.length * sizePt * 0.6;
  }

  const boldFactor = font === "F2" ? 1.05 : 1.0;
  let emSum = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if ("ilI1.,:;|!'` ".includes(ch)) emSum += 0.28;
    else if ("fjrt()[]{}-\"".includes(ch)) emSum += 0.35;
    else if ("mwMW@%".includes(ch)) emSum += 0.82;
    else if (ch >= "A" && ch <= "Z") emSum += 0.67;
    else emSum += 0.53;
  }
  return emSum * sizePt * boldFactor;
}

interface WordSegment {
  text: string;
  font: PdfFontKey;
  widthPt: number;
}

function wrapInlineRuns(
  runs: ReadonlyArray<InlineRun>,
  baseSizePt: number,
  maxWidthPt: number,
  forceBold = false
): WordSegment[][] {
  const words: WordSegment[] = [];

  for (const run of runs) {
    const font = forceBold && run.style === "regular" ? "F2" : styleToFontKey(run.style);
    const parts = run.text.split(/(\s+)/).filter((p) => p.length > 0);
    for (const part of parts) {
      const isSpace = /^\s+$/.test(part);
      const normalized = isSpace ? " " : part;
      words.push({
        text: normalized,
        font,
        widthPt: measureTextWidthPt(normalized, font, baseSizePt),
      });
    }
  }

  const lines: WordSegment[][] = [];
  let currentLine: WordSegment[] = [];
  let currentW = 0;

  for (const seg of words) {
    if (currentLine.length === 0 && seg.text === " ") {
      continue;
    }

    if (currentW + seg.widthPt <= maxWidthPt || currentLine.length === 0) {
      currentLine.push(seg);
      currentW += seg.widthPt;
    } else {
      lines.push(currentLine);
      currentLine = seg.text === " " ? [] : [seg];
      currentW = seg.text === " " ? 0 : seg.widthPt;
    }
  }

  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  return lines.length > 0 ? lines : [[]];
}

/**
 * Transforms Markdown text into multi-page PDF bottom-up coordinate drawing primitives
 * (`PaginatedPage[]`), automatically inserting page breaks when vertical cursor reaches bottom margin.
 */
export function paginateMarkdown(
  markdown: string,
  options: PdfLayoutOptions = {}
): PaginatedPage[] {
  const format = options.format ?? "A4";
  const dims = PAGE_SIZES[format];
  const margin = options.marginPt ?? 54; // 0.75 inch
  const baseSize = options.baseFontSizePt ?? 10.5;
  const contentWidth = dims.widthPt - margin * 2;
  const topY = dims.heightPt - margin;
  const bottomLimitY = margin + 26;

  const blocks = parseMarkdownToBlocks(markdown);
  const pages: PaginatedPage[] = [];

  let currentOps: PageDrawOp[] = [];
  let cursorY = topY;

  const startNewPage = (): void => {
    if (currentOps.length > 0 || pages.length === 0) {
      if (pages.length > 0 || currentOps.length > 0) {
        pages.push({
          pageNumber: pages.length + 1,
          widthPt: dims.widthPt,
          heightPt: dims.heightPt,
          ops: currentOps,
        });
      }
      currentOps = [];
      cursorY = topY;
    }
  };

  // Initialize Page 1
  pages.push({
    pageNumber: 1,
    widthPt: dims.widthPt,
    heightPt: dims.heightPt,
    ops: currentOps,
  });

  const ensureVerticalSpace = (neededPt: number): void => {
    if (cursorY - neededPt < bottomLimitY) {
      currentOps = [];
      pages.push({
        pageNumber: pages.length + 1,
        widthPt: dims.widthPt,
        heightPt: dims.heightPt,
        ops: currentOps,
      });
      cursorY = topY;
    }
  };

  const emitWrappedLines = (
    wrapped: WordSegment[][],
    xStart: number,
    sizePt: number,
    lineHeightPt: number,
    color: [number, number, number]
  ): void => {
    for (const lineSegs of wrapped) {
      ensureVerticalSpace(lineHeightPt);
      cursorY -= sizePt;
      let x = xStart;
      for (const seg of lineSegs) {
        if (seg.text !== " ") {
          currentOps.push({
            kind: "text",
            x: Number(x.toFixed(2)),
            y: Number(cursorY.toFixed(2)),
            font: seg.font,
            sizePt,
            colorRgb: color,
            text: seg.text,
          });
        }
        x += seg.widthPt;
      }
      cursorY -= lineHeightPt - sizePt;
    }
  };

  for (const blk of blocks) {
    switch (blk.type) {
      case "heading": {
        const size = blk.level === 1 ? baseSize * 1.85 : blk.level === 2 ? baseSize * 1.4 : baseSize * 1.16;
        const lh = size * 1.38;
        cursorY -= blk.level === 1 ? 10 : 8;
        ensureVerticalSpace(lh + 10);
        const lines = wrapInlineRuns(blk.runs, size, contentWidth, true);
        emitWrappedLines(lines, margin, size, lh, [0.067, 0.075, 0.071]);

        if (blk.level === 1) {
          currentOps.push({
            kind: "line",
            x1: margin,
            y1: cursorY + 2,
            x2: dims.widthPt - margin,
            y2: cursorY + 2,
            strokeRgb: [0.106, 0.388, 0.294], // #1B634B emerald rule
            lineWidth: 1.2,
          });
          cursorY -= 8;
        } else {
          cursorY -= 4;
        }
        break;
      }

      case "paragraph": {
        const lh = baseSize * 1.48;
        const lines = wrapInlineRuns(blk.runs, baseSize, contentWidth);
        emitWrappedLines(lines, margin, baseSize, lh, [0.09, 0.1, 0.095]);
        cursorY -= baseSize * 0.65;
        break;
      }

      case "blockquote": {
        const indent = 14;
        const lh = baseSize * 1.45;
        const lines = wrapInlineRuns(blk.runs, baseSize, contentWidth - indent - 6);
        const totalH = lines.length * lh;
        ensureVerticalSpace(Math.min(totalH + 8, lh * 2));
        const barTop = cursorY;
        emitWrappedLines(lines, margin + indent, baseSize, lh, [0.29, 0.31, 0.3]);
        currentOps.push({
          kind: "line",
          x1: margin + 4,
          y1: barTop,
          x2: margin + 4,
          y2: cursorY + 4,
          strokeRgb: [0.106, 0.388, 0.294],
          lineWidth: 2.2,
        });
        cursorY -= baseSize * 0.6;
        break;
      }

      case "bullet_list":
      case "ordered_list": {
        const indent = 18;
        const lh = baseSize * 1.42;
        blk.items.forEach((itemRuns, idx) => {
          ensureVerticalSpace(lh);
          const marker = blk.type === "bullet_list" ? "-" : `${idx + 1}.`;
          currentOps.push({
            kind: "text",
            x: margin + 2,
            y: Number((cursorY - baseSize).toFixed(2)),
            font: "F2",
            sizePt: baseSize,
            colorRgb: [0.106, 0.388, 0.294],
            text: marker,
          });
          const lines = wrapInlineRuns(itemRuns, baseSize, contentWidth - indent);
          emitWrappedLines(lines, margin + indent, baseSize, lh, [0.09, 0.1, 0.095]);
          cursorY -= 2;
        });
        cursorY -= baseSize * 0.5;
        break;
      }

      case "code_block": {
        const codeSize = baseSize * 0.88;
        const lh = codeSize * 1.42;
        const maxChars = Math.max(20, Math.floor((contentWidth - 16) / (codeSize * 0.6)));

        const wrappedCodeLines: string[] = [];
        for (const rawLine of blk.lines) {
          if (rawLine.length === 0) {
            wrappedCodeLines.push("");
          } else {
            for (let off = 0; off < rawLine.length; off += maxChars) {
              wrappedCodeLines.push(rawLine.slice(off, off + maxChars));
            }
          }
        }

        for (const cLine of wrappedCodeLines) {
          ensureVerticalSpace(lh + 4);
          currentOps.push({
            kind: "rect",
            x: margin,
            y: Number((cursorY - lh).toFixed(2)),
            width: contentWidth,
            height: lh,
            fillRgb: [0.95, 0.945, 0.92],
          });
          if (cLine.length > 0) {
            currentOps.push({
              kind: "text",
              x: margin + 8,
              y: Number((cursorY - codeSize - 1.5).toFixed(2)),
              font: "F4",
              sizePt: codeSize,
              colorRgb: [0.07, 0.08, 0.075],
              text: cLine,
            });
          }
          cursorY -= lh;
        }
        cursorY -= baseSize * 0.7;
        break;
      }

      case "table": {
        const colCount = Math.max(1, blk.headers.length);
        const colW = contentWidth / colCount;
        const rowH = baseSize * 1.85;
        const allRows = [blk.headers, ...blk.rows];

        allRows.forEach((cells, rIdx) => {
          ensureVerticalSpace(rowH);
          const rowBottomY = cursorY - rowH;
          if (rIdx === 0) {
            currentOps.push({
              kind: "rect",
              x: margin,
              y: rowBottomY,
              width: contentWidth,
              height: rowH,
              fillRgb: [0.94, 0.935, 0.91],
              strokeRgb: [0.75, 0.74, 0.71],
              lineWidth: 0.6,
            });
          } else {
            currentOps.push({
              kind: "rect",
              x: margin,
              y: rowBottomY,
              width: contentWidth,
              height: rowH,
              strokeRgb: [0.82, 0.81, 0.78],
              lineWidth: 0.5,
            });
          }

          for (let c = 0; c < colCount; c++) {
            const rawCell = cells[c] ?? "";
            const maxCellChars = Math.max(4, Math.floor((colW - 10) / (baseSize * 0.52)));
            const clipped =
              rawCell.length > maxCellChars
                ? `${rawCell.slice(0, maxCellChars - 1)}...`
                : rawCell;
            currentOps.push({
              kind: "text",
              x: Number((margin + c * colW + 5).toFixed(2)),
              y: Number((rowBottomY + baseSize * 0.5).toFixed(2)),
              font: rIdx === 0 ? "F2" : "F1",
              sizePt: baseSize * 0.92,
              colorRgb: [0.07, 0.08, 0.075],
              text: clipped,
            });
          }
          cursorY -= rowH;
        });
        cursorY -= baseSize * 0.75;
        break;
      }

      case "hr": {
        ensureVerticalSpace(14);
        cursorY -= 6;
        currentOps.push({
          kind: "line",
          x1: margin,
          y1: cursorY,
          x2: dims.widthPt - margin,
          y2: cursorY,
          strokeRgb: [0.75, 0.74, 0.71],
          lineWidth: 0.8,
        });
        cursorY -= 10;
        break;
      }
    }
  }

  // Stamp running header & `Page X of Y` footer across all paginated sheets
  const totalPages = pages.length;
  const showNums = options.showPageNumbers ?? true;
  for (const p of pages) {
    if (options.headerTitle) {
      p.ops.push({
        kind: "text",
        x: margin,
        y: Number((dims.heightPt - margin * 0.58).toFixed(2)),
        font: "F1",
        sizePt: 8.5,
        colorRgb: [0.38, 0.4, 0.39],
        text: options.headerTitle,
      });
    }
    if (showNums) {
      const label = `Page ${p.pageNumber} of ${totalPages}`;
      const lw = measureTextWidthPt(label, "F1", 8.5);
      p.ops.push({
        kind: "text",
        x: Number((dims.widthPt - margin - lw).toFixed(2)),
        y: Number((margin * 0.52).toFixed(2)),
        font: "F1",
        sizePt: 8.5,
        colorRgb: [0.38, 0.4, 0.39],
        text: label,
      });
    }
  }

  void startNewPage;
  return pages;
}
