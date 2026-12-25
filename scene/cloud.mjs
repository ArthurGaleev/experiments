// Decode only our interleaved little-endian XYZ/RGB export. One contiguous range per photo.
export function decodeCloud(buffer, counts) {
  const view = new DataView(buffer);
  const header = new TextDecoder("ascii").decode(new Uint8Array(buffer, 0, Math.min(2048, buffer.byteLength)));
  const count = counts.reduce((a, b) => a + b, 0);
  const schema = [
    "element vertex " + count,
    "property float x", "property float y", "property float z",
    "property uchar red", "property uchar green", "property uchar blue",
    "end_header", ""
  ].join("\n");
  let offset = header.indexOf(schema);
  if (!header.startsWith("ply\nformat binary_little_endian 1.0\n") ||
      offset < 0 || offset + schema.length + 15 * count !== buffer.byteLength ||
      !counts.every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new Error("The point cloud differs from this reconstruction.");
  }
  offset += schema.length;
  return counts.map(n => {
    const xyz = new Float32Array(3 * n), rgb = new Uint8Array(3 * n);
    for (let j = 0; j < 3 * n; j += 3, offset += 15) {
      xyz[j] = view.getFloat32(offset, true);
      xyz[j+1] = view.getFloat32(offset+4, true);
      xyz[j+2] = view.getFloat32(offset+8, true);
      rgb[j] = view.getUint8(offset+12);
      rgb[j+1] = view.getUint8(offset+13);
      rgb[j+2] = view.getUint8(offset+14);
    }
    return {xyz, rgb};
  });
}
