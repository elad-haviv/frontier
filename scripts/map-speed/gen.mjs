// Generates the features of a heavy test world: noisy country-like zones, winding paths, markers.
// gen(kind, size, {width, height}) -> { layers, features }
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const SIZES = {
  // zones × points, paths × points, markers
  empty: { zones: 0, zonePts: 0, paths: 0, pathPts: 0, markers: 0 },
  light: { zones: 30, zonePts: 60, paths: 40, pathPts: 40, markers: 200 },
  medium: { zones: 150, zonePts: 300, paths: 150, pathPts: 300, markers: 1000 },
  heavy: { zones: 400, zonePts: 1200, paths: 400, pathPts: 800, markers: 4000 },
  // One big, very detailed shape, like a traced coastline.
  huge: { zones: 1, zonePts: 60000, paths: 0, pathPts: 0, markers: 0, rad: 30 },
};

export function gen(kind, sizeName, flat) {
  const size = SIZES[sizeName];
  const r = rng(42);
  const layers = [
    { id: "lzones", name: "Realms", visible: true, color: "#7a5c3a" },
    { id: "lroads", name: "Roads", visible: true, color: "#8a3b2a" },
    { id: "lrivers", name: "Rivers", visible: true, color: "#2a5c8a" },
    { id: "ltowns", name: "Towns", visible: true, color: "#3a3a3a" },
  ];
  // Coordinates: sphere = lon/lat; flat = pixels of the picture.
  const W = flat ? flat.width : 360;
  const H = flat ? flat.height : 150;
  const x0 = flat ? 0 : -180;
  const y0 = flat ? 0 : -75;
  const scale = flat ? flat.width / 360 : 1;
  const pt = (x, y) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5];
  const features = [];
  for (let i = 0; i < size.zones; i++) {
    // The one big shape lies in the middle, where the maps open.
    const cx = size.rad ? x0 + W / 2 : x0 + r() * W;
    const cy = size.rad ? y0 + H / 2 : y0 + r() * H;
    const rad = (size.rad ?? 2 + r() * 8) * scale;
    const n = size.zonePts;
    const ph = [r() * 6, r() * 6, r() * 6];
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const wob =
        1 +
        0.25 * Math.sin(3 * a + ph[0]) +
        0.12 * Math.sin(11 * a + ph[1]) +
        0.05 * Math.sin(47 * a + ph[2]) +
        (size.rad ? 0.04 * Math.sin(997 * a) + 0.02 * Math.sin(5003 * a) : 0) +
        0.03 * (r() - 0.5);
      pts.push(pt(cx + Math.cos(a) * rad * wob, cy + Math.sin(a) * rad * wob * (flat ? 1 : 0.8)));
    }
    features.push({
      id: `z${i}`,
      layer: "lzones",
      kind: "zone",
      entry: null,
      label: `Realm ${i}`,
      child: null,
      points: pts,
      ...(i % 5 === 0 ? { curve: "smooth" } : {}),
    });
  }
  for (let i = 0; i < size.paths; i++) {
    let x = x0 + r() * W;
    let y = y0 + r() * H;
    let dir = r() * Math.PI * 2;
    const step = 0.08 * scale;
    const pts = [];
    for (let k = 0; k < size.pathPts; k++) {
      dir += (r() - 0.5) * 0.6;
      x += Math.cos(dir) * step;
      y += Math.sin(dir) * step;
      pts.push(pt(x, Math.max(y0, Math.min(y0 + H, y))));
    }
    features.push({
      id: `p${i}`,
      layer: i % 2 ? "lroads" : "lrivers",
      kind: "path",
      entry: null,
      label: i % 3 === 0 ? `Road ${i}` : null,
      child: null,
      points: pts,
      ...(i % 4 === 0 ? { curve: "smooth" } : {}),
    });
  }
  for (let i = 0; i < size.markers; i++) {
    features.push({
      id: `m${i}`,
      layer: "ltowns",
      kind: "marker",
      entry: null,
      label: `Town ${i}`,
      child: null,
      at: pt(x0 + r() * W, y0 + r() * H),
      icon: null,
    });
  }
  return { layers, features };
}
