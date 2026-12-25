import * as vscode from 'vscode';
import { watchFile, unwatchFile } from 'node:fs';
import { escapeHtml, renderLog } from './render';
import { Tail } from './tail';
import { randomBytes } from 'node:crypto';
import { runPage, Update } from './page';

export class LogEditor implements vscode.CustomReadonlyEditorProvider {
  private readonly panels = new Map<vscode.WebviewPanel, () => void>();

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    if (uri.scheme !== 'file') throw Error('Reverse Log Viewer requires a local file.');
    return { uri, dispose() {} };
  }

  refresh() {
    for (const [panel, refresh] of this.panels) if (panel.active) refresh();
  }

  async resolveCustomEditor({ uri }: vscode.CustomDocument, panel: vscode.WebviewPanel) {
    const view = panel.webview;
    view.options = { enableScripts: true, localResourceRoots: [] };
    const config = () => vscode.workspace.getConfiguration('reverseLog', uri);
    const json = /\.(json|jsonl|ndjson)$/i.test(uri.path);
    const tail = new Tail(uri.fsPath);
    let ready = false, busy = false, pending = false, reset = true, closed = false;
    const refresh = async (full = false) => {
      reset ||= full;
      pending = true;
      if (!ready || busy || closed) return;
      busy = true;
      try {
        while (pending && !closed) {
          pending = false;
          const force = reset;
          reset = false;
          const settings = config();
          const preserve = settings.get('preserveScrollPosition', false);
          let update: Update;
          try {
            const patch = await tail.update(settings.get('maxLines', 5000), settings.get('prettyJson', true), force);
            const ansi = settings.get('ansiColors', true);
            const html = patch.added.map(row => '<div>' + renderLog(row.text, ansi, json) + '</div>').join('');
            update = {html, preserve, reset:patch.reset, remove:patch.remove, count:patch.rows.length};
          } catch (error) {
            reset = true;
            update = {html:'<div>' + escapeHtml(String(error)) + '</div>', preserve:false, reset:true, remove:0, count:1};
          }
          if (closed || (reset && pending)) continue;
          if (!await view.postMessage(update)) reset = true;
        }
      } finally {
        busy = false;
      }
    };
    const changed = () => void refresh();
    const manual = () => void refresh(true);
    view.onDidReceiveMessage(message => {
      if (message === 'ready') {
        ready = true;
        manual();
      }
    });
    const nonce = randomBytes(18).toString('base64');
    view.html = `<!doctype html><html><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
        <style>html{overflow-anchor:none}main>div{min-height:1.5em}body{padding:6px 12px;background:var(--vscode-editor-background);color:var(--vscode-editor-foreground)}
        main{white-space:pre;font:var(--vscode-editor-font-size)/1.5 var(--vscode-editor-font-family);tab-size:4}
        .key{color:#9cdcfe}.string{color:#ce9178}.number{color:#b5cea8}.literal{color:#569cd6}
        .vscode-light .key,.vscode-high-contrast-light .key{color:#0451a5}
        .vscode-light .string,.vscode-high-contrast-light .string{color:#a31515}
        .vscode-light .number,.vscode-high-contrast-light .number{color:#098658}
        .vscode-light .literal,.vscode-high-contrast-light .literal{color:#0000ff}
        </style>
        </head><body><main></main><script nonce="${nonce}">(${runPage.toString()})();</script></body></html>`;
    const watch = () => {
      unwatchFile(uri.fsPath, changed);
      if (config().get('watch', true)) {
        watchFile(uri.fsPath, { persistent:false, interval:config().get('intervalMs', 1000) }, changed);
      }
    };
    const settings = vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('reverseLog', uri)) {
        watch();
        manual();
      }
    });
    this.panels.set(panel, manual);
    panel.onDidDispose(() => {
      closed = true;
      this.panels.delete(panel);
      settings.dispose();
      unwatchFile(uri.fsPath, changed);
    });
    watch();

  }
}
