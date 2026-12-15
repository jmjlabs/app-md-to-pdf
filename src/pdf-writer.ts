import { paginateMarkdown } from "./layout";
import type { PageDrawOp, PaginatedPage, PdfLayoutOptions } from "./types";

/**
 * Transliterates common Unicode typography outside WinAnsi/Latin-1 into clean ASCII/WinAnsi
 * equivalents and escapes PDF literal string delimiters `(`, `)`, and `\`.
 */
export function encodePdfLiteralString(input: string): string {
  const normalized = input
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/—/g, "--")
    .replace(/–/g, "-")
    .replace(/…/g, "...")
    .replace(/•/g, "*")
    .replace(/[^ -~ -ÿ]/g, "?");

  let out = "";
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    if (ch === "\\" || ch === "(" || ch === ")") {
      out += "\\" + ch;
    } else {
      out += ch;
    }
  }
  return `(${out})`;
}

function compilePageContentStream(ops: ReadonlyArray<PageDrawOp>): string {
  const cmds: string[] = [];

  for (const op of ops) {
    if (op.kind === "text") {
      const [r, g, b] = op.colorRgb;
      cmds.push(
        "BT",
        `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`,
        `/${op.font} ${op.sizePt.toFixed(2)} Tf`,
        `1 0 0 1 ${op.x.toFixed(2)} ${op.y.toFixed(2)} Tm`,
        `${encodePdfLiteralString(op.text)} Tj`,
        "ET"
      );
    } else if (op.kind === "rect") {
      cmds.push("q");
      if (op.lineWidth !== undefined) cmds.push(`${op.lineWidth.toFixed(2)} w`);
      if (op.fillRgb) {
        cmds.push(
          `${op.fillRgb[0].toFixed(3)} ${op.fillRgb[1].toFixed(3)} ${op.fillRgb[2].toFixed(3)} rg`
        );
      }
      if (op.strokeRgb) {
        cmds.push(
          `${op.strokeRgb[0].toFixed(3)} ${op.strokeRgb[1].toFixed(3)} ${op.strokeRgb[2].toFixed(3)} RG`
        );
      }
      const paintOp = op.fillRgb && op.strokeRgb ? "B" : op.fillRgb ? "f" : "S";
      cmds.push(
        `${op.x.toFixed(2)} ${op.y.toFixed(2)} ${op.width.toFixed(2)} ${op.height.toFixed(2)} re ${paintOp}`,
        "Q"
      );
    } else if (op.kind === "line") {
      const [r, g, b] = op.strokeRgb;
      cmds.push(
        "q",
        `${op.lineWidth.toFixed(2)} w`,
        `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`,
        `${op.x1.toFixed(2)} ${op.y1.toFixed(2)} m ${op.x2.toFixed(2)} ${op.y2.toFixed(2)} l S`,
        "Q"
      );
    }
  }

  return cmds.join("\n");
}

/**
 * Serializes `PaginatedPage[]` into a specification-valid ISO 32000-1 / PDF 1.4 binary document
 * with exact byte-offset cross-reference (`xref`) entries and Standard 14 Type-1 Font dictionaries.
 */
export function serializePagesToPdfBytes(pages: ReadonlyArray<PaginatedPage>): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;

  const writeRaw = (str: string): void => {
    const bytes = encoder.encode(str);
    chunks.push(bytes);
    byteOffset += bytes.byteLength;
  };

  // Object allocation layout:
  // 1: Catalog
  // 2: Pages Tree Root
  // 3: Font F1 (Helvetica)
  // 4: Font F2 (Helvetica-Bold)
  // 5: Font F3 (Helvetica-Oblique)
  // 6: Font F4 (Courier)
  // For each page i (0..N-1):
  //   7 + i*2     : Page dictionary
  //   7 + i*2 + 1 : Content stream
  const totalObjects = 6 + pages.length * 2;
  const offsets = new Array<number>(totalObjects + 1).fill(0);

  const beginObj = (id: number, body: string): void => {
    offsets[id] = byteOffset;
    writeRaw(`${id} 0 obj\n${body}\nendobj\n`);
  };

  writeRaw("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

  beginObj(1, "<< /Type /Catalog /Pages 2 0 R >>");

  const kidsRefs = pages.map((_, idx) => `${7 + idx * 2} 0 R`).join(" ");
  beginObj(2, `<< /Type /Pages /Kids [ ${kidsRefs} ] /Count ${pages.length} >>`);

  beginObj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  beginObj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  beginObj(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>");
  beginObj(6, "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>");

  const fontResDict = "<< /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>";

  pages.forEach((page, idx) => {
    const pageObjId = 7 + idx * 2;
    const streamObjId = pageObjId + 1;

    beginObj(
      pageObjId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 ${page.widthPt.toFixed(2)} ${page.heightPt.toFixed(2)} ] /Resources << /Font ${fontResDict} >> /Contents ${streamObjId} 0 R >>`
    );

    const streamContent = compilePageContentStream(page.ops);
    const streamByteLen = encoder.encode(streamContent).byteLength;

    offsets[streamObjId] = byteOffset;
    writeRaw(
      `${streamObjId} 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamContent}\nendstream\nendobj\n`
    );
  });

  const xrefStart = byteOffset;
  writeRaw(`xref\n0 ${totalObjects + 1}\n`);
  writeRaw("0000000000 65535 f \n");
  for (let id = 1; id <= totalObjects; id++) {
    const offStr = String(offsets[id]!).padStart(10, "0");
    writeRaw(`${offStr} 00000 n \n`);
  }

  writeRaw(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  );

  const output = new Uint8Array(byteOffset);
  let cursor = 0;
  for (const c of chunks) {
    output.set(c, cursor);
    cursor += c.byteLength;
  }
  return output;
}

export function compileMarkdownToPdf(
  markdown: string,
  options: PdfLayoutOptions = {}
): { pdfBytes: Uint8Array; pages: PaginatedPage[] } {
  const pages = paginateMarkdown(markdown, options);
  const pdfBytes = serializePagesToPdfBytes(pages);
  return { pdfBytes, pages };
}
