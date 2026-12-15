import { describe, expect, test } from "bun:test";
import { PAGE_SIZES, paginateMarkdown } from "../src/layout";
import { compileMarkdownToPdf, encodePdfLiteralString } from "../src/pdf-writer";

describe("Native PDF 1.4 Binary Compiler & Multi-Page Paginator Suite", () => {
  test("escapes PDF literal strings and transliterates smart punctuation safely", () => {
    const encoded = encodePdfLiteralString('Call fn("a") \\ (test) \u2014 \u201Cquote\u201D');
    expect(encoded).toBe('(Call fn\\("a"\\) \\\\ \\(test\\) -- "quote")');
  });

  test("emits valid ISO 32000 PDF 1.4 binary structure with exact xref byte offsets", () => {
    const md = `# Architecture Report

Paragraph with **bold**, *italic*, and \`inline_code()\`.

| Layer | Cost |
| --- | --- |
| Core | O(1) |
`;
    const { pdfBytes, pages } = compileMarkdownToPdf(md, {
      format: "A4",
      headerTitle: "jmjlabs Spec",
    });

    expect(pages).toHaveLength(1);
    expect(pages[0]?.widthPt).toBeCloseTo(PAGE_SIZES.A4.widthPt, 2);

    const ascii = new TextDecoder("latin1").decode(pdfBytes);
    expect(ascii.startsWith("%PDF-1.4\n")).toBe(true);
    expect(ascii.endsWith("%%EOF\n")).toBe(true);
    expect(ascii).toContain("/Type /Catalog /Pages 2 0 R");
    expect(ascii).toContain("/BaseFont /Helvetica-Bold");
    expect(ascii).toContain("/BaseFont /Courier");

    // Verify startxref points to the exact byte offset of "xref\n"!
    const startXrefMatch = /startxref\n(\d+)\n%%EOF/.exec(ascii);
    expect(startXrefMatch).not.toBeNull();
    const xrefBytePos = Number(startXrefMatch![1]);
    const sliceAtXref = new TextDecoder("latin1").decode(
      pdfBytes.subarray(xrefBytePos, xrefBytePos + 5)
    );
    expect(sliceAtXref).toBe("xref\n");

    // Verify object 1 offset recorded in xref table points directly to "1 0 obj"
    const obj1Entry = /0000000000 65535 f \n(\d{10}) 00000 n /.exec(ascii);
    expect(obj1Entry).not.toBeNull();
    const obj1Pos = Number(obj1Entry![1]);
    const sliceAtObj1 = new TextDecoder("latin1").decode(
      pdfBytes.subarray(obj1Pos, obj1Pos + 7)
    );
    expect(sliceAtObj1).toBe("1 0 obj");
  });

  test("automatically overflows long multi-section documents across multiple numbered pages", () => {
    const paragraphs = Array.from(
      { length: 45 },
      (_, i) =>
        `## Section ${i + 1}

Deterministic pagination ensures that wrapped lines never overflow below the bottom margin plane on either A4 or US Letter sheets.`
    ).join("\n\n");

    const pagesLetter = paginateMarkdown(paragraphs, {
      format: "LETTER",
      showPageNumbers: true,
    });

    expect(pagesLetter.length).toBeGreaterThanOrEqual(3);
    expect(pagesLetter[0]?.widthPt).toBe(612);
    expect(pagesLetter[0]?.heightPt).toBe(792);

    // Every page must carry its stamped `Page X of N` footer text operation
    pagesLetter.forEach((p, idx) => {
      const expectedFooter = `Page ${idx + 1} of ${pagesLetter.length}`;
      expect(
        p.ops.some((op) => op.kind === "text" && op.text === expectedFooter)
      ).toBe(true);
    });
  });
});
