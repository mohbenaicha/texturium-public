/** One byte per texel, `from` x `from` to `to` x `to` by nearest neighbour; the same array comes back when the sizes agree. */
export function resampleBytes(data: Uint8Array, from: number, to: number): Uint8Array {
  if (from === to) return data;
  const result = new Uint8Array(to * to);
  for (let y = 0; y < to; y += 1) {
    const row = Math.floor((y * from) / to) * from;
    for (let x = 0; x < to; x += 1) result[y * to + x] = data[row + Math.floor((x * from) / to)]!;
  }
  return result;
}
