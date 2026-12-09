import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";

const SIZES = [16, 32, 48, 128];
const OUT_DIR = resolve(import.meta.dirname, "../public/icons");

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([length, typeBytes, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Signed distance to a smooth map-pin silhouette (circle head + tangent cone to rounded tip),
 * centered horizontally at x = 0 and optically centered vertically inside the badge.
 */
function isInsidePinMark(nx, ny) {
  const headY = -0.14;
  const headR = 0.44;
  const holeR = 0.19;
  const tipCenterY = 0.62;
  const tipR = 0.04;

  // Center cutout hole of the pin / "O"
  const distToHead = Math.hypot(nx, ny - headY);
  if (distToHead < holeR) {
    return false;
  }

  // Circular head or rounded bottom tip
  if (distToHead <= headR || Math.hypot(nx, ny - tipCenterY) <= tipR) {
    return true;
  }

  // Exact external tangent trapezoid connecting (0, headY, headR) and (0, tipCenterY, tipR)
  const d = tipCenterY - headY;
  const sinAlpha = (headR - tipR) / d;
  const cosAlpha = Math.sqrt(1 - sinAlpha * sinAlpha);
  const topY = headY + headR * sinAlpha;
  const topX = headR * cosAlpha;
  const botY = tipCenterY + tipR * sinAlpha;
  const botX = tipR * cosAlpha;

  if (ny >= topY && ny <= botY) {
    const t = (ny - topY) / (botY - topY);
    const halfWidth = topX + (botX - topX) * t;
    return Math.abs(nx) <= halfWidth;
  }

  return false;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 8;
  const invSamples = 1 / (samples * samples);

  const bgR = 0xe6;
  const bgG = 0x00;
  const bgB = 0x23;

  // Keep consistent margin so 16px and 32px toolbar icons look crisp and centered
  const outerRadius = 0.94;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          // Exact pixel-centered coordinates in [-1, 1], perfectly symmetric around 0
          const nx = ((x + (sx + 0.5) / samples) / size) * 2 - 1;
          const ny = ((y + (sy + 0.5) / samples) / size) * 2 - 1;
          const dist = Math.hypot(nx, ny);

          if (dist <= outerRadius) {
            if (isInsidePinMark(nx, ny)) {
              rAcc += 255;
              gAcc += 255;
              bAcc += 255;
              aAcc += 255;
            } else {
              rAcc += bgR;
              gAcc += bgG;
              bAcc += bgB;
              aAcc += 255;
            }
          }
        }
      }

      const idx = (y * size + x) * 4;
      const alpha = aAcc * invSamples;
      if (alpha > 0) {
        const weight = alpha / 255;
        rgba[idx] = Math.round(clamp((rAcc * invSamples) / weight, 0, 255));
        rgba[idx + 1] = Math.round(clamp((gAcc * invSamples) / weight, 0, 255));
        rgba[idx + 2] = Math.round(clamp((bAcc * invSamples) / weight, 0, 255));
        rgba[idx + 3] = Math.round(clamp(alpha, 0, 255));
      }
    }
  }

  return encodePng(size, size, rgba);
}

mkdirSync(OUT_DIR, { recursive: true });

for (const size of SIZES) {
  const png = renderIcon(size);
  const outPath = resolve(OUT_DIR, `icon-${size}.png`);
  writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${png.length} bytes)`);
}
