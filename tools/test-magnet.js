/**
 * test-magnet.js — 解析核心的自测脚本
 * 运行：node tools/test-magnet.js
 */
'use strict';

const assert = require('assert');
const path = require('path');
const MagnetLib = require(path.join(__dirname, '..', 'app', 'js', 'magnet.js'));

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  PASS  ' + name);
  } catch (err) {
    failed += 1;
    console.log('  FAIL  ' + name);
    console.log('        ' + err.message);
  }
}

function section(title) {
  console.log('\n' + title);
}

/* ---------------------------------------------------------- */
section('[1] 标准磁力链接');

const SAMPLE =
  'magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a' +
  '&dn=ubuntu-24.04.1-desktop-amd64.iso' +
  '&xl=6291456000' +
  '&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce' +
  '&tr=udp%3A%2F%2Fopen.demonii.com%3A1337%2Fannounce' +
  '&tr=https%3A%2F%2Ftracker.example.com%3A443%2Fannounce';

test('解析成功', () => {
  const r = MagnetLib.parseMagnet(SAMPLE);
  assert.strictEqual(r.ok, true, r.error);
});

test('info hash 正确', () => {
  const r = MagnetLib.parseMagnet(SAMPLE);
  assert.strictEqual(r.data.infoHash, 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a');
});

test('大写 hash 正确', () => {
  const r = MagnetLib.parseMagnet(SAMPLE);
  assert.strictEqual(r.data.infoHashUpper, 'C12FE1C06BBA254A9DC9F519B335AA7C1367A88A');
});

test('文件名解码正确', () => {
  const r = MagnetLib.parseMagnet(SAMPLE);
  assert.strictEqual(r.data.name, 'ubuntu-24.04.1-desktop-amd64.iso');
});

test('大小解析正确', () => {
  const r = MagnetLib.parseMagnet(SAMPLE);
  assert.strictEqual(r.data.exactLength, 6291456000);
  assert.ok(/GB/.test(r.data.exactLengthText), r.data.exactLengthText);
});

test('3 个 tracker 且协议正确', () => {
  const r = MagnetLib.parseMagnet(SAMPLE);
  assert.strictEqual(r.data.trackers.length, 3);
  assert.strictEqual(r.data.trackers[0].protocol, 'udp');
  assert.strictEqual(r.data.trackers[2].protocol, 'https');
});

test('版本判定为 v1', () => {
  const r = MagnetLib.parseMagnet(SAMPLE);
  assert.strictEqual(r.data.version, 'v1');
});

/* ---------------------------------------------------------- */
section('[2] Base32 形式 hash');

// 与下面 hex 对应的标准 Base32（RFC 4648），已用 Python base64.b32encode 交叉验证
const BASE32 = 'YEX6DQDLXISUVHOJ6UM3GNNKPQJWPKEK';
const BASE32_HEX = 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a';

test('Base32 转 hex 正确', () => {
  const hex = MagnetLib.base32ToHex(BASE32);
  assert.strictEqual(hex, 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a');
});

test('hex 转 Base32 往返一致', () => {
  const back = MagnetLib.hexToBase32('c12fe1c06bba254a9dc9f519b335aa7c1367a88a');
  assert.strictEqual(back, BASE32);
});

test('Base32 磁力链接可解析', () => {
  const r = MagnetLib.parseMagnet('magnet:?xt=urn:btih:' + BASE32 + '&dn=test');
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.data.infoHash, 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a');
  assert.strictEqual(r.data.base32, BASE32);
});

/* ---------------------------------------------------------- */
section('[3] 裸 hash 与残缺输入自动补全');

test('40 位裸 hex 自动补全', () => {
  const r = MagnetLib.parseMagnet('c12fe1c06bba254a9dc9f519b335aa7c1367a88a');
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.data.repaired, true);
  assert.strictEqual(r.data.infoHash, 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a');
});

test('32 位裸 Base32 自动补全', () => {
  const r = MagnetLib.parseMagnet(BASE32);
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.data.infoHash, 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a');
});

test('缺少 magnet: 前缀的 xt 自动补全', () => {
  const r = MagnetLib.parseMagnet('xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a&dn=a');
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.data.name, 'a');
});

test('带引号包裹可解析', () => {
  const r = MagnetLib.parseMagnet('"magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a"');
  assert.strictEqual(r.ok, true, r.error);
});

test('带首尾空白可解析', () => {
  const r = MagnetLib.parseMagnet('   magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a  \n');
  assert.strictEqual(r.ok, true, r.error);
});

/* ---------------------------------------------------------- */
section('[4] 中文与特殊字符');

test('dn 中文百分号编码正确还原', () => {
  const uri = 'magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a' +
    '&dn=%E7%B9%81%E8%8A%B1%E4%B8%80%E6%A2%A6%202024%20%E9%AB%98%E6%B8%85.mkv';
  const r = MagnetLib.parseMagnet(uri);
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.data.name, '繁花一梦 2024 高清.mkv');
});

test('dn 中的 + 还原为空格', () => {
  const uri = 'magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a&dn=hello+world';
  const r = MagnetLib.parseMagnet(uri);
  assert.strictEqual(r.data.name, 'hello world');
});

/* ---------------------------------------------------------- */
section('[5] 错误输入');

test('空输入报错', () => {
  const r = MagnetLib.parseMagnet('');
  assert.strictEqual(r.ok, false);
  assert.ok(r.error.length > 0);
});

