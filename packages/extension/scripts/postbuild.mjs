import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
const iconsDir = path.join(distDir, 'icons');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Generate a crisp CacheWala lightning/cube badge PNG using pure Node zlib.
 */
function generateIconPng(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.45;

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < size; x += 1) {
      const px = rowStart + 1 + x * 4;
      const dx = Math.abs(x + 0.5 - cx);
      const dy = Math.abs(y + 0.5 - cy);
      // Rounded square mask
      const corner = radius * 0.65;
      const inBox =
        dx <= radius &&
        dy <= radius &&
        (dx <= corner || dy <= corner || Math.hypot(dx - corner, dy - corner) <= radius - corner);

      if (!inBox) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      // Normalized coords [-1, 1]
      const nx = (x + 0.5 - cx) / radius;
      const ny = (y + 0.5 - cy) / radius;

      // Subtle gradient background (#0f172a -> #4f46e5)
      const t = (nx + ny + 2) / 4;
      let r = Math.round(15 + t * 55);
      let g = Math.round(23 + t * 48);
      let b = Math.round(42 + t * 185);

      // Stylized "C" / cache bolt glyph in bright cyan/amber
      const dist = Math.hypot(nx, ny);
      const isRing = dist >= 0.34 && dist <= 0.62 && !(nx > 0.15 && Math.abs(ny) < 0.28);
      const isBolt = Math.abs(nx * 1.4 + ny * 0.7) < 0.15 && Math.abs(ny) < 0.48;

      if (isBolt) {
        r = 251;
        g = 191;
        b = 36;
      } else if (isRing) {
        r = 56;
        g = 189;
        b = 248;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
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

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

fs.mkdirSync(iconsDir, { recursive: true });
for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(iconsDir, `icon${size}.png`), generateIconPng(size));
}
console.log('Generated CacheWala MV3 icons in dist/icons/');
