import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const outDir = path.resolve(process.cwd(), "src-tauri", "icons");
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter none
    rgba.copy(raw, rowOff + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function buildIco(entries) {
  // Embed PNG images directly inside ICO (modern Vista+ supported everywhere)
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = icon
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;
  for (const e of entries) {
    const d = Buffer.alloc(16);
    d[0] = e.size >= 256 ? 0 : e.size;
    d[1] = e.size >= 256 ? 0 : e.size;
    d[2] = 0;
    d[3] = 0;
    d.writeUInt16LE(1, 4); // planes
    d.writeUInt16LE(32, 6); // bpp
    d.writeUInt32LE(e.png.length, 8);
    d.writeUInt32LE(offset, 12);
    dirEntries.push(d);
    offset += e.png.length;
  }
  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

function sdfRoundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function blendOver(dst, r, g, b, a, idx) {
  const sa = clamp01(a);
  const da = dst[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0.0001) return;
  const outR = (r * sa + dst[idx] * da * (1 - sa)) / outA;
  const outG = (g * sa + dst[idx + 1] * da * (1 - sa)) / outA;
  const outB = (b * sa + dst[idx + 2] * da * (1 - sa)) / outA;
  dst[idx] = Math.round(outR);
  dst[idx + 1] = Math.round(outG);
  dst[idx + 2] = Math.round(outB);
  dst[idx + 3] = Math.round(outA * 255);
}

function renderTackIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 1.35 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const idx = (y * size + x) * 4;

      // Outer rounded squircle badge
      const dBg = sdfRoundedRect(u, v, 0.5, 0.5, 0.44, 0.44, 0.19);
      const bgAlpha = clamp01(0.5 - dBg / aa);
      if (bgAlpha > 0) {
        const t = clamp01((u + v) * 0.55 - 0.05);
        const r = lerp(24, 37, t);
        const g = lerp(42, 99, t);
        const b = lerp(94, 235, t);
        // Subtle top gloss
        const gloss = Math.max(0, 1 - v * 2.2) * 0.18;
        blendOver(
          buf,
          lerp(r, 120, gloss),
          lerp(g, 190, gloss),
          lerp(b, 255, gloss),
          bgAlpha,
          idx
        );
      }

      // Subtle inner rim highlight
      const rim = clamp01(1 - Math.abs(dBg + 0.012) / (0.018 + aa));
      if (rim > 0 && dBg < 0.01) {
        blendOver(buf, 180, 215, 255, rim * 0.35 * bgAlpha, idx);
      }

      // Viewfinder corner brackets (white crisp frame)
      const frame = sdfRoundedRect(u, v, 0.5, 0.5, 0.29, 0.29, 0.05);
      const strokeW = 0.048;
      const inGapX = Math.abs(u - 0.5) < 0.105;
      const inGapY = Math.abs(v - 0.5) < 0.105;
      const onBracket = !(inGapX || inGapY);
      if (onBracket) {
        const dLine = Math.abs(frame) - strokeW * 0.5;
        const aLine = clamp01(0.5 - dLine / aa);
        if (aLine > 0) {
          blendOver(buf, 248, 251, 255, aLine * 0.96, idx);
        }
      }

      // Center precision pushpin / reticle dot with amber-orange accent
      const distCenter = Math.hypot(u - 0.5, v - 0.5);
      const outerRing = Math.abs(distCenter - 0.125) - 0.022;
      const ringAlpha = clamp01(0.5 - outerRing / aa);
      if (ringAlpha > 0) {
        blendOver(buf, 56, 189, 248, ringAlpha * 0.95, idx);
      }
      const pinDot = distCenter - 0.072;
      const dotAlpha = clamp01(0.5 - pinDot / aa);
      if (dotAlpha > 0) {
        blendOver(buf, 255, 198, 72, dotAlpha, idx);
      }
      // Specular dot inside tack head
      const spec = Math.hypot(u - 0.478, v - 0.478) - 0.022;
      const specAlpha = clamp01(0.5 - spec / aa);
      if (specAlpha > 0) {
        blendOver(buf, 255, 255, 255, specAlpha * 0.85, idx);
      }
    }
  }
  return encodePng(size, size, buf);
}

const sizes = [
  { name: "32x32.png", size: 32 },
  { name: "128x128.png", size: 128 },
  { name: "128x128@2x.png", size: 256 },
  { name: "icon.png", size: 512 },
];

for (const s of sizes) {
  const png = renderTackIcon(s.size);
  fs.writeFileSync(path.join(outDir, s.name), png);
}

const icoEntries = [16, 32, 48, 256].map((size) => ({
  size,
  png: renderTackIcon(size),
}));
fs.writeFileSync(path.join(outDir, "icon.ico"), buildIco(icoEntries));

console.log(`Generated Tack icons in ${outDir}`);
