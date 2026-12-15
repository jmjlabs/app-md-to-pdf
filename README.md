# app-md-to-pdf

Zero-dependency Markdown-to-PDF 1.4 binary typesetting compiler and live multi-page proof studio built in strict TypeScript and Bun, featuring Adobe Type-1 AFM proportional width measurement, automatic A4 & US Letter pagination, and native ISO 32000-1 PDF byte-stream serialization (`%PDF-1.4`, content streams, and exact byte-offset `xref` tables).

Live Demo: `https://jmjlabs.github.io/app-md-to-pdf/`

---

## System Intention & Functional Specification

The engineering goal of `app-md-to-pdf` is to compile structured Markdown directly into specification-valid binary `.pdf` files in pure TypeScript—without relying on browser `window.print()` dialogs, headless Chromium processes, or external PDF libraries (`jsPDF`, `pdfkit`):

1. **CommonMark & GFM Block/Inline AST Extraction:** Parses ATX headings (`h1..h3`), styled inline runs (`**bold**`, `*italic*`, `` `code` ``, `[text](url)`), bullet & numbered lists, blockquotes, fenced code blocks, horizontal rules, and GFM pipe tables.
2. **Proportional AFM Width Measurement & Greedy Line Wrapping:** Computes point-accurate (`1 pt = 1/72 in`) string advance widths across Standard 14 Type-1 fonts (`Helvetica`, `Helvetica-Bold`, `Helvetica-Oblique`, and fixed-pitch `Courier`) to wrap mixed-style inline runs within configurable page margins.
3. **Bottom-Up Cartesian Multi-Page Pagination (`A4` & `LETTER`):** Tracks vertical page space in PDF user-space coordinates (`(0, 0)` at bottom-left), automatically overflowing blocks across page breaks and stamping running headers plus right-aligned `Page X of Y` footers.
4. **Native ISO 32000-1 (PDF 1.4) Binary Serializer:** Constructs the complete PDF object graph (`/Catalog`, `/Pages`, 4 `/Type1` `/WinAnsiEncoding` Font dictionaries, `/Page` media boxes, and `/Contents` drawing streams `BT..ET`, `Tf`, `Tm`, `Tj`, `re`, `rg`, `RG`) along with an exact 10-digit byte-offset `xref` table and `startxref` trailer.
5. **1:1 Canvas 2D Vector Page Proof Studio:** Projects the exact `PaginatedPage[]` PDF drawing primitives onto scaled HTML5 Canvas sheets in real time so every line break and page boundary on screen matches the downloaded `.pdf` byte-for-byte.

---

## Architecture & Data Flow

```text
+-------------------------------------------------------------------------+
|        Markdown Source + Layout Options (A4 / Letter, Margin, Pt)       |
+------------------------------------+------------------------------------+
                                     |
                                     v
+-------------------------------------------------------------------------+
|               1. Markdown AST Parser (src/markdown-ast.ts)              |
|  - Block nodes: Heading, Paragraph, List, Code, Blockquote, Table, HR   |
|  - Inline runs: Regular (/F1), Bold (/F2), Italic (/F3), Code (/F4)     |
+------------------------------------+------------------------------------+
                                     |
                                     v
+-------------------------------------------------------------------------+
|            2. AFM Typesetter & Paginator (src/layout.ts)                |
|  - Proportional Type-1 width measurement & mixed-run word wrapping      |
|  - Bottom-up PDF coordinate layout + automatic page-break overflow      |
|  - Running header & "Page X of Y" footer stamping                       |
+-------------------+---------------------------------+-------------------+
                    |                                 |
                    v                                 v
     +------------------------------+   +------------------------------+
     | 3a. PDF 1.4 Binary Writer    |   | 3b. Canvas 2D Proof Renderer |
     | - BT/ET/Tm/Tj/re/m/l streams |   | - Flips y -> heightPt - pdfY |
     | - Exact byte-offset xref     |   | - Live multi-sheet preview   |
     +------------------------------+   +------------------------------+
```

---

## Module Responsibilities

| Module | Path | Responsibility |
| :--- | :--- | :--- |
| **Types & Primitives** | `src/types.ts` | `PageFormat` (`A4`, `LETTER`), `MdBlock` AST, `PageDrawOp` vector/text primitives, and `PaginatedPage`. |
| **Markdown AST Parser** | `src/markdown-ast.ts` | Block-level GFM parser and inline typography run tokenizer. |
| **AFM Paginator** | `src/layout.ts` | Standard Type-1 character width estimator, multi-style line wrapper, page-break allocator, and table/code box layout. |
| **PDF 1.4 Serializer** | `src/pdf-writer.ts` | PDF string delimiter/WinAnsi encoder, PostScript-like content stream compiler, byte-offset `xref` builder, and `Uint8Array` assembler. |
| **Proofing Studio UI** | `src/main.ts`, `public/*` | Split-pane Markdown editor, real-time Canvas 2D vector sheet renderer, paper/font controls, and `.pdf` binary exporter. |

