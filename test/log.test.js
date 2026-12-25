const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {reverseLines, readLog} = require('../out/log');

test('preserves whitespace, blank lines, CRLF and partial last line', () => {
  assert.equal(reverseLines('  a  \r\n\r\n尾\r\n', 5), '尾\n\n  a  ');
  assert.equal(reverseLines('abc\nxyz', 1), 'xyz');
  assert.equal(reverseLines('a\n\n', 3), '\na');
  assert.equal(reverseLines('', 2), '');
});
test('JSON uses physical lines too', () => {
  assert.equal(reverseLines('[\n  1,\n  2\n]', 4), ']\n  2\n  1,\n[');
});
test('UTF-8 tail boundaries and file replacement', async t => {
  const dir = await fs.mkdtemp(require('node:os').tmpdir() + '/rev-');
  t.after(() => fs.rm(dir, {recursive:true}));
  const path = dir + '/example.log';
  await fs.writeFile(path, '\uFEFF尾\nb\nc');
  assert.equal(await readLog(path, 3), 'c\nb\n尾');
  assert.equal(await readLog(path, 3, 3), 'c\nb');
  assert.equal(await readLog(path, 3, 5), 'c\nb');
  await fs.writeFile(path, 'new');
  assert.equal(await readLog(path, 3), 'new');
});

const {parseAnsi} = require('../out/ansi');
test('green duration with a missing escape prefix and real reset', () => {
  assert.deepEqual(parseAnsi('[32m0.00s\x1b[0m OK'), {
    text:'0.00s OK', spans:[{line:0,start:0,end:5,color:'Green',bold:false}]
  });
});
test('ANSI styles after reversal, UTF-16 offsets, reset and literal escapes', () => {
  const result = parseAnsi(reverseLines('a\\u001b[31mb\\u001b[0m\n🚀\x1b[1;96mOK\x1b[0m!',10));
  assert.equal(result.text,'🚀OK!\nab');
  assert.deepEqual(result.spans,[
    {line:0,start:2,end:4,color:'BrightCyan',bold:true},
    {line:1,start:1,end:2,color:'Red',bold:false}
  ]);
  assert.equal(parseAnsi('elapsed [32m').text,'elapsed [32m');
});

const {formatView} = require('../out/log');
test('pretty JSON preserves precision, punctuation inside strings and document order', () => {
  const input = '{"id":9007199254740993,"nested":[{},{"s":"a,b:c"}]}';
  const result = formatView(input, 1, 'json');
  assert.match(result,/\n  "id": 9007199254740993,/);
  assert.deepEqual(JSON.parse(result),JSON.parse(input));
  assert.equal(formatView(result, 1, 'json'),result);
});
test('pretty JSONL reverses records and keeps partial lines', () => {
  assert.equal(formatView('{"a":1}\n{"b":2}\n{"c"',3,'lines'),
    '{"c"\n{\n  "b": 2\n}\n{\n  "a": 1\n}');
});

const {renderLog} = require('../out/render');
test('custom JSON editor highlights compact and pretty records and safely escapes HTML', () => {
  const line = '{"a":"x\\\"<script>","b":-1.4e+2,"c":[true,false,null]}';
  for(const input of [line, formatView(line, 1, 'json')]) {
    const html = renderLog(input, false, true);
    assert.ok(html.includes('<span class="key">"a"</span>:'));
    assert.ok(html.includes('<span class="string">"x\\\"&lt;script&gt;"</span>'));
    assert.ok(html.includes('<span class="number">-1.4e+2</span>'));
    assert.equal(html.match(/class="literal"/g).length,3);
    assert.equal(html.replace(/<[^>]+>/g,'').replace('&lt;script&gt;','<script>'),input);
  }
});
test('ANSI takes precedence inside JSON, ordinary logs keep original colors', () => {
  const line = '{"time":"\x1b[32m0.00s\x1b[0m"}';
  assert.match(renderLog(line,true,true),/class="string">"<span style="color:var\(--vscode-terminal-ansiGreen\);">0.00s/);
  assert.equal(renderLog('123 true',true), '123 true');
});

const {Tail} = require('../out/tail');
test('incremental changes match a fresh read, including rotation and split UTF8', async t => {
  const dir = await fs.mkdtemp(require('node:os').tmpdir() + '/rev-');
  t.after(() => fs.rm(dir, {recursive:true}));
  const path = dir + '/tail.jsonl';
  const tail = new Tail(path, 1024);
  let displayed = [];
  const check = async (reset) => {
    const patch = await tail.update(50,true);
    assert.equal(patch.reset,reset);
    displayed = [...patch.added, ...(reset ? [] : displayed.slice(patch.remove))].slice(0,patch.rows.length);
    assert.equal(displayed.map(x=>x.text).join('\n'), await readLog(path,50,1024,true));
    return patch;
  };
  await fs.writeFile(path,'previous data\n'.repeat(100));
  await check(true);
  await fs.appendFile(path,'latest\n');
  const patch = await check(false);
  assert.equal(patch.bytesRead,71);
  assert.equal(patch.added.length,1);
  const bytes = Buffer.from('{"s":"汉');
  for (const chunk of [bytes.subarray(0,-1),bytes.subarray(-1),'"}\r','\n','\n\n','next\n','another\n'.repeat(65)]) {
    await fs.appendFile(path,chunk);
    await check(false);
  }
  await fs.writeFile(path,'truncate');
  await check(true);
  await fs.writeFile(path,'regrown and longer\n');
  await check(true);
  await fs.rename(path,path+'.old');
  await fs.writeFile(path,'replacement\n'.repeat(4));
  await check(true);
});
