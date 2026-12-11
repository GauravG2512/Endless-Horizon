import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { PNG } from 'pngjs';

const cands = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  (process.env.LOCALAPPDATA || '') + '\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];
const exe = cands.find((p) => fs.existsSync(p));
console.log('browser:', exe);
const logs = [];
const b = await puppeteer.launch({
  executablePath: exe, headless: 'new',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--window-size=1280,720'],
});
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 720 });
p.on('console', (m) => logs.push(m.type() + ': ' + m.text().slice(0, 600)));
p.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));
await p.goto('http://localhost:5199', { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 5000));

async function stats(tag) {
  const buf = await p.screenshot({ type: 'png' });
  const png = PNG.sync.read(buf);
  let sum = 0, n = 0, max = 0;
  for (let y = 0; y < png.height; y += 8) for (let x = 0; x < png.width; x += 8) {
    const i = (y * png.width + x) * 4;
    const l = (png.data[i] + png.data[i + 1] + png.data[i + 2]) / 3;
    sum += l; n++; if (l > max) max = l;
  }
  console.log(tag, 'mean brightness', (sum / n).toFixed(1), 'max', max.toFixed(0));
  fs.writeFileSync('_shot_' + tag + '.png', buf);
}
await stats('menu');

const click = async (text) => {
  await p.evaluate((t) => {
    const els = Array.from(document.querySelectorAll('button'));
    const e = els.find((x) => x.textContent && x.textContent.indexOf(t) >= 0 && x.offsetParent !== null);
    if (e) e.click();
  }, text);
  await new Promise((r) => setTimeout(r, 700));
};
await click('Start Driving');
await click('No Traffic');
await click('Start');
await new Promise((r) => setTimeout(r, 3000));
await stats('game');

const info = await p.evaluate(() => {
  const c = document.getElementById('game');
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  return { lost: gl ? gl.isContextLost() : 'nogl', w: c.width, h: c.height };
});
console.log('canvas', JSON.stringify(info));
const dbg = await p.evaluate(() => {
  const g = window.__game;
  const cam = g.camera, sc = g.scene, ren = g.renderer;
  let meshes = 0, vis = 0, nanPos = 0;
  sc.traverse((o) => { if (o.isMesh) { meshes++; if (o.visible) vis++; } });
  const fog = sc.fog;
  const env = g.atmo.env;
  const ch = g.world.chunks;
  const firstTerrain = ch.all.find((c) => c.active);
  let bs = null;
  if (firstTerrain) { const s = firstTerrain.terrain.geometry.boundingSphere; bs = s ? [s.center.x, s.center.y, s.center.z, s.radius] : null;
    const p = firstTerrain.terrainPos; for (let i = 0; i < p.length; i++) if (!isFinite(p[i])) nanPos++; }
  return {
    cam: [cam.position.x, cam.position.y, cam.position.z, cam.fov, cam.near, cam.far],
    camNaN: !isFinite(cam.position.x + cam.position.y + cam.position.z),
    info: { calls: ren.info.render.calls, tris: ren.info.render.triangles, geos: ren.info.memory.geometries },
    meshes, vis,
    fog: fog ? { n: fog.near, f: fog.far, c: [fog.color.r, fog.color.g, fog.color.b] } : null,
    env: { top: [env.zenith.r, env.zenith.g, env.zenith.b], hor: [env.horizon.r, env.horizon.g, env.horizon.b], sunI: env.sunI, hemiI: env.hemiI },
    tod: g.tod.hours, activeChunks: ch.chunks.size, bs, nanPos,
    car: [g.car.physics.x, g.car.physics.bodyY, g.car.physics.z],
  };
});
console.log('dbg', JSON.stringify(dbg));
console.log('--- console (first 40) ---');
console.log(logs.slice(0, 40).join('\n'));
await b.close();
