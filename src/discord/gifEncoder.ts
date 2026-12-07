/**
 * ゼロ依存の GIF89a ループアニメーションエンコーダ（ドット絵向け・最大256色パレット）
 */

export interface GifFrameInput {
  rgba: Uint8Array;
  delayCs: number; // 1/100秒単位（例: 32 = 320ms）
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): Buffer {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const maxTableSize = 4096;

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  const dict = new Map<number, number>();

  const outBytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emitCode = (code: number): void => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      outBytes.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  const resetDict = (): void => {
    dict.clear();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  emitCode(clearCode);

  if (indices.length === 0) {
    emitCode(eoiCode);
    if (bitCount > 0) outBytes.push(bitBuf & 0xff);
    return packSubBlocks(outBytes, minCodeSize);
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
    } else {
      emitCode(prefix);
      if (nextCode < maxTableSize) {
        dict.set(key, nextCode);
        nextCode += 1;
        if (nextCode > 1 << codeSize && codeSize < 12) {
          codeSize += 1;
        }
      } else {
        emitCode(clearCode);
        resetDict();
      }
      prefix = k;
    }
  }

  emitCode(prefix);
  emitCode(eoiCode);
  if (bitCount > 0) {
    outBytes.push(bitBuf & 0xff);
  }

  return packSubBlocks(outBytes, minCodeSize);
}

function packSubBlocks(data: number[], minCodeSize: number): Buffer {
  const chunks: Buffer[] = [Buffer.from([minCodeSize])];
  for (let i = 0; i < data.length; i += 255) {
    const slice = data.slice(i, Math.min(i + 255, data.length));
    chunks.push(Buffer.from([slice.length]), Buffer.from(slice));
  }
  chunks.push(Buffer.from([0])); // block terminator
  return Buffer.concat(chunks);
}

function buildPaletteAndIndices(
  frames: GifFrameInput[],
  width: number,
  height: number,
): { palette: Buffer; indexedFrames: Uint8Array[] } {
  const colorToIndex = new Map<number, number>();
  const paletteRgb: Array<[number, number, number]> = [];

  const getOrAddColor = (r: number, g: number, b: number): number => {
    const key = (r << 16) | (g << 8) | b;
    const existing = colorToIndex.get(key);
    if (existing !== undefined) return existing;

    if (paletteRgb.length < 256) {
      const idx = paletteRgb.length;
      paletteRgb.push([r, g, b]);
      colorToIndex.set(key, idx);
      return idx;
    }

    // 256色超過時は最も近い色へフォールバック
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < paletteRgb.length; i++) {
      const [pr, pg, pb] = paletteRgb[i];
      const dr = r - pr;
      const dg = g - pg;
      const db = b - pb;
      const dist = dr * dr + dg * dg + db * db;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    colorToIndex.set(key, bestIdx);
    return bestIdx;
  };

  const pixelCount = width * height;
  const indexedFrames: Uint8Array[] = [];

  for (const frame of frames) {
    const indices = new Uint8Array(pixelCount);
    const rgba = frame.rgba;
    for (let i = 0; i < pixelCount; i++) {
      const off = i * 4;
      indices[i] = getOrAddColor(rgba[off], rgba[off + 1], rgba[off + 2]);
    }
    indexedFrames.push(indices);
  }

  // 256色固定グローバルカラーテーブル（768バイト）
  const palette = Buffer.alloc(256 * 3, 0);
  for (let i = 0; i < paletteRgb.length; i++) {
    const [r, g, b] = paletteRgb[i];
    palette[i * 3] = r;
    palette[i * 3 + 1] = g;
    palette[i * 3 + 2] = b;
  }

  return { palette, indexedFrames };
}

export function encodeAnimatedGif(
  width: number,
  height: number,
  frames: GifFrameInput[],
): Buffer {
  const { palette, indexedFrames } = buildPaletteAndIndices(
    frames,
    width,
    height,
  );

  // Header (6 bytes)
  const header = Buffer.from("GIF89a", "ascii");

  // Logical Screen Descriptor (7 bytes)
  // packed = 0xF7 (GCT flag=1, color res=7, sort=0, size=7 => 2^(7+1)=256 colors)
  const lsd = Buffer.alloc(7);
  lsd.writeUInt16LE(width, 0);
  lsd.writeUInt16LE(height, 2);
  lsd[4] = 0xf7;
  lsd[5] = 0;
  lsd[6] = 0;

  // NETSCAPE2.0 Application Extension (無限ループ)
  const netscapeExt = Buffer.from([
    0x21, 0xff, 0x0b,
    0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
    0x03, 0x01, 0x00, 0x00, 0x00,
  ]);

  const parts: Buffer[] = [header, lsd, palette, netscapeExt];

  for (let i = 0; i < frames.length; i++) {
    const delay = Math.max(2, Math.min(65535, Math.round(frames[i].delayCs)));
    // Graphic Control Extension (8 bytes)
    const gce = Buffer.alloc(8);
    gce[0] = 0x21;
    gce[1] = 0xf9;
    gce[2] = 0x04;
    gce[3] = 0x04; // disposal method 1 (do not dispose)
    gce.writeUInt16LE(delay, 4);
    gce[6] = 0x00;
    gce[7] = 0x00;

    // Image Descriptor (10 bytes)
    const imgDesc = Buffer.alloc(10);
    imgDesc[0] = 0x2c;
    imgDesc.writeUInt16LE(0, 1);
    imgDesc.writeUInt16LE(0, 3);
    imgDesc.writeUInt16LE(width, 5);
    imgDesc.writeUInt16LE(height, 7);
    imgDesc[9] = 0x00;

    const lzwData = lzwEncode(indexedFrames[i], 8);
    parts.push(gce, imgDesc, lzwData);
  }

  parts.push(Buffer.from([0x3b])); // GIF Trailer
  return Buffer.concat(parts);
}
