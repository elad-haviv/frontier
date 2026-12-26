// Makes `turning-box.glb`: a small box with three animations, for the 3D model specs (stage 78).
// Run: node apps/web/e2e/fixtures/make-model.mjs
import { Buffer } from "node:buffer";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// prettier-ignore
const corners = [-1,0,-1, 1,0,-1, 1,2,-1, -1,2,-1, -1,0,1, 1,0,1, 1,2,1, -1,2,1];
// prettier-ignore
const faces = [0,2,1,0,3,2, 4,5,6,4,6,7, 0,1,5,0,5,4, 3,6,2,3,7,6, 0,4,7,0,7,3, 1,2,6,1,6,5];
const half = Math.SQRT1_2;
const parts = [
  Buffer.from(new Float32Array(corners).buffer),
  Buffer.from(new Uint16Array(faces).buffer),
  Buffer.from(new Float32Array([0, 1, 2]).buffer),
  Buffer.from(new Float32Array([0, 0, 0, 1, 0, half, 0, half, 0, 1, 0, 0]).buffer),
];
let at = 0;
const bufferViews = parts.map((p) => {
  const view = { buffer: 0, byteOffset: at, byteLength: p.length };
  at += p.length;
  return view;
});
const animation = (name) => ({
  name,
  channels: [{ sampler: 0, target: { node: 0, path: "rotation" } }],
  samplers: [{ input: 2, output: 3 }],
});
const json = {
  asset: { version: "2.0", generator: "make-model.mjs" },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
  materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.8, 0.3, 0.15, 1] } }],
  animations: ["Rig|Idle", "Rig|Glide", "Rig|Listen"].map(animation),
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: 8,
      type: "VEC3",
      min: [-1, 0, -1],
      max: [1, 2, 1],
    },
    { bufferView: 1, componentType: 5123, count: 36, type: "SCALAR" },
    { bufferView: 2, componentType: 5126, count: 3, type: "SCALAR", min: [0], max: [2] },
    { bufferView: 3, componentType: 5126, count: 3, type: "VEC4" },
  ],
  bufferViews,
  buffers: [{ byteLength: at }],
};
const text = Buffer.from(JSON.stringify(json));
const words = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
const chunk = (kind, bytes) => {
  const head = Buffer.alloc(8);
  head.writeUInt32LE(bytes.length, 0);
  head.writeUInt32LE(kind, 4);
  return Buffer.concat([head, bytes]);
};
const body = Buffer.concat([chunk(0x4e4f534a, words), chunk(0x004e4942, Buffer.concat(parts))]);
const head = Buffer.alloc(12);
head.write("glTF", 0, "latin1");
head.writeUInt32LE(2, 4);
head.writeUInt32LE(12 + body.length, 8);
writeFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "turning-box.glb"),
  Buffer.concat([head, body]),
);
