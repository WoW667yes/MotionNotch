'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const IO = require('../src/io.js');

test('ZIP unicode names, empty files, binary views and CRC validate independently with Python zipfile', async () => {
  const bytes = Uint8Array.from([99, 0, 255, 13, 10, 128, 99]);
  const archive = await IO.zip([
    { name: '任务/修改说明.json', data: '{"动作":"测试帧","帧":3}' },
    { name: 'binary.dat', data: bytes.subarray(1, 6) },
    { name: 'crc.txt', data: '123456789' },
    { name: 'zero.txt', data: '' },
    { name: 'blob.dat', data: new Blob([Uint8Array.from([7, 8, 9])]) },
    { name: 'array.dat', data: Uint8Array.from([3, 2, 1]).buffer },
    { name: '空文件夹/', data: '' }
  ]);
  assert.equal(archive.type, 'application/zip');
  const folder = await mkdtemp(join(tmpdir(), 'forgeframe-zip-'));
  try {
    const path = join(folder, 'test.zip');
    await writeFile(path, new Uint8Array(await archive.arrayBuffer()));
    const result = spawnSync('python3', ['-c', [
      'import sys, zipfile, json',
      'with zipfile.ZipFile(sys.argv[1]) as z:',
      ' assert z.testzip() is None',
      ' assert len(z.infolist()) == 7',
      ' assert json.loads(z.read("任务/修改说明.json")) == {"动作":"测试帧","帧":3}',
      ' assert z.read("binary.dat") == bytes([0,255,13,10,128])',
      ' assert z.read("zero.txt") == b""',
      ' assert z.read("blob.dat") == bytes([7,8,9])',
      ' assert z.read("array.dat") == bytes([3,2,1])',
      ' assert z.getinfo("crc.txt").CRC == 0xcbf43926',
      ' assert z.getinfo("空文件夹/").is_dir()',
      ' assert all(i.compress_type == zipfile.ZIP_STORED for i in z.infolist())',
      ' assert all(i.flag_bits & 0x800 for i in z.infolist())',
      ' print("ZIP payload, UTF-8, CRC and central directory validated")'
    ].join('\n'), path], { encoding: 'utf8' });
    assert.equal(result.status, 0, (result.error ? String(result.error) : '') + result.stderr);
    assert.match(result.stdout, /validated/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('empty ZIP has a valid end record and ZIP input validation blocks unsafe paths', async () => {
  const empty = new DataView(await (await IO.zip([])).arrayBuffer());
  assert.equal(empty.byteLength, 22);
  assert.equal(empty.getUint32(0, true), 0x06054b50);
  assert.equal(empty.getUint16(10, true), 0);
  for (const name of ['', '../private.txt', 'frames/../../a', '/root/a', 'C:/a', 'frames\\..\\a', 'a//b', './a', 'a\0b', 'image.png:alternate']) {
    await assert.rejects(() => IO.zip([{ name, data: 'x' }]));
  }
  await assert.rejects(() => IO.zip([{ name: 'one', data: '' }, { name: 'one', data: '' }]), /重复/);
  await assert.rejects(() => IO.zip([{ name: 'caf\u00e9', data: '' }, { name: 'cafe\u0301', data: '' }]), /重复/);
  await assert.rejects(() => IO.zip([{ name: 'folder/', data: 'payload' }]), /目录/);
  await assert.rejects(() => IO.zip([{ name: 'object.json', data: {} }]), TypeError);
});

test('strict data URL decoding preserves binary bytes and rejects noncanonical encodings', () => {
  assert.deepEqual([...IO.dataBytes('data:application/octet-stream;base64,AP8NCg==')], [0, 255, 13, 10]);
  assert.equal(new TextDecoder().decode(IO.dataBytes('data:text/plain;base64,5Lit5paH')), '中文');
  assert.deepEqual([...IO.dataBytes('data:;base64,')], []);
  for (const source of ['https://example.test/a.png', 'data:text/plain,abc', 'data:text/plain;base64,A', 'data:text/plain;base64,AA=', 'data:text/plain;base64,AA===', 'data:text/plain;base64,A A==', 'data:text/plain;base64,AB==', 'data:text/plain;base64,AAB=', 'data:text/plain;base64,A===']) {
    assert.throws(() => IO.dataBytes(source), Error, source);
  }
});

test('canvas PNG export resolves actual blobs and propagates unsupported, zero, null and tainted errors', async () => {
  const pixels = new Blob([Uint8Array.from([1, 2, 3])], { type: 'image/png' });
  assert.equal(await IO.canvasBlob({ width: 10, height: 10, toBlob(callback, mime) { assert.equal(mime, 'image/png'); callback(pixels); } }), pixels);
  assert.equal(await IO.canvasBlob({ width: 10, height: 10, convertToBlob(options) { assert.equal(options.type, 'image/png'); return Promise.resolve(pixels); } }), pixels);
  await assert.rejects(() => IO.canvasBlob({ width: 0, height: 10 }), /像素/);
  await assert.rejects(() => IO.canvasBlob({ width: 10, height: 10 }), /不支持/);
  await assert.rejects(() => IO.canvasBlob({ width: 10, height: 10, toBlob(callback) { callback(null); } }), /失败/);
  await assert.rejects(() => IO.canvasBlob({ width: 10, height: 10, toBlob() { throw new Error('tainted'); } }), /tainted/);
});

test('image decode refuses remote or active-content sources before browser APIs are consulted', async () => {
  await assert.rejects(() => IO.decodeImage('https://example.test/a.png'), /base64/);
  await assert.rejects(() => IO.decodeImage('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), /PNG/);
  await assert.rejects(() => IO.decodeImage('data:image/png;base64,PHN2Zz48L3N2Zz4='), /文件头/);
  await assert.rejects(() => IO.fileDataURL({ size: 1 }), /有效文件/);
  assert.throws(() => IO.download('x', 'x.txt'), /浏览器/);
});

test('safe filenames retain Chinese text and prevent hidden paths or Windows device names', () => {
  assert.equal(IO.safeName('动作修改任务.zip'), '动作修改任务.zip');
  assert.equal(IO.safeName('..\\data/x:*?.png'), '-data-x---.png');
  assert.equal(IO.safeName('CON.txt'), '_CON.txt');
  assert.equal(IO.safeName('...'), 'forgeframe');
  assert.equal(IO.safeName('cafe\u0301.png'), 'café.png');
});
