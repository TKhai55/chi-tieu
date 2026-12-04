// Draws the app icon as PNGs with no dependencies (Node's zlib only).
// Usage: node scripts/generate-icons.mjs
// Shapes are signed-distance fields in a 0–1 square, anti-aliased per pixel.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const FROM = [0x0e, 0x9f, 0x74]; // accent green
const TO = [0x0b, 0x7f, 0xbf]; // accent blue

function roundedRect(x, y, [x0, y0, x1, y1], r) {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hx = (x1 - x0) / 2 - r;
  const hy = (y1 - y0) / 2 - r;
  const dx = Math.abs(x - cx) - hx;
  const dy = Math.abs(y - cy) - hy;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function circle(x, y, cx, cy, r) {
  return Math.hypot(x - cx, y - cy) - r;
}

/** Returns [r, g, b] for a point; `scale` shrinks the artwork for maskable safe zones. */
function shade(x, y, scale) {
  const t = (x + y) / 2;
  let color = FROM.map((c, i) => c + (TO[i] - c) * t);
  const u = (x - 0.5) / scale + 0.5;
  const v = (y - 0.5) / scale + 0.5;
  const px = 1 / (SIZE * scale);
  const cover = (d) => Math.min(Math.max(0.5 - d / px, 0), 1);
  const blend = (rgb, a) => {
    color = color.map((c, i) => c + (rgb[i] - c) * a);
  };

  // A card peeking out of the wallet, then the wallet body, then the clasp.
  blend([255, 255, 255], 0.55 * cover(roundedRect(u, v, [0.27, 0.22, 0.71, 0.4], 0.05)));
  blend([255, 255, 255], cover(roundedRect(u, v, [0.18, 0.32, 0.82, 0.76], 0.09)));
  const flap = roundedRect(u, v, [0.56, 0.45, 0.88, 0.63], 0.06);
  blend(TO, 0.18 * cover(flap));
  blend(FROM, cover(circle(u, v, 0.67, 0.54, 0.035)));
  return color;
}

let SIZE = 0;

function png(size, scale) {
  SIZE = size;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b] = shade((x + 0.5) / size, (y + 0.5) / size, scale);
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = Math.round(r);
      raw[o + 1] = Math.round(g);
      raw[o + 2] = Math.round(b);
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const outputs = [
  ['public/apple-touch-icon.png', 180, 1],
  ['public/icon-192.png', 192, 1],
  ['public/icon-512.png', 512, 1],
  // Android may crop maskable icons to a circle: keep the artwork inside the inner 80%.
  ['public/icon-maskable-512.png', 512, 0.8],
];
for (const [path, size, scale] of outputs) {
  writeFileSync(path, png(size, scale));
  console.log(`wrote ${path}`);
}
