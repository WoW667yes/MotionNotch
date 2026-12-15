(function (root) {
  'use strict';
  const t = (root.MNLocale || require('./i18n.js')).t;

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
      throw new TypeError(t('zip.path'));
    }
    const value = name.normalize('NFC');
    const segments = value.replace(/\/$/, '').split('/');
    if (segments.some(part => part === '' || part === '.' || part === '..')) throw new TypeError(t('zip.segment'));
    const encoded = encoder.encode(value);
    if (encoded.length > 65535) throw new RangeError(t('zip.length'));
    return { name: value, bytes: encoded };
  }

  async function bytesOf(data) {
    if (typeof data === 'string') return encoder.encode(data);
    if (data instanceof Uint8Array) return new Uint8Array(data); // Stable snapshot, including offset views.
    if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
    if (typeof root.Blob === 'function' && data instanceof root.Blob) return new Uint8Array(await data.arrayBuffer());
    throw new TypeError(t('zip.data'));
  }

  async function zip(files) {
    if (!Array.isArray(files) || files.length > 65535) throw new RangeError(t('zip.limit'));
    const names = new Set(), localParts = [], directoryParts = [];
    let localSize = 0, directorySize = 0;
    const now = new Date();
    const year = Math.min(2107, Math.max(1980, now.getFullYear()));
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((year - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const item of files) {
      if (!item || typeof item !== 'object') throw new TypeError(t('zip.fields'));
      const path = zipPath(item.name);
      if (names.has(path.name)) throw new Error(t('zip.duplicate') + path.name);
      names.add(path.name);
      const estimatedSize = typeof item.data === 'string' ? item.data.length : (item.data && (item.data.size ?? item.data.byteLength));
      if (Number.isFinite(estimatedSize) && localSize + directorySize + estimatedSize > MAX_ZIP_BYTES) throw new RangeError(t('zip.size'));
      const bytes = await bytesOf(item.data);
      if (path.name.endsWith('/') && bytes.length) throw new Error(t('zip.directory'));
      if (localSize + directorySize + bytes.length + 30 + 46 + path.bytes.length * 2 + 22 > MAX_ZIP_BYTES) throw new RangeError(t('zip.size'));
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
    if (typeof dataUrl !== 'string' || dataUrl.length > MAX_DATA_CHARS) throw new TypeError(t('io.badURL'));
    const match = /^data:((?:[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+)?);base64,([A-Za-z0-9+/]*={0,2})$/i.exec(dataUrl);
    if (!match || match[2].length % 4 !== 0) throw new TypeError(t('io.base64'));
    const payload = match[2];
    // Reject non-canonical padding instead of silently accepting dropped tail bits.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    if ((payload.endsWith('==') && (alphabet.indexOf(payload[payload.length - 3]) & 15)) ||
        (!payload.endsWith('==') && payload.endsWith('=') && (alphabet.indexOf(payload[payload.length - 2]) & 3))) {
      throw new TypeError(t('io.padding'));
    }
    return { mime: (match[1] || 'application/octet-stream').toLowerCase(), payload };
  }

  function dataBytes(dataUrl) {
    const { payload } = parseDataURL(dataUrl);
    let decoded;
    if (typeof root.atob === 'function') decoded = root.atob(payload);
    else if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(payload, 'base64'));
    else throw new Error(t('io.noDecoder'));
    const out = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) out[i] = decoded.charCodeAt(i);
    return out;
  }

  function download(data, filename, mime = 'application/octet-stream') {
    if (!root.document || !root.URL || typeof root.URL.createObjectURL !== 'function') throw new Error(t('io.browser'));
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const name = safeName(filename);
    const url = root.URL.createObjectURL(blob);
    const old = root.document.getElementById('ffDownloadReady');
    if (old) { const a=old.querySelector('a'); if(a)root.URL.revokeObjectURL(a.href); old.remove(); }
    const panel=root.document.createElement('div');panel.id='ffDownloadReady';panel.className='ff-download-ready';
    const title=root.document.createElement('span');title.textContent=t('io.ready');
    const link = root.document.createElement('a');
    link.href=url;link.download=name;link.rel='noopener';link.textContent=t('io.download')+name;
    const close=root.document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label',t('io.close'));
    close.addEventListener('click',()=>{panel.remove();root.URL.revokeObjectURL(url);});
    panel.append(title,link,close);(root.document.body||root.document.documentElement).appendChild(panel);
    // An explicit, retained link also works when a browser blocks an asynchronous automatic download.
    link.click();
    root.setTimeout(()=>{if(panel.isConnected)panel.remove();root.URL.revokeObjectURL(url);},600000);
    return name;
  }

  function fileDataURL(file) {
    if (typeof root.Blob !== 'function' || !(file instanceof root.Blob)) return Promise.reject(new TypeError(t('io.choose')));
    if (file.size > MAX_FILE_BYTES) return Promise.reject(new RangeError(t('io.tooLarge')));
    return new Promise((resolve, reject) => {
      if (typeof root.FileReader !== 'function') { reject(new Error(t('io.fileReader'))); return; }
      const reader = new root.FileReader();
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error(t('io.fileError')));
      reader.onerror = () => reject(new Error(t('io.retry')));
      reader.onabort = () => reject(new Error(t('io.cancelled')));
      reader.readAsDataURL(file);
    });
  }

  function decodeImage(dataUrl) {
    return new Promise((resolve, reject) => {
      let parsed;
      try { parsed = parseDataURL(dataUrl); } catch (error) { reject(error); return; }
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(parsed.mime) || !parsed.payload) { reject(new Error(t('io.embedded'))); return; }
      try {
        const bytes = dataBytes('data:;base64,' + parsed.payload.slice(0, 32));
        const signature = parsed.mime === 'image/png'
          ? [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value)
          : parsed.mime === 'image/jpeg'
            ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
            : bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70 && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80;
        if (!signature) { reject(new Error(t('io.header'))); return; }
      } catch (error) { reject(error); return; }
      if (typeof root.Image !== 'function') { reject(new Error(t('io.decodeBrowser'))); return; }
      const image = new root.Image();
      let settled = false;
      const timer = root.setTimeout(() => finish(new Error(t('io.timeout'))), 30000);
      function finish(error) {
        if (settled) return;
        settled = true;
        root.clearTimeout(timer);
        image.onload = image.onerror = null;
        if (error) { image.src = ''; reject(error); } else resolve(image);
      }
      image.onload = () => {
        const w = image.naturalWidth, h = image.naturalHeight;
        if (!w || !h || w > 16384 || h > 16384 || w * h > 64 * 1024 * 1024) finish(new Error(t('io.dimensions')));
        else finish();
      };
      image.onerror = () => finish(new Error(t('io.decode')));
      image.decoding = 'async';
      image.src = dataUrl;
    });
  }

  function canvasBlob(canvas) {
    if (!canvas || !canvas.width || !canvas.height) return Promise.reject(new Error(t('io.empty')));
    if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type: 'image/png' });
    return new Promise((resolve, reject) => {
      if (typeof canvas.toBlob !== 'function') { reject(new Error(t('io.noPng'))); return; }
      try { canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(t('io.pngError'))), 'image/png'); }
      catch (error) { reject(error); }
    });
  }

  const api = Object.freeze({ zip, dataBytes, download, fileDataURL, decodeImage, canvasBlob, safeName });
  root.FFIO = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
