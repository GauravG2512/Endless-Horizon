import * as THREE from 'three';

/** Make a geometry non-indexed, strip UVs and bake a flat vertex colour. */
export function colorize(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  if (ng !== g) g.dispose();
  if (ng.attributes.uv) ng.deleteAttribute('uv');
  ng.computeVertexNormals();
  const c = new THREE.Color(hex);
  const n = ng.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return ng;
}

/** Merge geometries into one non-indexed geometry (position, normal, optional colour). */
export function mergeGeometries(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  let hasColor = true;
  const prep: THREE.BufferGeometry[] = [];
  for (const g of list) {
    const ng = g.index ? g.toNonIndexed() : g;
    if (!ng.attributes.normal) ng.computeVertexNormals();
    total += ng.attributes.position.count;
    if (!ng.attributes.color) hasColor = false;
    prep.push(ng);
  }
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = hasColor ? new Float32Array(total * 3) : null;
  let o = 0;
  for (const g of prep) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    if (col) col.set(g.attributes.color.array as Float32Array, o * 3);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (let i = 0; i < list.length; i++) {
    list[i].dispose();
    if (prep[i] !== list[i]) prep[i].dispose();
  }
  return out;
}

/** Tapered box (bottom w x l, top tw x tl, height h), base at y=0, centred on x/z. */
export function frustumGeometry(w: number, l: number, tw: number, tl: number, h: number): THREE.BufferGeometry {
  const a = w / 2, b = l / 2, c = tw / 2, d = tl / 2;
  const B = [[-a, 0, -b], [a, 0, -b], [a, 0, b], [-a, 0, b]];
  const T = [[-c, h, -d], [c, h, -d], [c, h, d], [-c, h, d]];
  const v: number[] = [];
  const quad = (p: number[], q: number[], r: number[], s: number[]) => {
    v.push(p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2]);
    v.push(p[0], p[1], p[2], r[0], r[1], r[2], s[0], s[1], s[2]);
  };
  quad(T[0], T[3], T[2], T[1]);
  quad(B[0], B[1], B[2], B[3]);
  quad(B[3], B[2], T[2], T[3]);
  quad(B[1], B[0], T[0], T[1]);
  quad(B[0], B[3], T[3], T[0]);
  quad(B[2], B[1], T[1], T[2]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