---

## Design Decisions & Trade-offs

1. **Standard 14 Type-1 Fonts (`/Helvetica`, `/Courier`) vs. Embedded TTF Subsetting**
   - *Decision:* Reference PDF's universally mandated Standard 14 Type-1 BaseFonts with `/WinAnsiEncoding`.
   - *Trade-off:* Keeps compiled multi-page PDF documents extraordinarily compact (`3–12 KB` total file size!) with zero font-file network downloads, while smart-punctuation transliteration (`—` $	o$ `--`, `“` $	o$ `"`) prevents glyph corruption on non-ASCII punctuation.
2. **Shared `PaginatedPage[]` Intermediate Representation for Both PDF Bytes and Canvas Preview**
   - *Decision:* Lower Markdown AST blocks into an intermediate list of positioned `PageDrawOp` instructions (`text`, `rect`, `line`) consumed by *both* `serializePagesToPdfBytes` and the HTML5 Canvas previewer.
   - *Trade-off:* Eliminates WYSIWYG drift—unlike HTML previews that delegate wrapping to browser CSS engines, the preview canvas renders the exact `(x, y)` point coordinates written into the PDF content stream.
3. **Byte-Accurate `TextEncoder` Offset Tracking for `xref`**
   - *Decision:* Accumulate exact `Uint8Array` chunk byte lengths (`byteOffset`) rather than JavaScript UTF-16 string lengths when recording `offsets[objId]` and `/Length`.
   - *Trade-off:* Strict PDF readers (Adobe Acrobat, macOS Preview) validate `startxref` and `xref` 20-byte fixed entries to the exact byte; tracking encoded UTF-8/Latin-1 byte offsets prevents "corrupted PDF / rebuilt xref" warnings.

---

## Time & Space Complexity

| Operation | Time Complexity | Space Complexity | Notes |
| :--- | :---: | :---: | :--- |
| Markdown AST Parse | $O(N)$ | $O(N)$ | Linear scan over $N$ Markdown characters. |
| AFM Wrapping & Pagination | $O(W)$ | $O(P + W)$ | $W =$ total words/tokens laid out across $P$ pages. |
| PDF 1.4 Binary Serialization | $O(P + W)$ | $O(B_{	ext{pdf}})$ | Single pass emitting objects + $O(P)$ `xref` table. |

---

## Edge Cases Handled

- **Unescaped Parentheses & Backslashes in Code Blocks:** PDF literal strings `( ... )` crash PDF parsers if unbalanced parentheses or raw `\` appear inside code snippets (e.g., `fn("a")`); `encodePdfLiteralString` escapes `\`, `(`, and `)` before emitting `Tj` operators.
- **Overlong Unbroken Code Lines:** Fenced code lines exceeding the printable column width are wrapped deterministically at `maxChars` column boundaries rather than clipping off the right edge of the paper.
- **20-Byte Fixed-Width `xref` Row Invariant:** Every entry in the cross-reference table is formatted to exact 20-byte PDF 1.4 records (`0000000015 00000 n 
`, trailing space before `
`), complying strictly with ISO 32000-1 Section 7.5.4.

---

## Usage & Verification Commands

```bash
# Install dependencies
bun install

# Typecheck & lint strict TypeScript
make lint

# Run PDF 1.4 xref byte-offset, string escaping, and pagination tests
make test

# Build production static bundle into ./dist
make build

# Preview PDF studio locally
make serve
```

---

## Key Engineering Learnings

- **PDF User-Space Coordinates Run Bottom-Up:** PDF's Cartesian origin `(0, 0)` sits at the *bottom-left* corner of each sheet (`y` increases upward), whereas HTML5 Canvas places `(0, 0)` at the *top-left*; isolating `canvasY = page.heightPt - pdfY` inside the preview blitter keeps all typesetting math cleanly in native PDF points.
- **Exact 20-Byte `xref` Lines Are Non-Negotiable:** A missing trailing space before `
` on a 19-byte `xref` row shifts every subsequent object lookup in random-access PDF parsers; asserting exact byte slices (`sliceAtXref === "xref
"` and `sliceAtObj1 === "1 0 obj"`) in unit tests locks down binary compliance permanently.

---

## License

MIT License © 2026 Jinto Josan / jmjlabs
