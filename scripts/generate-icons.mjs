import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const iconsDir = resolve(__dirname, '../public/icons');
mkdirSync(iconsDir, { recursive: true });

// CRC32 lookup table for PNG chunk encoding
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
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

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0 (None)
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Signed Distance Functions in 128x128 coordinate space
function sdRoundedBox(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - (halfW - r);
  const qy = Math.abs(py - cy) - (halfH - r);
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inDist = Math.min(Math.max(qx, qy), 0);
  return outDist + inDist - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

// Signed distance to a convex triangle (clockwise/counter-clockwise agnostic)
function sdTriangle(px, py, x0, y0, x1, y1, x2, y2) {
  const d0 = sdSegment(px, py, x0, y0, x1, y1);
  const d1 = sdSegment(px, py, x1, y1, x2, y2);
  const d2 = sdSegment(px, py, x2, y2, x0, y0);
  const minDist = Math.min(d0, d1, d2);

  const c0 = (x1 - x0) * (py - y0) - (y1 - y0) * (px - x0);
  const c1 = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
  const c2 = (x0 - x2) * (py - y2) - (y0 - y2) * (px - x2);
  const inside = (c0 >= 0 && c1 >= 0 && c2 >= 0) || (c0 <= 0 && c1 <= 0 && c2 <= 0);
  return inside ? -minDist : minDist;
}

function blendPremul(dst, srcR, srcG, srcB, srcA) {
  if (srcA <= 0) return;
  const invA = 1 - srcA;
  dst.r = srcR * srcA + dst.r * invA;
  dst.g = srcG * srcA + dst.g * invA;
  dst.b = srcB * srcA + dst.b * invA;
  dst.a = srcA + dst.a * invA;
}

function smoothCoverage(sd, pixelScale) {
  // Tight sub-pixel feather combined with 8x8 MSAA keeps grid-aligned edges razor-sharp
  const aa = 0.18 * pixelScale;
  return Math.max(0, Math.min(1, 0.5 - sd / (2 * aa)));
}

/**
 * Evaluates the colour at normalized 128x128 space coordinates (x, y)
 * with pixel-grid-aligned coordinates per target size.
 */
function sampleIcon128(x, y, size) {
  const pixelScale = 128 / size;
  const out = { r: 0, g: 0, b: 0, a: 0 };

  // Align chassis outer edge to exact pixel boundary:
  // 16x16 -> full 16x16 (half=64 in 128-space) so toolbar icon has maximum presence and zero outer blur
  // 32, 48, 128 -> half=56 (8px margin at 128, 3px at 48, 2px at 32)
  const chassisHalf = size <= 16 ? 64 : 56;
  const chassisRadius = size <= 16 ? 24 : 26;
  const sdChassis = sdRoundedBox(x, y, 64, 64, chassisHalf, chassisHalf, chassisRadius);

  const covChassis = smoothCoverage(sdChassis, pixelScale);
  if (covChassis <= 0) return out;

  // 1. Carbon Squircle Chassis (#181818 top -> #0f0f0f mid -> #0b0b0b bottom)
  const tY = Math.max(0, Math.min(1, (y - (64 - chassisHalf)) / (chassisHalf * 2)));
  const bgR = 24 - tY * 13;
  const bgG = 24 - tY * 13;
  const bgB = 24 - tY * 13;
  blendPremul(out, bgR, bgG, bgB, covChassis);

  // Crisp 1px structural border (#2e2e2e with #444444 top rim light)
  const borderThickness = 1.0 * pixelScale;
  const sdInner = sdChassis + borderThickness;
  const covInner = smoothCoverage(sdInner, pixelScale);
  const borderCov = Math.max(0, covChassis - covInner);
  if (borderCov > 0) {
    const rimHighlight = Math.max(0, 1 - tY * 1.35);
    const bVal = 46 + rimHighlight * 24;
    blendPremul(out, bVal, bVal, bVal, borderCov);
  }

  // 2. Dual-Lane Horizon Bar (grid-snapped for 16x16 vs 32/48/128)
  // At 16x16: rows 12..14 (y = 96..112, center = 104, halfH = 8 => exact 2px tall bar!)
  const barY = size <= 16 ? 104 : 96;
  const barHalfH = size <= 16 ? 8 : 5.5;
  const barLeft = size <= 16 ? 16 : 28;
  const barRight = size <= 16 ? 112 : 100;

  if (size >= 32) {
    const sdTrack = sdRoundedBox(
      x,
      y,
      64,
      barY,
      (barRight - barLeft) / 2 + 3,
      barHalfH + 2.5,
      barHalfH + 2.5
    );
    const covTrack = smoothCoverage(sdTrack, pixelScale);
    if (covTrack > 0) {
      blendPremul(out, 9, 9, 9, covTrack);
    }
  }

  const gapHalf = size <= 16 ? 4 : 2.5;
  const splitX = size <= 16 ? 72 : 68;
  const segRadius = size <= 16 ? 4 : 4.5;

  // Left segment: Sage Emerald (#22c55e -> rgb(34, 197, 94))
  const leftCx = (barLeft + (splitX - gapHalf)) / 2;
  const leftHalfW = (splitX - gapHalf - barLeft) / 2;
  const sdLeftSeg = sdRoundedBox(x, y, leftCx, barY, leftHalfW, barHalfH, segRadius);
  const covLeftSeg = smoothCoverage(sdLeftSeg, pixelScale);
  if (covLeftSeg > 0) {
    blendPremul(out, 34, 197, 94, covLeftSeg);
  }

  // Right segment: Muted Lilac (#c084fc -> rgb(192, 132, 252))
  const rightCx = (splitX + gapHalf + barRight) / 2;
  const rightHalfW = (barRight - (splitX + gapHalf)) / 2;
  const sdRightSeg = sdRoundedBox(x, y, rightCx, barY, rightHalfW, barHalfH, segRadius);
  const covRightSeg = smoothCoverage(sdRightSeg, pixelScale);
  if (covRightSeg > 0) {
    blendPremul(out, 192, 132, 252, covRightSeg);
  }

  // 4. Central Crimson Delta-Play Prism (#cc0000 base + #e50914 upper bevel)
  const triX0 = size <= 16 ? 36 : 42;
  const triY0 = size <= 16 ? 20 : 26;
  const triX1 = size <= 16 ? 36 : 42;
  const triY1 = size <= 16 ? 76 : 76;
  const triX2 = size <= 16 ? 96 : 92;
  const triY2 = size <= 16 ? 48 : 51;
  const triRadius = size <= 16 ? 2.5 : 4.0;

  const sdPlay = sdTriangle(x, y, triX0, triY0, triX1, triY1, triX2, triY2) - triRadius;
  let covPlay = smoothCoverage(sdPlay, pixelScale);

  // Subtract clean Delta chevron notch from the left edge of the play prism (for >= 32px)
  if (size >= 32 && covPlay > 0) {
    const sdNotch = sdTriangle(x, y, triX0 - 6, 37, triX0 - 6, 65, 57, 51) - 1.0;
    const covNotch = smoothCoverage(sdNotch, pixelScale);
    covPlay = Math.max(0, covPlay * (1 - covNotch));
  }

  if (covPlay > 0) {
    const facetT = Math.max(0, Math.min(1, (triY2 - y) / (0.8 * pixelScale) + 0.5));
    // Upper facet: #e50914 (229, 9, 20), Lower facet: #cc0000 (204, 0, 0)
    const redR = 204 + facetT * 25;
    const redG = facetT * 9;
    const redB = facetT * 20;
    blendPremul(out, redR, redG, redB, covPlay);
  }

  return out;
}

function renderIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const grid = 8; // 8x8 supersampling (64 samples/pixel)
  const step = 1 / grid;
  const scale = 128 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (let sy = 0; sy < grid; sy++) {
        const y128 = (py + (sy + 0.5) * step) * scale;
        for (let sx = 0; sx < grid; sx++) {
          const x128 = (px + (sx + 0.5) * step) * scale;
          const s = sampleIcon128(x128, y128, size);
          sumR += s.r;
          sumG += s.g;
          sumB += s.b;
          sumA += s.a;
        }
      }

      const totalSamples = grid * grid;
      const a = sumA / totalSamples;
      const idx = (py * size + px) * 4;
      if (a > 0.001) {
        rgba[idx] = Math.round(Math.max(0, Math.min(255, sumR / totalSamples / a)));
        rgba[idx + 1] = Math.round(Math.max(0, Math.min(255, sumG / totalSamples / a)));
        rgba[idx + 2] = Math.round(Math.max(0, Math.min(255, sumB / totalSamples / a)));
        rgba[idx + 3] = Math.round(Math.max(0, Math.min(255, a * 255)));
      }
    }
  }

  return encodePng(size, size, rgba);
}

