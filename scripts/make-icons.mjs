/**
 * Draws the Cap Court mark and writes every icon file the app needs.
 * The mark is two nested Cs with rounded ends: the three-point line in
 * white and the key in gold. Run with: node scripts/make-icons.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const WHITE = [255, 255, 255];
const GOLD = [0xfa, 0xcc, 0x15];
const DARK = [0x0b, 0x0b, 0x0d];

// The mark is drawn on a 120 by 120 grid; these are its middle and height there.
const MARK = { cx: 66.5, cy: 60, height: 101 };

const toSegment = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

/** Distance to the edge of a C whose arms run right from a left half circle. Negative inside. */
const toC = (px, py, cx, cy, r, armEnd, halfWidth) => {
  const arc = px <= cx ? Math.abs(Math.hypot(px - cx, py - cy) - r) : Infinity;
  const top = toSegment(px, py, cx, cy - r, armEnd, cy - r);
  const bottom = toSegment(px, py, cx, cy + r, armEnd, cy + r);
  return Math.min(arc, top, bottom) - halfWidth;
};

const outerC = (x, y) => toC(x, y, 78, 60, 43, 98, 7.5);
const innerC = (x, y) => toC(x, y, 74, 60, 14, 98, 6.5);

/** Distance to the edge of the backing shape, in pixels. Negative inside. */
const backing = (shape, size) => {
  const half = size / 2;
  if (shape === 'square') return () => -1;
  if (shape === 'circle') return (x, y) => Math.hypot(x - half, y - half) - half;
  if (shape === 'rounded') {
    const r = size * 0.22;
    return (x, y) => {
      const qx = Math.abs(x - half) - (half - r);
      const qy = Math.abs(y - half) - (half - r);
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    };
  }
  return null;
};

const cover = (distance) => Math.max(0, Math.min(1, 0.5 - distance));

/** RGBA pixels of the mark at `size`, the mark `markHeight` of it tall, over `shape` or nothing. */
function draw({ size, markHeight, shape = 'none' }) {
  const scale = (size * markHeight) / MARK.height;
  const back = backing(shape, size);
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = px + 0.5;
      const y = py + 0.5;
      const u = (x - size / 2) / scale + MARK.cx;
      const v = (y - size / 2) / scale + MARK.cy;
      const white = cover(outerC(u, v) * scale);
      const gold = cover(innerC(u, v) * scale);
      const mark = Math.min(1, white + gold);
      const behind = back ? cover(back(x, y)) * (1 - mark) : 0;
      const alpha = mark + behind;
      if (alpha <= 0) continue;
      const at = (py * size + px) * 4;
      for (let c = 0; c < 3; c++) {
        pixels[at + c] = Math.round((WHITE[c] * white + GOLD[c] * gold + DARK[c] * behind) / alpha);
      }
      pixels[at + 3] = Math.round(alpha * 255);
    }
  }
  return pixels;
}

function png(size, pixels) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function write(path, options) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, png(options.size, draw(options)));
  console.log(path);
}

// What app.json points at.
write('assets/icon.png', { size: 1024, markHeight: 0.56, shape: 'square' });
write('assets/adaptive-icon.png', { size: 1024, markHeight: 0.4 });
// The launch screen on iOS: the mark alone, on the dark background app.json gives it.
write('assets/splash-icon.png', { size: 1024, markHeight: 0.26 });
write('assets/favicon.png', { size: 96, markHeight: 0.6, shape: 'rounded' });

// The Android project keeps its own copies, one per screen density.
const res = 'android/app/src/main/res';
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [name, times] of Object.entries(densities)) {
  write(`${res}/mipmap-${name}/ic_launcher.png`, { size: 48 * times, markHeight: 0.56, shape: 'rounded' });
  write(`${res}/mipmap-${name}/ic_launcher_round.png`, { size: 48 * times, markHeight: 0.5, shape: 'circle' });
  // Launchers crop this to the middle two thirds, so the mark stays well inside.
  write(`${res}/mipmap-${name}/ic_launcher_foreground.png`, { size: 108 * times, markHeight: 0.4 });
  write(`${res}/drawable-${name}/splashscreen_logo.png`, { size: 288 * times, markHeight: 0.42 });
}
