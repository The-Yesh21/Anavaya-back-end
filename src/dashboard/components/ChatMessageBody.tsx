import type { ReactNode } from "react";

interface ChatMessageBodyProps {
  content: string;
}

const PRIORITY_VALUES = new Set(["high", "medium", "low"]);

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${partIdx++}`;
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code key={key} className="anv-chat-inline-code">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else {
      nodes.push(token);
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function renderKvValue(label: string, value: string, keyPrefix: string): ReactNode {
  const trimmed = value.trim().replace(/^["']|["']$/g, "");
  const lower = trimmed.toLowerCase();
  if (/priority/i.test(label) && PRIORITY_VALUES.has(lower)) {
    return (
      <span className="anv-chat-priority-pill" data-priority={lower}>
        {trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase()}
      </span>
    );
  }
  return renderInline(value.trim(), keyPrefix);
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(line.trim());
}

function parseTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function parseHeading(line: string): string | null {
  const trimmed = line.trim();
  const mdMatch = trimmed.match(/^#{1,4}\s+(.+?)\s*$/);
  if (mdMatch?.[1]) return mdMatch[1].replace(/\*\*/g, "").replace(/:$/, "").trim();
  const boldOnly = trimmed.match(/^\*\*([^*]{2,72}?)\*\*:?\s*$/);
  if (boldOnly?.[1]) return boldOnly[1].replace(/:$/, "").trim();
  return null;
}

function parseKvBullet(line: string): { key: string; value: string } | null {
  const trimmed = line.trim();
  const kvMatch = trimmed.match(/^(?:[-*•]|\d+[.)])\s+\*\*([^*]{1,48}?):?\*\*:?\s+(.+)$/);
  if (kvMatch?.[1] && kvMatch[2]) {
    return { key: kvMatch[1].replace(/:$/, "").trim(), value: kvMatch[2].trim() };
  }
  return null;
}

export function ChatMessageBody({ content }: ChatMessageBodyProps) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      i += 1; // consume closing fence
      blocks.push(
        <pre key={`b-${blockKey++}`} className="anv-chat-code">
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // Markdown table
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? "")) {
      const headers = parseTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").trim().includes("|")) {
        rows.push(parseTableCells(lines[i] ?? ""));
        i += 1;
      }
      const key = `b-${blockKey++}`;
      blocks.push(
        <div key={key} className="anv-chat-table-wrap">
          <table className="anv-chat-table">
            <thead>
              <tr>
                {headers.map((cell, ci) => (
                  <th key={`${key}-h-${ci}`}>{renderInline(cell, `${key}-h-${ci}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={`${key}-r-${ri}`}>
                  {headers.map((_, ci) => (
                    <td key={`${key}-r-${ri}-${ci}`}>
                      {renderInline(row[ci] ?? "", `${key}-r-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Section heading (### Title or standalone **Title:**)
    const heading = parseHeading(trimmed);
    if (heading) {
      let nextIdx = i + 1;
      while (nextIdx < lines.length && !(lines[nextIdx] ?? "").trim()) {
        nextIdx += 1;
      }
      const nextIsHeading = nextIdx < lines.length && Boolean(parseHeading(lines[nextIdx] ?? ""));
      if (!nextIsHeading) {
        blocks.push(
          <div key={`b-${blockKey++}`} className="anv-chat-heading">
            {heading}
          </div>
        );
      }
      i += 1;
      continue;
    }

    // Group consecutive structured key-value bullets (- **Field:** Value)
    const firstKv = parseKvBullet(trimmed);
    if (firstKv) {
      const entries: Array<{ key: string; value: string }> = [firstKv];
      i += 1;
      while (i < lines.length) {
        const nextKv = parseKvBullet(lines[i] ?? "");
        if (!nextKv) break;
        entries.push(nextKv);
        i += 1;
      }
      const key = `b-${blockKey++}`;
      blocks.push(
        <dl key={key} className="anv-chat-kv-list">
          {entries.map((entry, ei) => (
            <div key={`${key}-kv-${ei}`} className="anv-chat-kv-row">
              <dt className="anv-chat-kv-key">{entry.key}</dt>
              <dd className="anv-chat-kv-val">
                {renderKvValue(entry.key, entry.value, `${key}-kv-${ei}`)}
              </dd>
            </div>
          ))}
        </dl>
      );
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      const key = `b-${blockKey++}`;
      blocks.push(
        <ul key={key} className="anv-chat-list">
          {items.map((item, li) => (
            <li key={`${key}-li-${li}`}>{renderInline(item, `${key}-li-${li}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+[.)]\s+/, ""));
        i += 1;
      }
      const key = `b-${blockKey++}`;
      blocks.push(
        <ol key={key} className="anv-chat-list anv-chat-olist">
          {items.map((item, li) => (
            <li key={`${key}-ol-${li}`}>{renderInline(item, `${key}-ol-${li}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (join contiguous plain lines)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const next = (lines[i] ?? "").trim();
      if (
        !next ||
        next.startsWith("```") ||
        parseHeading(next) ||
        /^[-*•]\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next) ||
        (next.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    const key = `b-${blockKey++}`;
    blocks.push(
      <p key={key} className="anv-chat-p">
        {renderInline(paraLines.join(" "), key)}
      </p>
    );
  }

  return <div className="anv-chat-rich">{blocks}</div>;
}
