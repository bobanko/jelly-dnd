const INF = 1e9;

// Felzenszwalb-Huttenlocher 1D squared Euclidean distance transform in O(n).
function edt1d(f, d, v, z, n) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      const r = v[k];
      s = (f[q] + q * q - (f[r] + r * r)) / (2 * (q - r));
      if (s > z[k]) break;
      k--;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    const dx = q - r;
    d[q] = dx * dx + f[r];
  }
}

function edt2d(field, width, height) {
  const n = Math.max(width, height);
  const f = new Float32Array(n);
  const d = new Float32Array(n);
  const v = new Int32Array(n);
  const z = new Float32Array(n + 1);
  const out = new Float32Array(field.length);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = field[y * width + x];
    edt1d(f, d, v, z, height);
    for (let y = 0; y < height; y++) out[y * width + x] = d[y];
  }
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) f[x] = out[row + x];
    edt1d(f, d, v, z, width);
    for (let x = 0; x < width; x++) out[row + x] = Math.sqrt(d[x]);
  }
  return out;
}

export function buildNumeralSdfCell(alpha, size, spread = 8) {
  const count = size * size;
  const fOut = new Float32Array(count);
  const fIn = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const inside = alpha[i] >= 128;
    fOut[i] = inside ? 0 : INF;
    fIn[i] = inside ? INF : 0;
  }
  const distOut = edt2d(fOut, size, size);
  const distIn = edt2d(fIn, size, size);
  const sdf = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const inside = alpha[i] >= 128;
    const sd = inside ? Math.max(0, distIn[i] - 0.5) : -Math.max(0, distOut[i] - 0.5);
    const normalized = Math.max(0, Math.min(1, 0.5 + sd / (2 * spread)));
    sdf[i] = Math.round(normalized * 255);
  }
  return sdf;
}

export function createNumeralAtlas(device, { cols = 5, rows = 4, cellSize = 128 } = {}) {
  const width = cols * cellSize;
  const height = rows * cellSize;
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(cellSize, cellSize)
      : Object.assign(document.createElement('canvas'), { width: cellSize, height: cellSize });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const pixels = new Uint8Array(width * height * 4);
  const alpha = new Uint8Array(cellSize * cellSize);

  for (let index = 0; index < cols * rows; index++) {
    const value = index + 1;
    const twoDigits = value >= 10;
    ctx.clearRect(0, 0, cellSize, cellSize);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${twoDigits ? 52 : 64}px Georgia, "Times New Roman", serif`;
    const y = value === 6 || value === 9 ? cellSize * 0.46 : cellSize * 0.51;
    ctx.fillText(String(value), cellSize / 2, y);
    if (value === 6 || value === 9) {
      ctx.fillRect(cellSize / 2 - 14, cellSize * 0.72, 28, 5);
    }
    const image = ctx.getImageData(0, 0, cellSize, cellSize).data;
    for (let i = 0; i < alpha.length; i++) alpha[i] = image[i * 4 + 3];
    const sdf = buildNumeralSdfCell(alpha, cellSize);

    const col = index % cols;
    const row = Math.floor(index / cols);
    for (let py = 0; py < cellSize; py++) {
      for (let px = 0; px < cellSize; px++) {
        const dst = ((row * cellSize + py) * width + col * cellSize + px) * 4;
        const v = sdf[py * cellSize + px];
        pixels[dst] = v;
        pixels[dst + 1] = v;
        pixels[dst + 2] = v;
        pixels[dst + 3] = 255;
      }
    }
  }

  const texture = device.createTexture({
    label: 'Numeral SDF atlas',
    size: [width, height],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture }, pixels, { bytesPerRow: width * 4 }, [width, height]);
  return texture.createView();
}
