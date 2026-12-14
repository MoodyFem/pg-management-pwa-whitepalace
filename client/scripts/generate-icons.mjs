import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const publicDir = path.resolve(process.cwd(), 'public');
fs.mkdirSync(publicDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createSolidBadgePng(size) {
  const rowSize = 1 + size * 4;
  const raw = Buffer.alloc(rowSize * size);

  const cx = size / 2;
  const cy = size / 2;
  const pad = Math.floor(size * 0.16);
  const stroke = Math.max(4, Math.floor(size * 0.08));

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * rowSize;
    raw[rowStart] = 0;
    for (let x = 0; x < size; x += 1) {
      const idx = rowStart + 1 + x * 4;
      // Slate-indigo gradient background (#0f766e -> #115e59)
      let r = 15;
      let g = 118;
      let b = 110;
      const a = 255;

      // Subtle inner house/building glyph in crisp white
      const inRoof =
        y >= pad &&
        y <= cy - stroke / 2 &&
        Math.abs(x - cx) <= ((y - pad) * (size * 0.34)) / (cy - pad);
      const inRoofHollow =
        y >= pad + stroke * 1.4 &&
        y <= cy - stroke / 2 &&
        Math.abs(x - cx) <= ((y - (pad + stroke * 1.4)) * (size * 0.25)) / (cy - pad);

      const inBody =
        y > cy - stroke / 2 &&
        y <= size - pad &&
        x >= cx - size * 0.24 &&
        x <= cx + size * 0.24;
      const inDoor =
        y >= cy + size * 0.1 &&
        y <= size - pad &&
        x >= cx - size * 0.08 &&
        x <= cx + size * 0.08;

      if ((inRoof && !inRoofHollow) || (inBody && !inDoor)) {
        r = 255;
        g = 255;
        b = 255;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

fs.writeFileSync(path.join(publicDir, 'icon-192.png'), createSolidBadgePng(192));
fs.writeFileSync(path.join(publicDir, 'icon-512.png'), createSolidBadgePng(512));