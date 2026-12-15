export type PageFormat = "A4" | "LETTER";
export type PdfFontKey = "F1" | "F2" | "F3" | "F4";
// F1 = Helvetica, F2 = Helvetica-Bold, F3 = Helvetica-Oblique, F4 = Courier

export interface PageDimensions {
  widthPt: number;
  heightPt: number;
}

export interface PdfLayoutOptions {
  format?: PageFormat;
  marginPt?: number;
  baseFontSizePt?: number;
  headerTitle?: string;
  showPageNumbers?: boolean;
}

export type InlineStyle = "regular" | "bold" | "italic" | "code";

export interface InlineRun {
  text: string;
  style: InlineStyle;
}

export type MdBlock =
  | { type: "heading"; level: 1 | 2 | 3; runs: InlineRun[] }
  | { type: "paragraph"; runs: InlineRun[] }
  | { type: "bullet_list"; items: InlineRun[][] }
  | { type: "ordered_list"; items: InlineRun[][] }
  | { type: "code_block"; language: string; lines: string[] }
  | { type: "blockquote"; runs: InlineRun[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "hr" };

export interface PositionedTextOp {
  kind: "text";
  x: number;
  y: number; // PDF bottom-up Y coordinate in points
  font: PdfFontKey;
  sizePt: number;
  colorRgb: [number, number, number]; // 0..1
  text: string;
}

export interface PositionedRectOp {
  kind: "rect";
  x: number;
  y: number;
  width: number;
  height: number;
  fillRgb?: [number, number, number];
  strokeRgb?: [number, number, number];
  lineWidth?: number;
}

export interface PositionedLineOp {
  kind: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strokeRgb: [number, number, number];
  lineWidth: number;
}

export type PageDrawOp = PositionedTextOp | PositionedRectOp | PositionedLineOp;

export interface PaginatedPage {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  ops: PageDrawOp[];
}
