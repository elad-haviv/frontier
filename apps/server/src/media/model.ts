/**
 * Looks at an uploaded 3D model (stage 78): a `.glb` holds everything in one file, a header and a
 * JSON part that says what it needs. A file the player could not open is refused with the reason.
 */

/** What a model may require that the player (three.js) can read, by glTF extension name. */
const READABLE = new Set([
  "EXT_materials_bump",
  "EXT_mesh_gpu_instancing",
  "EXT_meshopt_compression",
  "EXT_texture_avif",
  "EXT_texture_webp",
  "KHR_lights_punctual",
  "KHR_materials_anisotropy",
  "KHR_materials_clearcoat",
  "KHR_materials_dispersion",
  "KHR_materials_emissive_strength",
  "KHR_materials_ior",
  "KHR_materials_iridescence",
  "KHR_materials_sheen",
  "KHR_materials_specular",
  "KHR_materials_transmission",
  "KHR_materials_unlit",
  "KHR_materials_volume",
  "KHR_mesh_quantization",
  "KHR_meshopt_compression",
  "KHR_texture_transform",
]);

/** Extensions people meet, in the words of the tools that write them. */
const CALLED: Record<string, string> = {
  KHR_draco_mesh_compression: "Draco compression",
  KHR_texture_basisu: "KTX2 textures",
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether any of the list's items points at a file outside the model. */
const pointsOutside = (list: unknown): boolean =>
  Array.isArray(list) &&
  list.some((x) => isRecord(x) && typeof x.uri === "string" && !x.uri.startsWith("data:"));

/** Why the bytes are not a model the player opens, to follow its name; null when they are. */
export function whyNotAModel(bytes: Buffer): string | null {
  const broken = "is not a whole .glb file.";
  if (bytes.length < 20 || bytes.toString("latin1", 0, 4) !== "glTF") return broken;
  if (bytes.readUInt32LE(4) !== 2) {
    return "is an old kind of .glb (glTF 1). Export it again as glTF 2.0.";
  }
  const jsonLength = bytes.readUInt32LE(12);
  if (bytes.readUInt32LE(8) > bytes.length || bytes.readUInt32LE(16) !== 0x4e4f534a) return broken;
  if (20 + jsonLength > bytes.length) return broken;
  let model: unknown;
  try {
    model = JSON.parse(bytes.toString("utf8", 20, 20 + jsonLength));
  } catch {
    return broken;
  }
  if (!isRecord(model)) return broken;
  if (pointsOutside(model.buffers) || pointsOutside(model.images)) {
    return "keeps parts of the model in other files. Export it with everything in the one .glb.";
  }
  const needs = Array.isArray(model.extensionsRequired) ? model.extensionsRequired : [];
  const unread = needs.filter((n): n is string => typeof n === "string" && !READABLE.has(n));
  if (unread.length) {
    const names = unread.map((n) => CALLED[n] ?? n.slice(0, 80)).join(" and ");
    return `uses ${names}, which Frontier cannot open. Export it without that.`;
  }
  return null;
}
