import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve(process.cwd(), 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

// CRC32 lookup table
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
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
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function setPixel(buf, size, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  const idx = (y * size + x) * 4;
  const sa = a / 255;
  const da = buf[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * sa + buf[idx] * da * (1 - sa)) / outA);
  buf[idx + 1] = Math.round((g * sa + buf[idx + 1] * da * (1 - sa)) / outA);
  buf[idx + 2] = Math.round((b * sa + buf[idx + 2] * da * (1 - sa)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const pad = size * 0.06;
  const rCorner = size * 0.24;

  // Rounded square background with WhatsApp emerald gradient
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = x + 0.5;
      const cy = y + 0.5;
      const minX = pad + rCorner;
      const maxX = size - pad - rCorner;
      const minY = pad + rCorner;
      const maxY = size - pad - rCorner;
      const dx = Math.max(minX - cx, 0, cx - maxX);
      const dy = Math.max(minY - cy, 0, cy - maxY);
      const dist = Math.hypot(dx, dy);
      if (dist <= rCorner + 0.5) {
        const aa = Math.max(0, Math.min(1, rCorner + 0.5 - dist));
        const t = (x + y) / (2 * size);
        const r = Math.round(0 + t * 2);
        const g = Math.round(188 - t * 62);
        const b = Math.round(145 - t * 44);
        setPixel(buf, size, x, y, r, g, b, Math.round(aa * 255));
      }
    }
  }

  // Stylized shield outline + inner lightning bolt (white)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size; // 0..1
      const ny = (y + 0.5) / size; // 0..1

      // Shield outer shape
      const sx = Math.abs(nx - 0.5);
      let inShield = false;
      if (ny >= 0.2 && ny <= 0.8) {
        const topWidth = 0.28;
        if (ny <= 0.5) {
          inShield = sx <= topWidth;
        } else {
          const p = (ny - 0.5) / 0.3;
          inShield = sx <= topWidth * Math.cos(p * Math.PI * 0.48);
        }
      }
      if (inShield) {
        const innerDist =
          ny <= 0.5
            ? Math.min(0.28 - sx, ny - 0.2)
            : Math.min(0.28 * Math.cos(((ny - 0.5) / 0.3) * Math.PI * 0.48) - sx, 0.8 - ny);
        if (innerDist >= 0 && innerDist <= 0.055) {
          setPixel(buf, size, x, y, 255, 255, 255, 245);
        } else {
          // Subtle inner glow
          setPixel(buf, size, x, y, 255, 255, 255, 26);
        }
      }

      // Simple lightning bolt inside shield
      const inTopBolt =
        ny >= 0.32 &&
        ny <= 0.52 &&
        nx >= 0.49 - (ny - 0.32) * 0.45 &&
        nx <= 0.56 - (ny - 0.32) * 0.22;
      const inBotBolt =
        ny >= 0.48 &&
        ny <= 0.69 &&
        nx >= 0.45 + (ny - 0.48) * 0.05 &&
        nx <= 0.59 - (ny - 0.48) * 0.45;
      if (inTopBolt || inBotBolt) {
        setPixel(buf, size, x, y, 217, 253, 211, 255);
      }
    }
  }

  return encodePng(size, size, buf);
}

for (const size of [16, 32, 48, 128]) {
  const png = renderIcon(size);
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png);
}
console.log('Generated icons in', outDir);
