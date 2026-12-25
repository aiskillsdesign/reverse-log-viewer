import { parseAnsi } from './ansi';

export function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderLog(raw: string, colors: boolean, json = false) {
  const { text, spans } = colors ? parseAnsi(raw) : { text: raw, spans: [] };
  if (!spans.length && !json) return escapeHtml(text);
  let index = 0;
  return text.split('\n').map((line, row) => {
    let html = '', pos = 0;
    // ANSI ranges use source offsets, so apply them before HTML escaping.
    const emit = (until: number) => {
      while (pos < until) {
        const span = spans[index];
        if (!span || span.line !== row || span.start >= until) {
          html += escapeHtml(line.slice(pos, until));
          pos = until;
          break;
        }
        if (span.start > pos) {
          html += escapeHtml(line.slice(pos, span.start));
          pos = span.start;
        }
        const end = Math.min(until, span.end);
        const style = (span.color ? 'color:var(--vscode-terminal-ansi' + span.color + ');' : '') +
          (span.bold ? 'font-weight:bold' : '');
        html += '<span style="' + style + '">' + escapeHtml(line.slice(pos, end)) + '</span>';
        pos = end;
        if (pos === span.end) index++;
      }
    };
    if (json) {
      const tokens = /"(?:[^"\\]|\\.)*"(\s*:)?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b/g;
      let token;
      while ((token = tokens.exec(line))) {
        emit(token.index);
        const kind = token[1] ? 'key' : token[0][0] === '"' ? 'string' :
          /[-0-9]/.test(token[0][0]) ? 'number' : 'literal';
        html += '<span class="' + kind + '">';
        emit(tokens.lastIndex - (token[1]?.length ?? 0));
        html += '</span>';
      }
    }
    emit(line.length);
    return html;
  }).join('\n');
}