test('非磁力链接报错', () => {
  const r = MagnetLib.parseMagnet('https://example.com/file.torrent');
  assert.strictEqual(r.ok, false);
});

test('缺少 xt 报错', () => {
  const r = MagnetLib.parseMagnet('magnet:?dn=abc&tr=udp://x:1');
  assert.strictEqual(r.ok, false);
  assert.ok(/xt/.test(r.error), r.error);
});

test('非法 hash 长度报错', () => {
  const r = MagnetLib.parseMagnet('magnet:?xt=urn:btih:abc123');
  assert.strictEqual(r.ok, false);
});

/* ---------------------------------------------------------- */
section('[6] v2 与 hybrid');

test('v2 链接识别', () => {
  const v2 = '1220' + 'a'.repeat(64);
  const r = MagnetLib.parseMagnet('magnet:?xt=urn:btmh:' + v2 + '&dn=v2file');
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.data.version, 'v2');
  assert.strictEqual(r.data.v2Hash, 'a'.repeat(64));
});

test('hybrid 链接识别', () => {
  const v2 = '1220' + 'b'.repeat(64);
  const uri = 'magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a&xt=urn:btmh:' + v2;
  const r = MagnetLib.parseMagnet(uri);
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.data.version, 'hybrid (v1 + v2)');
  assert.strictEqual(r.data.xtRaw.length, 2);
});

/* ---------------------------------------------------------- */
section('[7] 其他参数');

test('ws / kt / so / ix 参数收集', () => {
  const uri = 'magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a' +
    '&ws=https%3A%2F%2Fcdn.example.com%2Ffile.bin' +
    '&kt=linux%20iso' +
    '&so=0-4' +
    '&ix=1';
  const r = MagnetLib.parseMagnet(uri);
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.data.webSeeds.length, 1);
  assert.strictEqual(r.data.webSeeds[0], 'https://cdn.example.com/file.bin');
  assert.deepStrictEqual(r.data.keywords, ['linux iso']);
  assert.deepStrictEqual(r.data.selectOnly, ['0-4']);
  assert.deepStrictEqual(r.data.indexes, ['1']);
});

test('无 tracker 时列表为空且提示', () => {
  const r = MagnetLib.parseMagnet('magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a&dn=x');
  assert.strictEqual(r.data.trackers.length, 0);
});

/* ---------------------------------------------------------- */
section('[8] 大小格式化');

test('字节格式化', () => {
  assert.strictEqual(MagnetLib.formatBytes(0), '0 B');
  assert.ok(/KB/.test(MagnetLib.formatBytes(2048)));
  assert.ok(/MB/.test(MagnetLib.formatBytes(5 * 1024 * 1024)));
  assert.ok(/GB/.test(MagnetLib.formatBytes(3 * 1024 * 1024 * 1024)));
  assert.ok(/TB/.test(MagnetLib.formatBytes(2 * 1024 ** 4)));
});

test('非法大小返回空串', () => {
  assert.strictEqual(MagnetLib.formatBytes(-1), '');
  assert.strictEqual(MagnetLib.formatBytes('abc'), '');
});

/* ---------------------------------------------------------- */
section('[9] 边界：多余问号、大小写混合');

test('xt 前缀大小写不敏感', () => {
  const r = MagnetLib.parseMagnet('magnet:?XT=URN:BTIH:C12FE1C06BBA254A9DC9F519B335AA7C1367A88A&DN=Test');
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.data.infoHash, 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a');
  assert.strictEqual(r.data.name, 'Test');
});

test('重复 dn 取第一个', () => {
  const r = MagnetLib.parseMagnet('magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a&dn=first&dn=second');
  assert.strictEqual(r.data.name, 'first');
});

/* ---------------------------------------------------------- */
section('[10] 桌面版回归用例');
const v1Hash = 'a'.repeat(40);
const v2Multihash = '1220' + 'b'.repeat(64);
test('拒绝错误的 v2 算法、长度、字符和裸摘要', () => {
  for (const bad of ['test', 'b'.repeat(64), '1220abcd', '1320' + 'b'.repeat(64), '1220' + 'g'.repeat(64)]) {
    assert.equal(MagnetLib.parseMagnet('magnet:?xt=urn:btmh:' + bad).ok, false);
  }
});
test('无效 v2 不影响有效 v1 或后续有效 v2', () => {
  assert.equal(MagnetLib.parseMagnet('magnet:?xt=urn:btih:' + v1Hash + '&xt=urn:btmh:test').data.version, 'v1');
  assert.equal(MagnetLib.parseMagnet('magnet:?xt=urn:btmh:test&xt=urn:btmh:' + v2Multihash).data.v2Multihash, v2Multihash);
});
test('可补全无协议的 v2 参数，保留完整 multihash', () => {
  const r = MagnetLib.parseMagnet('?dn=sample&xt=urn:btmh:' + v2Multihash);
  assert.equal(r.data.v2Multihash, v2Multihash);
  assert.equal(r.data.repaired, true);
});
test('网页 URL 内的 xt 不触发补全', () => {
  assert.equal(MagnetLib.parseMagnet('https://example.org/?dn=sample&xt=urn:btih:' + v1Hash).ok, false);
});

console.log('\n' + '='.repeat(46));
console.log(`结果：${passed} 通过，${failed} 失败`);
console.log('='.repeat(46));
process.exit(failed === 0 ? 0 : 1);
