export interface Span {
  line: number;
  start: number;
  end: number;
  color: string;
  bold: boolean;
}

const palette = ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'];

export function parseAnsi(raw: string) {
  const spans: Span[] = [];
  if (!raw.includes('[')) return { text: raw, spans };
  const lines = raw.split('\n');
  for (let line = 0; line < lines.length; line++) {
    const input = lines[line];
    if (!input.includes('[')) continue;
    // Only accept missing ESC prefixes in a run with a closing reset.
    const reset = Math.max(input.lastIndexOf('[0m'), input.lastIndexOf('[m'));
    const sgr = /(\x1b|\\x1[bB]|\\u001[bB])?\[([0-9;]{0,64})m/g;
    let output = '', color = '', bold = false, pos = 0;
    const append = (end: number) => {
      const start = output.length;
      output += input.slice(pos, end);
      if ((color || bold) && output.length > start) {
        spans.push({ line, start, end: output.length, color, bold });
      }
    };
    let match;
    while ((match = sgr.exec(input))) {
      if (!match[1] && (match.index > reset || (match.index === reset && !color && !bold))) continue;
      append(match.index);
      pos = sgr.lastIndex;
      const codes = match[2].split(';').map(Number);
      for (let i = 0; i < codes.length; i++) {
        const code = codes[i];
        if (code === 0) { color = ''; bold = false; }
        else if (code === 1) bold = true;
        else if (code === 22) bold = false;
        else if (code === 39) color = '';
        else if (code >= 30 && code <= 37) color = palette[code - 30];
        else if (code >= 90 && code <= 97) color = 'Bright' + palette[code - 90];
        else if (code === 38 || code === 48) {
          if (code === 38) color = '';
          i += codes[i + 1] === 2 ? 4 : 2;
        }
      }
    }
    if (pos) {
      append(input.length);
      lines[line] = output;
    }
  }
  return { text: lines.join('\n'), spans };
}
