import type { InlineRun, MdBlock } from "./types";

/**
 * Tokenizes inline Markdown (`**bold**`, `*italic*`, `` `code` ``, `[label](url)`)
 * into styled typography runs ready for AFM width measurement.
 */
export function parseInlineRuns(raw: string): InlineRun[] {
  const normalized = raw.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
  const runs: InlineRun[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;

  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(normalized)) !== null) {
    if (match.index > lastIdx) {
      runs.push({ text: normalized.slice(lastIdx, match.index), style: "regular" });
    }
    const tok = match[0];
    if (tok.startsWith("`")) {
      runs.push({ text: tok.slice(1, -1), style: "code" });
    } else if (tok.startsWith("**")) {
      runs.push({ text: tok.slice(2, -2), style: "bold" });
    } else {
      runs.push({ text: tok.slice(1, -1), style: "italic" });
    }
    lastIdx = match.index + tok.length;
  }

  if (lastIdx < normalized.length) {
    runs.push({ text: normalized.slice(lastIdx), style: "regular" });
  }

  return runs.length > 0 ? runs : [{ text: "", style: "regular" }];
}

export function parseMarkdownToBlocks(markdown: string): MdBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === "") {
      i += 1;
      continue;
    }

    if (line.startsWith("```")) {
      const language = line.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.startsWith("```")) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "code_block", language, lines: codeLines });
      continue;
    }

    if (/^(---+|\*\*\*+)$/.test(line.trim())) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    const hMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (hMatch) {
      const level = hMatch[1]!.length as 1 | 2 | 3;
      blocks.push({
        type: "heading",
        level,
        runs: parseInlineRuns(hMatch[2]!.trim()),
      });
      i += 1;
      continue;
    }

    // GFM Pipe Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(lines[i + 1]!)
    ) {
      const splitCells = (r: string): string[] =>
        r
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((c) => c.trim());
      const headers = splitCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.includes("|") && lines[i]!.trim() !== "") {
        rows.push(splitCells(lines[i]!));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    if (line.startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i]!.startsWith(">")) {
        qLines.push(lines[i]!.replace(/^>\s?/, "").trim());
        i += 1;
      }
      blocks.push({ type: "blockquote", runs: parseInlineRuns(qLines.join(" ")) });
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: InlineRun[][] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i]!)) {
        items.push(parseInlineRuns(lines[i]!.replace(/^\s*[-*]\s+/, "").trim()));
        i += 1;
      }
      blocks.push({ type: "bullet_list", items });
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: InlineRun[][] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) {
        items.push(parseInlineRuns(lines[i]!.replace(/^\s*\d+\.\s+/, "").trim()));
        i += 1;
      }
      blocks.push({ type: "ordered_list", items });
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== "" &&
      !lines[i]!.startsWith("```") &&
      !lines[i]!.startsWith("#") &&
      !lines[i]!.startsWith(">") &&
      !/^\s*[-*]\s+/.test(lines[i]!) &&
      !/^\s*\d+\.\s+/.test(lines[i]!)
    ) {
      para.push(lines[i]!.trim());
      i += 1;
    }
    blocks.push({ type: "paragraph", runs: parseInlineRuns(para.join(" ")) });
  }

  return blocks;
}
