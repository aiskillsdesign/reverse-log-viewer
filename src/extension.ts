import { LogEditor } from './custom';
import * as vscode from 'vscode';
import { watchFile, unwatchFile } from 'node:fs';
import { extname } from 'node:path';
import { parseAnsi, Span } from './ansi';
import { Tail } from './tail';

const scheme = 'reverse-log';
const sourceOf = (uri: vscode.Uri) => uri.with({
  scheme: 'file', path: uri.path.slice(0, uri.path.lastIndexOf('.'))
});
const config = (file: vscode.Uri) => vscode.workspace.getConfiguration('reverseLog', file);
const extension = (file: vscode.Uri) => extname(file.fsPath).slice(1).toLowerCase();

class Viewer implements vscode.TextDocumentContentProvider {
  private readonly changes = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changes.event;
  private readonly watches = new Map<string, () => void>();

  private readonly tails = new Map<string, Tail>();
  private readonly positions = new WeakMap<vscode.TextEditor, number>();

  restore(editor: vscode.TextEditor) {
    const line = this.positions.get(editor);
    if (line === undefined) return;
    this.positions.delete(editor);
    const top = Math.min(editor.document.lineCount - 1, Math.max(0, line));
    editor.revealRange(new vscode.Range(top, 0, top, 0), vscode.TextEditorRevealType.AtTop);
  }

  private readonly spans = new Map<string, Span[]>();
  private readonly styles = new Map<string, vscode.TextEditorDecorationType>();

  paint(editor: vscode.TextEditor) {
    const uri = editor.document.uri;
    if (uri.scheme !== scheme) return;
    const groups = new Map<string, vscode.Range[]>();
    for (const span of this.spans.get(uri.toString()) ?? []) {
      const key = span.color + (span.bold ? '-bold' : '');
      if (!this.styles.has(key)) {
        this.styles.set(key, vscode.window.createTextEditorDecorationType({
          color: span.color ? new vscode.ThemeColor('terminal.ansi' + span.color) : undefined,
          fontWeight: span.bold ? 'bold' : undefined
        }));
      }
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(new vscode.Range(span.line, span.start, span.line, span.end));
    }
    for (const [key, style] of this.styles) editor.setDecorations(style, groups.get(key) ?? []);
  }

  async provideTextDocumentContent(uri: vscode.Uri) {
    const file = sourceOf(uri);
    const settings = config(file);
    try {
      const key = uri.toString();
      const tail = this.tails.get(key) ?? new Tail(file.fsPath);
      this.tails.set(key, tail);
      const patch = await tail.update(settings.get('maxLines', 5000), settings.get('prettyJson', true));
      const raw = patch.rows.map(row => row.text).join('\n');
      const result = settings.get('ansiColors', true) ? parseAnsi(raw) : { text: raw, spans: [] };
      this.spans.set(uri.toString(), result.spans);
      // Color-only changes don't trigger a text change event.
      for (const editor of vscode.window.visibleTextEditors) {
        if (editor.document.uri.toString() !== key) continue;
        if (editor.document.getText() !== result.text) {
          const previous = editor.visibleRanges[0]?.start.line ?? 0;
          const target = previous + (patch.reset ? 0 : patch.lineDelta);
          this.positions.set(editor, settings.get('preserveScrollPosition', false) ? target : 0);
        } else {
          this.paint(editor);
        }
      }
      return result.text;
    } catch (error) {
      this.spans.delete(uri.toString());
      return 'Reverse Log — ' + (error instanceof Error ? error.message : String(error));
    }
  }

  refresh(uri?: vscode.Uri, force = false) {
    if (force && uri) this.tails.delete(uri.toString());
    if (uri?.scheme === scheme) this.changes.fire(uri);
  }

  close(uri: vscode.Uri) {
    this.watches.get(uri.toString())?.();
    this.watches.delete(uri.toString());
  }

  forget(uri: vscode.Uri) {
    this.close(uri);
    this.tails.delete(uri.toString());
    this.spans.delete(uri.toString());
  }

  track(uri: vscode.Uri) {
    if (uri.scheme !== scheme) return;
    this.close(uri);
    const file = sourceOf(uri);
    const settings = config(file);
    if (!settings.get('watch', true)) return;
    const changed = () => this.refresh(uri);
    watchFile(file.fsPath, { interval: settings.get('intervalMs', 1000), persistent: false }, changed);
    this.watches.set(uri.toString(), () => unwatchFile(file.fsPath, changed));
  }

  dispose() {
    for (const stop of this.watches.values()) stop();
    for (const style of this.styles.values()) style.dispose();
    this.changes.dispose();
  }
}

async function open(resource?: vscode.Uri) {
  let file = resource ?? vscode.window.activeTextEditor?.document.uri;
  if (file?.scheme !== 'file') {
    [file] = await vscode.window.showOpenDialog({ canSelectMany: false, openLabel: 'Open Reverse Log' }) ?? [];
  }
  if (!file) return;
  if (file.scheme !== 'file') throw Error('Select a local file.');
  const ext = extension(file);
  const allowed = config(file).get<string[]>('extensions', []);
  if (!allowed.some(item => item.trim().replace(/^\./, '').toLowerCase() === ext)) {
    throw Error('Add this file extension to reverseLog.extensions to open it.');
  }
  const suffix = ['json', 'jsonl', 'ndjson'].includes(ext) ? 'revjsonl' : 'log';
  const uri = file.with({ scheme, path: file.path + '.' + suffix });
  const doc = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(doc, { preview: false });
  editor.revealRange(new vscode.Range(0, 0, 0, 0), vscode.TextEditorRevealType.AtTop);
}

export function activate(context: vscode.ExtensionContext) {
  const viewer = new Viewer();
  const custom = new LogEditor();
  context.subscriptions.push(viewer,
    vscode.window.registerCustomEditorProvider('reverseLog.viewer', custom, {
      webviewOptions: { enableFindWidget: true }, supportsMultipleEditorsPerDocument: true
    }),
    vscode.workspace.registerTextDocumentContentProvider(scheme, viewer),
    vscode.workspace.onDidOpenTextDocument(doc => viewer.track(doc.uri)),
    vscode.workspace.onDidCloseTextDocument(doc => viewer.forget(doc.uri)),
    vscode.window.onDidChangeVisibleTextEditors(editors => editors.forEach(editor => viewer.paint(editor))),
    vscode.workspace.onDidChangeTextDocument(({document}) => {
      if (document.uri.scheme !== scheme) return;
      for (const editor of vscode.window.visibleTextEditors) {
        if (editor.document === document) { viewer.paint(editor); viewer.restore(editor); }
      }
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (!event.affectsConfiguration('reverseLog')) return;
      for (const doc of vscode.workspace.textDocuments) {
        viewer.track(doc.uri);
        viewer.refresh(doc.uri, true);
      }
    }),
    vscode.commands.registerCommand('reverseLog.open', open),
    vscode.commands.registerCommand('reverseLog.togglePretty', () => {
      const settings = vscode.workspace.getConfiguration('reverseLog');
      const target = settings.inspect('prettyJson')?.workspaceValue === undefined
        ? vscode.ConfigurationTarget.Global : vscode.ConfigurationTarget.Workspace;
      return settings.update('prettyJson', !settings.get('prettyJson', true), target);
    }),
    vscode.commands.registerCommand('reverseLog.refresh', (resource?: vscode.Uri) => {
      custom.refresh();
      viewer.refresh(resource ?? vscode.window.activeTextEditor?.document.uri, true);
    })
  );
}
