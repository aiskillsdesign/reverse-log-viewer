const vscode = require('vscode');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
const run = async () => {
  const dir = await fs.mkdtemp(require('node:os').tmpdir() + '/rev-');
  const file = dir + '/example.JSONL';
  try {
    await fs.writeFile(file,'1\n2\n');
    await vscode.commands.executeCommand('reverseLog.open',vscode.Uri.file(file));
    const doc = vscode.window.activeTextEditor.document;
    assert.equal(doc.getText(), '2\n1');
    assert.equal(doc.languageId,'reverse-jsonl');
    await delay(300);
    await fs.appendFile(file, '[32m3\x1b[0m\n');
    for(let i=0;i<50 && doc.getText()!=='3\n2\n1';i++) await delay(100);
    assert.equal(doc.getText(),'3\n2\n1');
    const settings = vscode.workspace.getConfiguration('reverseLog');
    await settings.update('watch',false,true);
    await delay(400);
    await fs.writeFile(file,'4\n5');
    await delay(1500);
    assert.equal(doc.getText(),'3\n2\n1');
    await vscode.commands.executeCommand('reverseLog.refresh');
    await delay(500);
    assert.equal(doc.getText(),'5\n4');
    assert.equal(settings.get('prettyJson'),true);
    await fs.writeFile(file,'{"id":1}\n{"id":2}');
    await vscode.commands.executeCommand('reverseLog.refresh');
    const formatted = '{\n  "id": 2\n}\n{\n  "id": 1\n}';
    for (const [step, expected] of [formatted, '{"id":2}\n{"id":1}', formatted].entries()) {
      if (step > 0) await vscode.commands.executeCommand('reverseLog.togglePretty');
      for(let i=0;i<40 && doc.getText()!==expected;i++) await delay(100);
      assert.equal(doc.getText(),expected);
    }
    const {renderLog} = require('../out/render');
    assert.equal(renderLog('[32m0.00s\x1b[0m <script>', true),
      '<span style="color:var(--vscode-terminal-ansiGreen);">0.00s</span> &lt;script&gt;');
    const log = vscode.Uri.file(dir + '/default.log');
    await fs.writeFile(log.fsPath,'first\n[32m0.00s\x1b[0m');
    await vscode.workspace.getConfiguration('workbench').update('editorAssociations',
      {'*.log':'reverseLog.viewer'},true);
    await delay(500);
    await vscode.commands.executeCommand('vscode.open',log);
    await delay(800);
    const input = vscode.window.tabGroups.activeTabGroup.activeTab.input;
    assert.equal(input.viewType,'reverseLog.viewer');
    assert.equal(input.uri.fsPath,log.fsPath);
    await require('./scroll')(dir + '/scroll.jsonl');
    await fs.writeFile(process.env.REVERSE_TEST_RESULT, 'Scroll tests and host tests passed\n');
  } finally {
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.rm(dir,{recursive:true});
  }
};
exports.run = () => run().catch(async error => {
  await fs.writeFile(process.env.REVERSE_TEST_RESULT,error.stack);
  throw error;
});