const sizes = [16, 32, 48, 128];
for (const size of sizes) {
  const pngBuf = renderIconPng(size);
  const outPath = resolve(iconsDir, `icon-${size}.png`);
  writeFileSync(outPath, pngBuf);
  console.log(`Generated ${outPath} (${size}x${size}px, ${pngBuf.length} bytes)`);
}

// Write the scalable SVG master in public/icons/icon.svg
const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" fill="none">
  <defs>
    <linearGradient id="dt-chassis" x1="64" y1="8" x2="64" y2="120" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#181818"/>
      <stop offset="100%" stop-color="#0b0b0b"/>
    </linearGradient>
    <linearGradient id="dt-border" x1="64" y1="8" x2="64" y2="120" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#464646"/>
      <stop offset="100%" stop-color="#2e2e2e"/>
    </linearGradient>
    <mask id="dt-delta-mask">
      <path d="M38 26 C38 21.6 42.8 19.1 46.6 21.4 L93.2 47.4 C97 49.5 97 54.5 93.2 56.6 L46.6 80.6 C42.8 82.9 38 80.4 38 76 Z" fill="#ffffff"/>
      <polygon points="35,36 58,51 35,66" fill="#000000"/>
    </mask>
  </defs>

  <!-- Carbon Squircle Chassis -->
  <rect x="8.5" y="8.5" width="111" height="111" rx="25.5" fill="url(#dt-chassis)" stroke="url(#dt-border)" stroke-width="1"/>

  <!-- Sunken Horizon Bar Track -->
  <rect x="25" y="88" width="78" height="16" rx="8" fill="#090909"/>

  <!-- Dual-Lane Horizon Segments (Useful Emerald + Fun Lilac) -->
  <rect x="28" y="90.5" width="37.5" height="11" rx="4.5" fill="#22c55e"/>
  <rect x="70.5" y="90.5" width="29.5" height="11" rx="4.5" fill="#c084fc"/>

  <!-- Faceted Crimson Delta-Play Prism -->
  <g mask="url(#dt-delta-mask)">
    <rect x="36" y="18" width="64" height="33" fill="#e50914"/>
    <rect x="36" y="51" width="64" height="33" fill="#cc0000"/>
  </g>
</svg>
`;

const svgPath = resolve(iconsDir, 'icon.svg');
writeFileSync(svgPath, svgContent, 'utf-8');
console.log(`Generated ${svgPath}`);
