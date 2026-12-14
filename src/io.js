(function (root) {
  'use strict';

  // Deliberately dependency-free: ordinary ZIP (store, UTF-8, CRC32), not ZIP64.
  const MAX_ZIP_BYTES = 512 * 1024 * 1024;
  const MAX_DATA_CHARS = 256 * 1024 * 1024;
  const MAX_FILE_BYTES = Math.floor((64 * 1024 * 1024 - 128) * 3 / 4);
  const encoder = new TextEncoder();
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function safeName(text) {
    let value = String(text || 'forgeframe').normalize('NFC')
      .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '-')
      .replace(/^[.\s]+|[.\s]+$/g, '');
    value = Array.from(value).slice(0, 140).join('') || 'forgeframe';
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)) value = '_' + value;
    return value;
  }

  function zipPath(name) {
    if (typeof name !== 'string' || !name || /[\x00-\x1f\x7f\\<>:"|?*]/.test(name) || name.startsWith('/')) {
      throw new TypeError('ZIP 文件名必须是安全的相对路径。');
    }
    const value = name.normalize('NFC');
    const segments = value.replace(/\/$/, '').split('/');
    if (segments.some(part => part === '' || part === '.' || part === '..')) throw new TypeError('ZIP 文件名不能包含空目录、. 或 ..。');
    const encoded = encoder.encode(value);
    if (encoded.length > 65535) throw new RangeError('ZIP 文件名过长。');
    return { name: value, bytes: encoded };
  }

  async function bytesOf(data) {
    if (typeof data === 'string') return encoder.encode(data);
    if (data instanceof Uint8Array) return new Uint8Array(data); // Stable snapshot, including offset views.
    if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
    if (typeof root.Blob === 'function' && data instanceof root.Blob) return new Uint8Array(await data.arrayBuffer());
    throw new TypeError('ZIP 内容必须是文字、Uint8Array、ArrayBuffer 或 Blob。');
  }

  async function zip(files) {
    if (!Array.isArray(files) || files.length > 65535) throw new RangeError('ZIP 最多支持 65535 个条目。');
    const names = new Set(), localParts = [], directoryParts = [];
    let localSize = 0, directorySize = 0;
    const now = new Date();
    const year = Math.min(2107, Math.max(1980, now.getFullYear()));
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((year - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const item of files) {
      if (!item || typeof item !== 'object') throw new TypeError('ZIP 条目必须包含 name 和 data。');
      const path = zipPath(item.name);
      if (names.has(path.name)) throw new Error('ZIP 中存在重复路径：' + path.name);
      names.add(path.name);
      const estimatedSize = typeof item.data === 'string' ? item.data.length : (item.data && (item.data.size ?? item.data.byteLength));
      if (Number.isFinite(estimatedSize) && localSize + directorySize + estimatedSize > MAX_ZIP_BYTES) throw new RangeError('ZIP 超过 512 MiB，请分批导出。');
      const bytes = await bytesOf(item.data);
      if (path.name.endsWith('/') && bytes.length) throw new Error('ZIP 目录条目不能包含文件内容。');
      if (localSize + directorySize + bytes.length + 30 + 46 + path.bytes.length * 2 + 22 > MAX_ZIP_BYTES) throw new RangeError('ZIP 超过 512 MiB，请分批导出。');
      const checksum = crc32(bytes);
      const header = new Uint8Array(30 + path.bytes.length);
      const h = new DataView(header.buffer);
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x0800, true); // UTF-8 names.
      h.setUint16(8, 0, true); // Stored, no compression.
      h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true);
      h.setUint32(14, checksum, true);
      h.setUint32(18, bytes.length, true); h.setUint32(22, bytes.length, true);
      h.setUint16(26, path.bytes.length, true);
      header.set(path.bytes, 30);
      localParts.push(header, bytes);

      const central = new Uint8Array(46 + path.bytes.length);
      const c = new DataView(central.buffer);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true);
      c.setUint32(16, checksum, true);
      c.setUint32(20, bytes.length, true); c.setUint32(24, bytes.length, true);
      c.setUint16(28, path.bytes.length, true);
      c.setUint32(38, path.name.endsWith('/') ? 0x10 : 0, true);
      c.setUint32(42, localSize, true);
      central.set(path.bytes, 46);
      directoryParts.push(central);
      localSize += header.length + bytes.length;
      directorySize += central.length;
    }
    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, files.length, true); view.setUint16(10, files.length, true);
    view.setUint32(12, directorySize, true); view.setUint32(16, localSize, true);
    return new Blob([...localParts, ...directoryParts, end], { type: 'application/zip' });
  }

  function parseDataURL(dataUrl) {
    if (typeof dataUrl !== 'string' || dataUrl.length > MAX_DATA_CHARS) throw new TypeError('数据 URL 无效或过大。');
    const match = /^data:((?:[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+)?);base64,([A-Za-z0-9+/]*={0,2})$/i.exec(dataUrl);
    if (!match || match[2].length % 4 !== 0) throw new TypeError('只接受格式完整的 base64 数据 URL。');
    const payload = match[2];
    // Reject non-canonical padding instead of silently accepting dropped tail bits.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    if ((payload.endsWith('==') && (alphabet.indexOf(payload[payload.length - 3]) & 15)) ||
        (!payload.endsWith('==') && payload.endsWith('=') && (alphabet.indexOf(payload[payload.length - 2]) & 3))) {
      throw new TypeError('base64 末尾填充无效。');
    }
    return { mime: (match[1] || 'application/octet-stream').toLowerCase(), payload };
  }

  function dataBytes(dataUrl) {
    const { payload } = parseDataURL(dataUrl);
    let decoded;
    if (typeof root.atob === 'function') decoded = root.atob(payload);
    else if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(payload, 'base64'));
    else throw new Error('当前环境不支持 base64 解码。');
    const out = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) out[i] = decoded.charCodeAt(i);
    return out;
  }

  function download(data, filename, mime = 'application/octet-stream') {
    if (!root.document || !root.URL || typeof root.URL.createObjectURL !== 'function') throw new Error('下载功能需要浏览器环境。');
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const name = safeName(filename);
    const url = root.URL.createObjectURL(blob);
    const old = root.document.getElementById('ffDownloadReady');
    if (old) { const a=old.querySelector('a'); if(a)root.URL.revokeObjectURL(a.href); old.remove(); }
    const panel=root.document.createElement('div');panel.id='ffDownloadReady';panel.className='ff-download-ready';
    const title=root.document.createElement('span');title.textContent='文件已准备好';
    const link = root.document.createElement('a');
    link.href=url;link.download=name;link.rel='noopener';link.textContent='下载 '+name;
    const close=root.document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','关闭下载提示');
    close.addEventListener('click',()=>{panel.remove();root.URL.revokeObjectURL(url);});
    panel.append(title,link,close);(root.document.body||root.document.documentElement).appendChild(panel);
    // An explicit, retained link also works when a browser blocks an asynchronous automatic download.
    link.click();
    root.setTimeout(()=>{if(panel.isConnected)panel.remove();root.URL.revokeObjectURL(url);},600000);
    return name;
  }

  function fileDataURL(file) {
    if (typeof root.Blob !== 'function' || !(file instanceof root.Blob)) return Promise.reject(new TypeError('请选择有效文件。'));
    if (file.size > MAX_FILE_BYTES) return Promise.reject(new RangeError('单张素材过大，请控制在 48 MiB 以内。'));
    return new Promise((resolve, reject) => {
      if (typeof root.FileReader !== 'function') { reject(new Error('读取本地文件需要支持 FileReader 的浏览器。')); return; }
      const reader = new root.FileReader();
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('文件读取失败。'));
      reader.onerror = () => reject(new Error('文件读取失败，请重新选择文件。'));
      reader.onabort = () => reject(new Error('文件读取已取消。'));
      reader.readAsDataURL(file);
    });
  }

  function decodeImage(dataUrl) {
    return new Promise((resolve, reject) => {
      let parsed;
      try { parsed = parseDataURL(dataUrl); } catch (error) { reject(error); return; }
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(parsed.mime) || !parsed.payload) { reject(new Error('仅支持内嵌 PNG、JPEG、WebP 图片。')); return; }
      try {
        const bytes = dataBytes('data:;base64,' + parsed.payload.slice(0, 32));
        const signature = parsed.mime === 'image/png'
          ? [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value)
          : parsed.mime === 'image/jpeg'
            ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
            : bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70 && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80;
        if (!signature) { reject(new Error('图片文件头与声明类型不一致。')); return; }
      } catch (error) { reject(error); return; }
      if (typeof root.Image !== 'function') { reject(new Error('图片解码需要浏览器环境。')); return; }
      const image = new root.Image();
      let settled = false;
      const timer = root.setTimeout(() => finish(new Error('图片解码超时，请尝试较小的图片。')), 30000);
      function finish(error) {
        if (settled) return;
        settled = true;
        root.clearTimeout(timer);
        image.onload = image.onerror = null;
        if (error) { image.src = ''; reject(error); } else resolve(image);
      }
      image.onload = () => {
        const w = image.naturalWidth, h = image.naturalHeight;
        if (!w || !h || w > 16384 || h > 16384 || w * h > 64 * 1024 * 1024) finish(new Error('图片尺寸无效或超过 16384 边长 / 6400 万像素上限。'));
        else finish();
      };
      image.onerror = () => finish(new Error('图片内容无法解码，可能不是有效的 PNG、JPEG 或 WebP。'));
      image.decoding = 'async';
      image.src = dataUrl;
    });
  }

  function canvasBlob(canvas) {
    if (!canvas || !canvas.width || !canvas.height) return Promise.reject(new Error('画布没有可导出的像素。'));
    if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type: 'image/png' });
    return new Promise((resolve, reject) => {
      if (typeof canvas.toBlob !== 'function') { reject(new Error('浏览器不支持 PNG 画布导出。')); return; }
      try { canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG 导出失败，画布可能过大。')), 'image/png'); }
      catch (error) { reject(error); }
    });
  }

  const api = Object.freeze({ zip, dataBytes, download, fileDataURL, decodeImage, canvasBlob, safeName });
  root.FFIO = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
