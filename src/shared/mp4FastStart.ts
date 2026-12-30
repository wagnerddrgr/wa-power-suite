interface IsoBox {
  type: string;
  start: number;
  size: number;
  headerSize: number;
}

const CONTAINER_BOXES = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf']);

function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3)
  );
}

function parseBoxes(bytes: Uint8Array, startOffset = 0, endOffset = bytes.byteLength): IsoBox[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxes: IsoBox[] = [];
  let offset = startOffset;

  while (offset + 8 <= endOffset) {
    const size32 = view.getUint32(offset, false);
    const type = readFourCC(view, offset + 4);
    let headerSize = 8;
    let size = size32;

    if (size32 === 1) {
      if (offset + 16 > endOffset) break;
      const hi = view.getUint32(offset + 8, false);
      const lo = view.getUint32(offset + 12, false);
      size = hi * 0x100000000 + lo;
      headerSize = 16;
    } else if (size32 === 0) {
      size = endOffset - offset;
    }

    if (size < headerSize || offset + size > endOffset) break;
    boxes.push({ type, start: offset, size, headerSize });
    offset += size;
  }

  return boxes;
}

function patchChunkOffsetsInPlace(
  moov: Uint8Array,
  delta: number,
  startOffset: number,
  endOffset: number
): void {
  const view = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const boxes = parseBoxes(moov, startOffset, endOffset);

  for (const box of boxes) {
    const contentStart = box.start + box.headerSize;
    const boxEnd = box.start + box.size;

    if (CONTAINER_BOXES.has(box.type)) {
      patchChunkOffsetsInPlace(moov, delta, contentStart, boxEnd);
    } else if (box.type === 'stco' && contentStart + 8 <= boxEnd) {
      const entryCount = view.getUint32(contentStart + 4, false);
      for (let i = 0; i < entryCount; i++) {
        const pos = contentStart + 8 + i * 4;
        if (pos + 4 > boxEnd) break;
        const curr = view.getUint32(pos, false);
        view.setUint32(pos, curr + delta, false);
      }
    } else if (box.type === 'co64' && contentStart + 8 <= boxEnd) {
      const entryCount = view.getUint32(contentStart + 4, false);
      for (let i = 0; i < entryCount; i++) {
        const pos = contentStart + 8 + i * 8;
        if (pos + 8 > boxEnd) break;
        const curr = view.getBigUint64(pos, false);
        view.setBigUint64(pos, curr + BigInt(delta), false);
      }
    }
  }
}

/**
 * Moves the MP4 `moov` atom before the first `mdat` atom and shifts all
 * `stco`/`co64` chunk offsets by `+moov.byteLength` so players like WhatsApp
 * can preview and stream the file immediately without full download.
 */
export function ensureMp4FastStart(input: Uint8Array): Uint8Array {
  if (input.byteLength < 16) return input;
  const boxes = parseBoxes(input);
  if (boxes.length === 0 || boxes[0].type !== 'ftyp') return input;

  // Fragmented MP4s (moof boxes) already place moov before fragments
  if (boxes.some((b) => b.type === 'moof')) return input;

  const moovIdx = boxes.findIndex((b) => b.type === 'moov');
  const mdatIdx = boxes.findIndex((b) => b.type === 'mdat');
  if (moovIdx === -1 || mdatIdx === -1 || moovIdx < mdatIdx) {
    return input;
  }

  const moovBox = boxes[moovIdx];
  const moovClone = new Uint8Array(moovBox.size);
  moovClone.set(input.subarray(moovBox.start, moovBox.start + moovBox.size));

  // Shift every chunk offset inside moov by the inserted moov size
  patchChunkOffsetsInPlace(moovClone, moovClone.byteLength, moovBox.headerSize, moovClone.byteLength);

  const output = new Uint8Array(input.byteLength);
  let writePos = 0;

  // 1) Copy boxes before first mdat (ftyp, free, etc.)
  for (let i = 0; i < mdatIdx; i++) {
    if (i === moovIdx) continue;
    const b = boxes[i];
    output.set(input.subarray(b.start, b.start + b.size), writePos);
    writePos += b.size;
  }

  // 2) Insert patched moov right before first mdat
  output.set(moovClone, writePos);
  writePos += moovClone.byteLength;

  // 3) Copy remaining boxes (from first mdat onward, skipping old moov)
  for (let i = mdatIdx; i < boxes.length; i++) {
    if (i === moovIdx) continue;
    const b = boxes[i];
    output.set(input.subarray(b.start, b.start + b.size), writePos);
    writePos += b.size;
  }

  // Preserve any trailing bytes past the last parsed box (defensive)
  const lastBox = boxes[boxes.length - 1];
  const parsedEnd = lastBox.start + lastBox.size;
  if (parsedEnd < input.byteLength && writePos < output.byteLength) {
    output.set(input.subarray(parsedEnd), writePos);
  }

  return output;
}

export function pickCallRecordingExtension(
  mime: string,
  kind: 'audio' | 'video'
): 'mp4' | 'mp3' | 'm4a' | 'ogg' | 'webm' {
  const m = String(mime || '').toLowerCase();
  if (m.includes('mpeg') || m.includes('mp3')) {
    return 'mp3';
  }
  if (m.includes('mp4')) {
    return kind === 'video' ? 'mp4' : 'm4a';
  }
  if (m.includes('ogg')) {
    return 'ogg';
  }
  return 'webm';
}
