// Turns a downloaded animated GLB (e.g. a Mixamo dance re-uploaded to
// Sketchfab) into a small animation-only clip file for assets/animations/.
//
//   node scripts/import-glb-clip.mjs <input.glb> <assets/animations/mixamo/name.glb>
//
// - Drops meshes, materials, textures and images (keeps skeleton + animation).
// - Cleans bone names: "mixamorig9:Hips.2_4" -> "mixamorig:Hips", so the
//   booth's retargeting recognises them (Sketchfab appends ".N_M" suffixes).
// - Repacks the binary chunk with only the data still in use.
// The output file name (without extension) becomes the clip name.
import { readFileSync, writeFileSync } from 'node:fs';

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error('usage: node scripts/import-glb-clip.mjs <input.glb> <output.glb>');
  process.exit(1);
}

const buf = readFileSync(input);
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB file');
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const binStart = 20 + jsonLen + 8;
const bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jsonLen));
if (!json.animations?.length) throw new Error('the file has no animation');

// ---- nodes: keep everything that is not a mesh-only leaf ----
const keep = json.nodes.map((n) => !(n.mesh !== undefined && !n.children?.length));
const remap = new Map();
const nodes = [];
json.nodes.forEach((n, i) => {
  if (!keep[i]) return;
  remap.set(i, nodes.length);
  nodes.push(n);
});
for (const n of nodes) {
  delete n.mesh;
  delete n.skin;
  if (n.children) n.children = n.children.filter((c) => remap.has(c)).map((c) => remap.get(c));
  if (n.children && !n.children.length) delete n.children;
  const m = /^mixamorig\d*[:_]?(.+?)(?:[._]\d+_\d+)?$/i.exec(n.name ?? '');
  if (m) n.name = `mixamorig:${m[1]}`;
}
for (const s of json.scenes ?? [])
  s.nodes = s.nodes.filter((c) => remap.has(c)).map((c) => remap.get(c));
for (const sk of json.skins ?? []) {
  sk.joints = sk.joints.filter((j) => remap.has(j)).map((j) => remap.get(j));
  if (sk.skeleton !== undefined) sk.skeleton = remap.get(sk.skeleton);
}
for (const a of json.animations) {
  a.channels = a.channels.filter((c) => remap.has(c.target.node));
  for (const c of a.channels) c.target.node = remap.get(c.target.node);
}

// ---- accessors: keep only those animations and skins use, each with its own buffer view ----
const used = new Set();
for (const a of json.animations) for (const s of a.samplers) used.add(s.input).add(s.output);
for (const sk of json.skins ?? [])
  if (sk.inverseBindMatrices !== undefined) used.add(sk.inverseBindMatrices);
const COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const chunks = [];
const accessors = [];
const bufferViews = [];
const accMap = new Map();
let offset = 0;
for (const i of [...used].sort((a, b) => a - b)) {
  const acc = { ...json.accessors[i] };
  if (acc.sparse) throw new Error('sparse accessors are not supported');
  const bv = json.bufferViews[acc.bufferView];
  const elem = COMP[acc.componentType] * NUM[acc.type];
  const stride = bv.byteStride ?? elem;
  const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const data = Buffer.alloc(elem * acc.count);
  for (let k = 0; k < acc.count; k++)
    bin.copy(data, k * elem, start + k * stride, start + k * stride + elem);
  const pad = (4 - (data.length % 4)) % 4;
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length });
  chunks.push(data, Buffer.alloc(pad));
  offset += data.length + pad;
  acc.bufferView = bufferViews.length - 1;
  delete acc.byteOffset;
  accMap.set(i, accessors.length);
  accessors.push(acc);
}
for (const a of json.animations)
  for (const s of a.samplers) {
    s.input = accMap.get(s.input);
    s.output = accMap.get(s.output);
  }
for (const sk of json.skins ?? [])
  if (sk.inverseBindMatrices !== undefined)
    sk.inverseBindMatrices = accMap.get(sk.inverseBindMatrices);

const out = {
  asset: json.asset,
  scene: json.scene ?? 0,
  scenes: json.scenes,
  nodes,
  ...(json.skins?.length ? { skins: json.skins } : {}),
  animations: json.animations,
  accessors,
  bufferViews,
  buffers: [{ byteLength: offset }],
};

const jsonBuf = Buffer.from(JSON.stringify(out), 'utf8');
const jsonPadded = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
const binBuf = Buffer.concat(chunks);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonPadded.length + 8 + binBuf.length, 8);
const chunkHead = (len, type) => {
  const h = Buffer.alloc(8);
  h.writeUInt32LE(len, 0);
  h.writeUInt32LE(type, 4);
  return h;
};
writeFileSync(
  output,
  Buffer.concat([
    header,
    chunkHead(jsonPadded.length, 0x4e4f534a),
    jsonPadded,
    chunkHead(binBuf.length, 0x004e4942),
    binBuf,
  ]),
);
const dur = Math.max(
  ...json.animations.flatMap((a) => a.samplers.map((s) => accessors[s.input].max?.[0] ?? 0)),
);
console.log(
  `${output}: ${nodes.length} nodes, ${json.animations.length} animation(s), ${dur.toFixed(2)} s, ${(binBuf.length / 1024).toFixed(0)} KB data`,
);
if (json.asset?.extras?.license)
  console.log(
    `licence: ${json.asset.extras.license} · author: ${json.asset.extras.author} · ${json.asset.extras.source}`,
  );
