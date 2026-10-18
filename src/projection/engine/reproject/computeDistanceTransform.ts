const FAR = 1e20;

// Exact 1D squared distance transform of f (Felzenszwalb and Huttenlocher). Writes into d.
function transformLine(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q += 1) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) {
      k -= 1;
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    }
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1]! < q) k += 1;
    d[q] = (q - v[k]!) * (q - v[k]!) + f[v[k]!]!;
  }
}

// R15, R44: exact Euclidean distance in pixels from every pixel to the nearest invalid pixel (valid = 0).
// Invalid pixels get 0. With no invalid pixel the distances are huge (about 1e10), never NaN.
export function computeDistanceTransform(valid: Uint8Array, width: number, height: number): Float32Array {
  const longest = Math.max(width, height);
  const line = new Float64Array(longest);
  const result = new Float64Array(longest);
  const hull = new Int32Array(longest);
  const bounds = new Float64Array(longest + 1);
  const squared = new Float64Array(width * height);
  for (let i = 0; i < squared.length; i += 1) squared[i] = valid[i] === 0 ? 0 : FAR;

  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) line[y] = squared[y * width + x]!;
    transformLine(line, height, result, hull, bounds);
    for (let y = 0; y < height; y += 1) squared[y * width + x] = result[y]!;
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) line[x] = squared[y * width + x]!;
    transformLine(line, width, result, hull, bounds);
    for (let x = 0; x < width; x += 1) squared[y * width + x] = result[x]!;
  }
  const distance = new Float32Array(width * height);
  for (let i = 0; i < distance.length; i += 1) distance[i] = Math.sqrt(squared[i]!);
  return distance;
}
