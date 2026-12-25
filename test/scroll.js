const vscode = require('vscode');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
const { LogEditor } = require('../out/custom');

// Use the production editor in a real VS Code webview with a test-only scroll probe.
module.exports = async function testScroll(file) {
  const config = vscode.workspace.getConfiguration('reverseLog');
  assert.equal(config.get('preserveScrollPosition'),false);
  await config.update('watch',true,true);
  await config.update('intervalMs',250,true);
  await fs.writeFile(file, 'history\n'.repeat(500));
  const panel = vscode.window.createWebviewPanel('scrollTest','Scroll test',vscode.ViewColumn.Active,{enableScripts:true});
  const view = panel.webview;
  const results = [];
  view.onDidReceiveMessage(message => {
    if (message.test) results.push(message);
  });
  const next = async () => {
    for (let i=0;i<100 && !results.length;i++) await new Promise(resolve=>setTimeout(resolve,80));
    assert.ok(results.length,'Missing webview scroll measurement');
    return results.shift();
  };
  const probe = {
    set options(value) { view.options = value; },
    set html(value) {
      view.html = value.replace("api.postMessage('ready');", `
        window.addEventListener('message', () => {
          const first = main.firstElementChild;
          const result = {test:true, top:window.scrollY, height:first.offsetHeight, text:first.innerText};
          window.scrollTo(0,300);
          result.scroll = window.scrollY;
          api.postMessage(result);
        });
        api.postMessage('ready');`);
    },
    onDidReceiveMessage: view.onDidReceiveMessage.bind(view),
    postMessage: view.postMessage.bind(view)
  };
  try {
    await new LogEditor().resolveCustomEditor({uri:vscode.Uri.file(file)},{
      webview:probe,onDidDispose:panel.onDidDispose.bind(panel)
    });
    const initial = await next();
    assert.equal(initial.scroll,300);
    await fs.appendFile(file,'newest\n');
    const latest = await next();
    assert.equal(latest.text,'newest');
    assert.equal(latest.top,0);
    await config.update('preserveScrollPosition',true,true);
    await next();
    await fs.appendFile(file,'{"id":123}\n');
    const held = await next();
    assert.match(held.text,/123/);
    assert.ok(Math.abs(held.top-300-held.height)<=1,JSON.stringify(held));
  } finally {
    panel.dispose();
  }
};
