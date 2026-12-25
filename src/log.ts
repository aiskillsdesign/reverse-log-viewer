import { open } from 'node:fs/promises';

export const byteLimit = 8 * 1024 * 1024;

export function reverseLines(text: string, limit: number): string {
  const lines: string[] = [];
  let end = text.length;
  // A final delimiter terminates the last record. Interior blank records count.
  if (text.endsWith('\n')) end--;
  while (end >= 0 && lines.length < limit) {
    const start = end ? text.lastIndexOf('\n', end - 1) + 1 : 0;
    lines.push(text.slice(start, end).replace(/\r$/, ''));
    end = start - 1;
  }
  return lines.join('\n');
}

export async function readLog(path: string, limit: number, cap = byteLimit, prettyJson = true) {
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw Error('Select a regular file.');
    const offset = Math.max(0, stat.size - cap);
    // Include a lookbehind byte so a line starting exactly at the cap survives.
    const start = Math.max(0, offset - 1);
    const data = Buffer.alloc(stat.size - start);
    let used = 0;
    while (used < data.length) {
      const { bytesRead } = await file.read(data, used, data.length - used, start + used);
      if (!bytesRead) break;
      used += bytesRead;
    }
    const bytes = data.subarray(0, used);
    const first = offset ? bytes.indexOf(10) + 1 : 0;
    if (offset && (!first || first >= used)) throw Error('No complete record fits in the last 8 MiB.');
    const text = bytes.toString('utf8', first);
    const mode = !prettyJson ? 'raw' : !offset && /\.json$/i.test(path) ? 'json' : 'lines';
    return formatView(offset ? text : text.replace(/^\uFEFF/, ''), limit, mode);
  } finally {
    await file.close();
  }
}

// Reflow whitespace only. Re-serializing would round large IDs and drop duplicate keys.
export function pretty(value: string): string | undefined {
  try { JSON.parse(value); } catch { return undefined; }
  let output = '', depth = 0, previous = '';
  const newline = () => '\n' + '  '.repeat(depth);
  const tokens = /"(?:[^"\\]|\\.)*"|[{}\[\],:]|[^\s"{}\[\],:]+/g;
  for (const [token] of value.matchAll(tokens)) {
    const closing = token === '}' || token === ']';
    const afterOpen = previous === '{' || previous === '[';
    if (closing) depth--;
    if ((closing && !afterOpen) || (afterOpen && !closing) || previous === ',') output += newline();
    output += token === ':' ? ': ' : token;
    if (token === '{' || token === '[') depth++;
    if (depth > 128 || output.length > 2 * byteLimit) return undefined;
    previous = token;
  }
  return output;
}

export function formatView(text: string, limit: number, mode: 'json' | 'lines' | 'raw') {
  if (mode === 'json') {
    const document = pretty(text);
    if (document !== undefined) return document;
  }
  const reversed = reverseLines(text, limit);
  if (mode === 'raw') return reversed;
  const rows = reversed.split('\n');
  let length = 0;
  for (let i = 0; i < rows.length; i++) {
    if (/^\s*[{\[]/.test(rows[i])) rows[i] = pretty(rows[i]) ?? rows[i];
    length += rows[i].length;
    if (length > 2 * byteLimit) return reversed;
  }
  return rows.join('\n');
}
