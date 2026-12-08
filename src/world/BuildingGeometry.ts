import * as THREE from 'three';

function white(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3).fill(1);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Unit box: footprint 1x1 centred on x/z, height 1 with base at y=0. */
export function buildUnitBox(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return white(g);
}

/** Unit gable roof prism: ridge along z, base width 1 (x), apex height 1. */
export function buildUnitRoof(): THREE.BufferGeometry {
  const a = -0.5, b = 0.5;
  const v: number[] = [];
  const tri = (p: number[], q: number[], r: number[]) => v.push(...p, ...q, ...r);
  const quad = (p: number[], q: number[], r: number[], s: number[]) => { tri(p, q, r); tri(p, r, s); };
  // end caps
  tri([-0.5, 0, b], [0.5, 0, b], [0, 1, b]);
  tri([0.5, 0, a], [-0.5, 0, a], [0, 1, a]);
  // slopes
  quad([-0.5, 0, a], [-0.5, 0, b], [0, 1, b], [0, 1, a]);
  quad([0.5, 0, b], [0.5, 0, a], [0, 1, a], [0, 1, b]);
  // underside
  quad([-0.5, 0, a], [0.5, 0, a], [0.5, 0, b], [-0.5, 0, b]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return white(g);
}

export function buildUnitCyl(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 12).translate(0, 0.5, 0).toNonIndexed();
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return white(g);
}
