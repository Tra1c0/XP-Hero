// Liest glTF-2.0-Binärdateien (.glb) ohne Bibliothek: ein Mesh mit einem Primitive, optional Skelett (Skin) und Animationsclips.
// Reine Datenfunktion (läuft auch in Node für Tests). Texturen bleiben als Byte-Ausschnitte; der Renderer macht daraus Bilder.
const COMP = { 5120: [Int8Array, 1, 127], 5121: [Uint8Array, 1, 255], 5122: [Int16Array, 2, 32767], 5123: [Uint16Array, 2, 65535], 5125: [Uint32Array, 4, 4294967295], 5126: [Float32Array, 4, 1] };
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const m4 = {
  trs(tr, q, s) { const [x, y, z, w] = q; return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0, 2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, tr[0], tr[1], tr[2], 1]; },
  mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; },
  inv(m) { // 4x4-Inverse (Gauß-Jordan mit Spaltenpivot)
    const a = Array.from({ length: 4 }, (_, r) => [m[r], m[4 + r], m[8 + r], m[12 + r], r === 0 ? 1 : 0, r === 1 ? 1 : 0, r === 2 ? 1 : 0, r === 3 ? 1 : 0]);
    for (let c = 0; c < 4; c++) {
      let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      [a[c], a[p]] = [a[p], a[c]]; const d = a[c][c] || 1e-12; for (let k = 0; k < 8; k++) a[c][k] /= d;
      for (let r = 0; r < 4; r++) if (r !== c) { const f = a[r][c]; if (f) for (let k = 0; k < 8; k++) a[r][k] -= f * a[c][k]; }
    }
    const o = new Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = a[r][4 + c]; return o;
  },
};
export function parseGlb(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('keine glb-Datei');
  const jl = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl))), binAt = 20 + jl + 8;
  const view = (i) => { const v = json.bufferViews[i]; return { off: binAt + (v.byteOffset || 0), len: v.byteLength, stride: v.byteStride || 0 }; };
  // Accessor -> Float32Array (normalisierte Ganzzahlen werden auf 0..1 bzw. -1..1 gebracht), raw = true lässt Ganzzahlen unverändert
  const read = (i, raw = false) => {
    const a = json.accessors[i], [Ty, size, max] = COMP[a.componentType], n = NUM[a.type], v = view(a.bufferView), stride = v.stride || size * n, base = v.off + (a.byteOffset || 0);
    const out = new Float32Array(a.count * n), get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) { const x = dv[get](base + k * stride + c * size, true); out[k * n + c] = a.normalized && !raw && Ty !== Float32Array ? Math.max(-1, x / max) : x; }
    return out;
  };
  // Ein Mesh kann mehrere Primitive (je Material) haben: sie werden zu einem Mesh vereinigt. Die Materialfarbe landet dann in der Vertex-Farbe (linear),
  // die Leuchtstärke des Materials (emissiveFactor relativ zur Grundfarbe) in uv.x; Modelle mit nur einem Primitive bleiben unverändert (Texturen, Vertex-Farben).
  // Ohne Skin: Meshes hängen an Knoten, die per Clip bewegt werden (Waffen). Dann wird jeder Mesh-Knoten ein starres Gelenk (Gewicht 1): Eckpunkte in die Ruhelage des Modells
  // gebracht, inverse Ruhelage als Bindematrix – so läuft das Modell durch dieselbe Haut-Pipeline wie Figuren.
  const rawNodes = json.nodes || [], rigid = !(json.skins && json.skins.length) && rawNodes.some((n) => n.mesh !== undefined);
  const restW = new Array(rawNodes.length), parentOf = new Array(rawNodes.length).fill(-1); rawNodes.forEach((n, i) => (n.children || []).forEach((c) => { parentOf[c] = i; }));
  const wOf = (i) => restW[i] || (restW[i] = (() => { const n = rawNodes[i], l = m4.trs(n.translation || [0, 0, 0], n.rotation || [0, 0, 0, 1], n.scale || [1, 1, 1]); return parentOf[i] < 0 ? l : m4.mul(wOf(parentOf[i]), l); })());
  const jointNodes = rigid ? rawNodes.map((n, i) => (n.mesh !== undefined ? i : -1)).filter((i) => i >= 0) : [];
  const srcs = rigid ? jointNodes.flatMap((ni) => json.meshes[rawNodes[ni].mesh].primitives.map((prim) => ({ prim, ni }))) : json.meshes[0].primitives.map((prim) => ({ prim, ni: -1 }));
  const prims = srcs.map((q) => q.prim), multi = srcs.length > 1 || rigid;
  const readPrim = (prim, ni) => {
    const A = prim.attributes, pos = read(A.POSITION), nv = pos.length / 3, m = (json.materials || [])[prim.material ?? 0] || {}, bf = (m.pbrMetallicRoughness || {}).baseColorFactor || [1, 1, 1, 1];
    const nrm = A.NORMAL !== undefined ? read(A.NORMAL) : new Float32Array(nv * 3), uv = A.TEXCOORD_0 !== undefined ? read(A.TEXCOORD_0) : new Float32Array(nv * 2);
    const colr = new Float32Array(nv * 4).fill(1);
    if (A.COLOR_0 !== undefined) { const c = read(A.COLOR_0), n = NUM[json.accessors[A.COLOR_0].type]; for (let k = 0; k < nv; k++) for (let q = 0; q < n; q++) colr[k * 4 + q] = c[k * n + q]; }
    if (multi) {
      const es = ((m.extensions || {}).KHR_materials_emissive_strength || {}).emissiveStrength ?? 1, em = (m.emissiveFactor || [0, 0, 0]).map((v) => v * es), k = Math.min(1.5, Math.max(em[0], em[1], em[2]) / Math.max(0.05, Math.max(bf[0], bf[1], bf[2])));
      for (let v = 0; v < nv; v++) { for (let q = 0; q < 3; q++) colr[v * 4 + q] *= bf[q]; uv[v * 2] = k; }
    }
    const joints = A.JOINTS_0 !== undefined ? read(A.JOINTS_0, true) : null, weights = A.WEIGHTS_0 !== undefined ? read(A.WEIGHTS_0) : null;
    const idx = prim.indices !== undefined ? Uint32Array.from(read(prim.indices, true)) : Uint32Array.from({ length: nv }, (_, k) => k);
    if (ni >= 0) { // starres Gelenk: Ruhelage anwenden
      const W = wOf(ni);
      for (let v = 0; v < nv; v++) { const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
        pos[v * 3] = W[0] * x + W[4] * y + W[8] * z + W[12]; pos[v * 3 + 1] = W[1] * x + W[5] * y + W[9] * z + W[13]; pos[v * 3 + 2] = W[2] * x + W[6] * y + W[10] * z + W[14];
        const rx = W[0] * nx + W[4] * ny + W[8] * nz, ry = W[1] * nx + W[5] * ny + W[9] * nz, rz = W[2] * nx + W[6] * ny + W[10] * nz, l = Math.hypot(rx, ry, rz) || 1; nrm[v * 3] = rx / l; nrm[v * 3 + 1] = ry / l; nrm[v * 3 + 2] = rz / l; }
      const jq = jointNodes.indexOf(ni), J = new Float32Array(nv * 4), Wt = new Float32Array(nv * 4); for (let v = 0; v < nv; v++) { J[v * 4] = jq; Wt[v * 4] = 1; }
      return { pos, nrm, uv, colr, joints: J, weights: Wt, idx, nv };
    }
    return { pos, nrm, uv, colr, joints, weights, idx, nv };
  };
  const parts = srcs.map((q) => readPrim(q.prim, q.ni)), cat = (key, n, Ty = Float32Array) => { const o = new Ty(parts.reduce((s, q) => s + (q[key] ? q[key].length : 0), 0)); let at = 0; for (const q of parts) if (q[key]) { o.set(q[key], at); at += q[key].length; } return o; };
  const nv = parts.reduce((s, q) => s + q.nv, 0), pos = cat('pos'), nrm = cat('nrm'), uv = cat('uv'), colr = cat('colr'), joints = parts[0].joints ? cat('joints') : null, weights = parts[0].weights ? cat('weights') : null;
  const idx = new Uint32Array(parts.reduce((s, q) => s + q.idx.length, 0)); { let at = 0, base = 0; for (const q of parts) { for (let k = 0; k < q.idx.length; k++) idx[at++] = q.idx[k] + base; base += q.nv; } }
  const prim = prims[0];
  // Material: Grundfarbe und Leuchten als Bild-Ausschnitte
  const mat = multi ? {} : (json.materials || [])[prim.material ?? 0] || {}, pbr = mat.pbrMetallicRoughness || {};
  const img = (t) => { if (!t) return null; const im = json.images[json.textures[t.index].source], v = view(im.bufferView); return { mime: im.mimeType || 'image/png', bytes: new Uint8Array(buf, v.off, v.len) }; };
  const nodes = (json.nodes || []).map((n) => ({ name: n.name || '', t: n.translation || [0, 0, 0], r: n.rotation || [0, 0, 0, 1], s: n.scale || [1, 1, 1], children: n.children || [], parent: -1 }));
  nodes.forEach((n, i) => { for (const c of n.children) nodes[c].parent = i; });
  const sk = (json.skins || [])[0], skin = sk ? { joints: sk.joints, ibm: read(sk.inverseBindMatrices) } : rigid ? { joints: jointNodes, ibm: Float32Array.from(jointNodes.flatMap((ni) => m4.inv(wOf(ni)))) } : null;
  const clips = {};
  for (const a of json.animations || []) {
    let dur = 0; const ch = [];
    for (const c of a.channels) { const s = a.samplers[c.sampler], times = read(s.input), values = read(s.output), comps = c.target.path === 'rotation' ? 4 : 3; if (c.target.path === 'weights') continue; dur = Math.max(dur, times[times.length - 1] || 0); ch.push({ node: c.target.node, path: c.target.path, times, values, comps, step: s.interpolation === 'STEP', cubic: s.interpolation === 'CUBICSPLINE' }); }
    const ex = a.extras || {}, markers = {}; for (const m of ex.markers || []) markers[m.name] = m.seconds;
    clips[a.name] = { name: a.name, dur, channels: ch, loop: !!ex.loop, markers };
  }
  return { pos, nrm, uv, col: colr, joints, weights, idx, nv, tris: idx.length / 3, nodes, skin, clips,
    baseColor: img(pbr.baseColorTexture), emissive: img(mat.emissiveTexture), emissiveFactor: mat.emissiveFactor || [0, 0, 0], baseFactor: pbr.baseColorFactor || [1, 1, 1, 1] };
}
