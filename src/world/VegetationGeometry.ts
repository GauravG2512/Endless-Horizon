import * as THREE from 'three';
import { colorize, mergeGeometries } from '../utils/geo';
import { hash32 } from '../utils/rng';

function jitter(g: THREE.BufferGeometry, amt: number): THREE.BufferGeometry {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = hash32(Math.round(x * 100), Math.round(y * 100) * 31 + Math.round(z * 100));
    const a = ((k & 255) / 255 - 0.5) * 2 * amt;
    const b = (((k >> 8) & 255) / 255 - 0.5) * 2 * amt;
    const c = (((k >> 16) & 255) / 255 - 0.5) * 2 * amt;
    p.setXYZ(i, x * (1 + a), y * (1 + b), z * (1 + c));
  }
  g.computeVertexNormals();
  return g;
}

export function buildPineHi(): THREE.BufferGeometry {
  return mergeGeometries([
    colorize(new THREE.CylinderGeometry(0.2, 0.3, 1.4, 5).translate(0, 0.7, 0), 0x5a3f2a),
    colorize(new THREE.ConeGeometry(2.1, 3.0, 7).translate(0, 2.5, 0), 0x2d5a33),
    colorize(new THREE.ConeGeometry(1.7, 2.6, 7).translate(0, 3.8, 0), 0x336637),
    colorize(new THREE.ConeGeometry(1.2, 2.4, 7).translate(0, 5.1, 0), 0x3b7541),
  ]);
}

export function buildPineLo(): THREE.BufferGeometry {
  return mergeGeometries([
    colorize(new THREE.ConeGeometry(1.9, 5.4, 6).translate(0, 3.5, 0), 0x32623a),
  ]);
}

export function buildTreeHi(): THREE.BufferGeometry {
  return mergeGeometries([
    colorize(new THREE.CylinderGeometry(0.25, 0.35, 2.2, 5).translate(0, 1.1, 0), 0x6b4a30),
    colorize(new THREE.IcosahedronGeometry(1.7, 0).scale(1, 0.9, 1).translate(0, 3.3, 0), 0x5b8f3a),
    colorize(new THREE.IcosahedronGeometry(1.0, 0).translate(0.95, 2.8, 0.3), 0x4f8334),
    colorize(new THREE.IcosahedronGeometry(0.9, 0).translate(-0.8, 3.1, -0.5), 0x66a041),
  ]);
}

export function buildTreeLo(): THREE.BufferGeometry {
  return mergeGeometries([
    colorize(new THREE.CylinderGeometry(0.25, 0.35, 2.2, 4).translate(0, 1.1, 0), 0x6b4a30),
    colorize(new THREE.IcosahedronGeometry(2.0, 0).scale(1, 0.9, 1).translate(0, 3.3, 0), 0x5b8f3a),
  ]);
}

export function buildBush(): THREE.BufferGeometry {
  return mergeGeometries([
    colorize(new THREE.IcosahedronGeometry(0.75, 0).scale(1, 0.7, 1).translate(0, 0.4, 0), 0x4a7a30),
    colorize(new THREE.IcosahedronGeometry(0.5, 0).translate(0.5, 0.3, 0.2), 0x5a8a38),
  ]);
}

export function buildRock(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(0.8, 0).scale(1, 0.65, 0.85).translate(0, 0.3, 0);
  return mergeGeometries([jitter(colorize(g, 0x8b877e), 0.14)]);
}

export function buildGrass(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const base = new THREE.Color(0x4c7434);
  const tip = new THREE.Color(0x9bbd55);
  const blades = 4;
  for (let k = 0; k < blades; k++) {
    const a = (k / blades) * Math.PI;
    const ca = Math.cos(a), sa = Math.sin(a);
    const h = 0.55 + (k % 2) * 0.3;
    const lean = 0.12;
    const w = 0.09;
    const ox = (k - 1.5) * 0.06;
    const pts = [
      [-w * ca + ox, 0, -w * sa], [w * ca + ox, 0, w * sa], [lean * sa + ox, h, -lean * ca],
    ];
    for (const p of pts) { pos.push(p[0], p[1], p[2]); }
    for (let i = 0; i < 3; i++) {
      const c = i === 2 ? tip : base;
      col.push(c.r, c.g, c.b);
    }
    // reversed copy so it is visible from both sides
    const rv = [pts[1], pts[0], pts[2]];
    for (const p of rv) { pos.push(p[0], p[1], p[2]); }
    const cc = [base, base, tip];
    for (const c of cc) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export function buildPost(): THREE.BufferGeometry {
  return mergeGeometries([colorize(new THREE.BoxGeometry(0.16, 1.0, 0.16).translate(0, 0.5, 0), 0xb8b8b2)]);
}

export function buildRail(): THREE.BufferGeometry {
  return mergeGeometries([colorize(new THREE.BoxGeometry(0.08, 0.26, 4.0), 0xe2e4e6)]);
}

export function buildSign(): THREE.BufferGeometry {
  return mergeGeometries([
    colorize(new THREE.BoxGeometry(0.07, 2.2, 0.07).translate(0, 1.1, 0), 0x777777),
    colorize(new THREE.BoxGeometry(0.95, 0.95, 0.05).translate(0, 2.0, 0.05), 0xe8b829),
    colorize(new THREE.BoxGeometry(0.6, 0.6, 0.04).rotateZ(Math.PI / 4).translate(0, 2.0, 0.09), 0x26282b),
  ]);
}
