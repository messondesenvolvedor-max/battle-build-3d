// world.js — mundo plano procedural (chunks), céu, nuvens, luz solar, árvores/pedras/caixas instanciadas.
import * as THREE from 'three';
import { CHUNK, WORLD_SEED, mulberry32, hash2 } from './shared.js';

export const QUALITY = {
  low:    { radius: 2, pixelRatio: 1,    shadows: false, shadowSize: 1024, shadowArea: 30, flowers: false },
  medium: { radius: 3, pixelRatio: 1.25, shadows: true,  shadowSize: 1024, shadowArea: 34, flowers: true },
  high:   { radius: 4, pixelRatio: 2,    shadows: true,  shadowSize: 2048, shadowArea: 46, flowers: true },
};

export const SUN_DIR = new THREE.Vector3(0.55, 0.75, 0.35).normalize();
export const FOG_HEX = 0xcfe6fb;

// ---------- utilidades ----------
function mergeColored(parts) {
  const pos = [], nor = [], col = [];
  const c = new THREE.Color();
  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    const p = g.attributes.position, n = g.attributes.normal;
    c.set(part.color);
    const { x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1 } = part;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i) * sx + x, p.getY(i) * sy + y, p.getZ(i) * sz + z);
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      col.push(c.r, c.g, c.b);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

function makeGrassTexture() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  // 8 m x 8 m = 2 x 2 células de 4 m (xadrez bem suave, ajuda a enxergar a grade de construção)
  const tones = ['#62b44c', '#5aa845', '#5aa845', '#62b44c'];
  for (let i = 0; i < 4; i++) { g.fillStyle = tones[i]; g.fillRect((i % 2) * S / 2, Math.floor(i / 2) * S / 2, S / 2, S / 2); }
  const rnd = mulberry32(7);
  for (let i = 0; i < 900; i++) {
    const v = rnd();
    g.fillStyle = v < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(20,70,20,0.10)';
    g.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 3, 2 + rnd() * 4);
  }
  g.strokeStyle = 'rgba(30,90,30,0.22)';
  g.lineWidth = 2;
  g.strokeRect(1, 1, S - 2, S - 2);
  g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(CHUNK / 8, CHUNK / 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);

// ---------- mundo ----------
export class World {
  constructor(scene, quality) {
    this.scene = scene;
    this.q = quality;
    this.chunks = new Map();
    this.queue = [];
    this.pcx = null; this.pcz = null;
    this.depleted = [];
    this.time = 0;

    this.groundGeo = new THREE.PlaneGeometry(CHUNK, CHUNK);
    this.groundGeo.rotateX(-Math.PI / 2);
    this.grassTex = makeGrassTexture();
    this.groundMat = new THREE.MeshLambertMaterial({ map: this.grassTex });

    this.treeGeo = mergeColored([
      { geo: new THREE.CylinderGeometry(0.26, 0.38, 3.0, 6), color: 0x7a5230, y: 1.5 },
      { geo: new THREE.ConeGeometry(2.1, 3.4, 7), color: 0x3d9a48, y: 4.0 },
      { geo: new THREE.ConeGeometry(1.55, 2.8, 7), color: 0x4cb258, y: 5.7 },
    ]);
    this.treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.rockGeo = new THREE.DodecahedronGeometry(1, 0);
    this.rockMat = new THREE.MeshLambertMaterial({ color: 0x9aa1a8 });
    const fg = new THREE.ConeGeometry(0.11, 0.38, 5); fg.translate(0, 0.19, 0);
    this.flowerGeo = fg;
    this.flowerMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const cg = new THREE.BoxGeometry(1.1, 0.8, 0.8); cg.translate(0, 0.4, 0);
    this.crateGeo = cg;
    this.crateMat = new THREE.MeshLambertMaterial({ color: 0x35a7ff, emissive: 0x0a3b6b });
  }

  setAnisotropy(n) { this.grassTex.anisotropy = n; }
  setQuality(q) {
    this.q = q;
    for (const ch of this.chunks.values()) for (const m of ch.meshes) if (m.userData.shadow) m.castShadow = q.shadows;
    this.pcx = null; // força recalcular a fila
  }

  // cria um chunk (instanciado, sem colisão pesada: só caixas simples)
  _gen(cx, cz) {
    const rng = mulberry32(hash2(cx, cz, WORLD_SEED));
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const ch = { cx, cz, key: cx + ',' + cz, group: new THREE.Group(), boxes: [], objs: [], meshes: [], disposed: false };

    const ground = new THREE.Mesh(this.groundGeo, this.groundMat);
    ground.position.set(x0 + CHUNK / 2, -0.03, z0 + CHUNK / 2);
    ground.receiveShadow = true;
    ground.matrixAutoUpdate = false;
    ground.updateMatrix();
    ch.group.add(ground);

    const place = (min) => {
      for (let k = 0; k < 6; k++) {
        const x = x0 + rng() * CHUNK, z = z0 + rng() * CHUNK;
        if (Math.hypot(x, z) >= min) return [x, z];
      }
      return null;
    };

    // árvores
    const nT = 4 + Math.floor(rng() * 7);
    const trees = [];
    for (let i = 0; i < nT; i++) {
      const p = place(7); if (!p) continue;
      trees.push({ x: p[0], z: p[1], s: 0.85 + rng() * 0.75, ry: rng() * 6.28, b: 0.85 + rng() * 0.3 });
    }
    if (trees.length) {
      const mesh = new THREE.InstancedMesh(this.treeGeo, this.treeMat, trees.length);
      mesh.castShadow = this.q.shadows; mesh.userData.shadow = true;
      trees.forEach((t, i) => {
        _dummy.position.set(t.x, 0, t.z); _dummy.rotation.set(0, t.ry, 0); _dummy.scale.setScalar(t.s); _dummy.updateMatrix();
        mesh.setMatrixAt(i, _dummy.matrix);
        _color.setRGB(t.b, t.b, t.b); mesh.setColorAt(i, _color);
        const h = 0.42 * t.s;
        const box = { x0: t.x - h, x1: t.x + h, z0: t.z - h, z1: t.z + h, y0: 0, y1: 6 * t.s, active: true };
        ch.boxes.push(box);
        ch.objs.push({ type: 'tree', x: t.x, z: t.z, r: 2.6, mesh, index: i, matrix: _dummy.matrix.clone(), box, active: true, hits: 0, ch });
      });
      ch.group.add(mesh); ch.meshes.push(mesh);
    }

    // pedras
    const nR = 1 + Math.floor(rng() * 4);
    const rocks = [];
    for (let i = 0; i < nR; i++) {
      const p = place(7); if (!p) continue;
      rocks.push({ x: p[0], z: p[1], s: 0.7 + rng() * 1.0, ry: rng() * 6.28 });
    }
    if (rocks.length) {
      const mesh = new THREE.InstancedMesh(this.rockGeo, this.rockMat, rocks.length);
      mesh.castShadow = this.q.shadows; mesh.userData.shadow = true;
      rocks.forEach((t, i) => {
        _dummy.position.set(t.x, 0.35 * t.s, t.z); _dummy.rotation.set(0, t.ry, 0); _dummy.scale.set(t.s, t.s * 0.7, t.s); _dummy.updateMatrix();
        mesh.setMatrixAt(i, _dummy.matrix);
        const b = 0.85 + rng() * 0.3; _color.setRGB(b, b, b); mesh.setColorAt(i, _color);
        const h = 0.8 * t.s;
        const box = { x0: t.x - h, x1: t.x + h, z0: t.z - h, z1: t.z + h, y0: 0, y1: 1.0 * t.s, active: true };
        ch.boxes.push(box);
        ch.objs.push({ type: 'rock', x: t.x, z: t.z, r: 2.6, mesh, index: i, matrix: _dummy.matrix.clone(), box, active: true, hits: 0, ch });
      });
      ch.group.add(mesh); ch.meshes.push(mesh);
    }

    // caixas de suprimentos
    if (rng() < 0.55) {
      const p = place(5);
      if (p) {
        const mesh = new THREE.InstancedMesh(this.crateGeo, this.crateMat, 1);
        _dummy.position.set(p[0], 0, p[1]); _dummy.rotation.set(0, rng() * 6.28, 0); _dummy.scale.setScalar(1); _dummy.updateMatrix();
        mesh.setMatrixAt(0, _dummy.matrix);
        mesh.castShadow = this.q.shadows; mesh.userData.shadow = true;
        ch.objs.push({ type: 'crate', x: p[0], z: p[1], r: 2.6, mesh, index: 0, matrix: _dummy.matrix.clone(), box: null, active: true, hits: 0, ch });
        ch.group.add(mesh); ch.meshes.push(mesh);
      }
    }

    // flores decorativas
    if (this.q.flowers) {
      const n = 28;
      const mesh = new THREE.InstancedMesh(this.flowerGeo, this.flowerMat, n);
      const pal = [0xff6f91, 0xffd23f, 0xffffff, 0xc77dff, 0xff9f43];
      for (let i = 0; i < n; i++) {
        _dummy.position.set(x0 + rng() * CHUNK, 0, z0 + rng() * CHUNK); _dummy.rotation.set(0, rng() * 6, 0);
        _dummy.scale.setScalar(0.8 + rng() * 0.8); _dummy.updateMatrix();
        mesh.setMatrixAt(i, _dummy.matrix);
        _color.set(pal[Math.floor(rng() * pal.length)]); mesh.setColorAt(i, _color);
      }
      ch.group.add(mesh); ch.meshes.push(mesh);
    }

    this.scene.add(ch.group);
    this.chunks.set(ch.key, ch);
    return ch;
  }

  _drop(ch) {
    ch.disposed = true;
    this.scene.remove(ch.group);
    for (const m of ch.meshes) m.dispose();
    this.chunks.delete(ch.key);
    this.depleted = this.depleted.filter((o) => o.ch !== ch);
  }

  // streaming de chunks ao redor do jogador. sync=true cria tudo de uma vez (tela de carregamento).
  update(px, pz, dt, sync) {
    this.time += dt;
    const R = this.q.radius;
    const ccx = Math.floor(px / CHUNK), ccz = Math.floor(pz / CHUNK);
    if (ccx !== this.pcx || ccz !== this.pcz) {
      this.pcx = ccx; this.pcz = ccz;
      this.queue.length = 0;
      for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
        const d2 = i * i + j * j;
        if (d2 > R * R + R * 0.5) continue;
        if (!this.chunks.has((ccx + i) + ',' + (ccz + j))) this.queue.push({ cx: ccx + i, cz: ccz + j, d2 });
      }
      this.queue.sort((a, b) => b.d2 - a.d2); // mais próximo no fim (pop)
      const lim = (R + 1.5) * (R + 1.5);
      for (const ch of [...this.chunks.values()]) {
        const dx = ch.cx - ccx, dz = ch.cz - ccz;
        if (dx * dx + dz * dz > lim) this._drop(ch);
      }
    }
    let budget = sync ? 9999 : 1;
    while (this.queue.length && budget-- > 0) {
      const c = this.queue.pop();
      if (!this.chunks.has(c.cx + ',' + c.cz)) this._gen(c.cx, c.cz);
    }
    // recuperação de recursos coletados
    if (this.depleted.length) {
      for (let i = this.depleted.length - 1; i >= 0; i--) {
        const o = this.depleted[i];
        if (this.time >= o.regrow) {
          o.active = true; o.hits = 0; if (o.box) o.box.active = true;
          o.mesh.setMatrixAt(o.index, o.matrix); o.mesh.instanceMatrix.needsUpdate = true;
          this.depleted.splice(i, 1);
        }
      }
    }
  }

  // caixas de colisão de árvores e pedras
  queryBoxes(minX, minZ, maxX, maxZ, out) {
    const i0 = Math.floor(minX / CHUNK), i1 = Math.floor(maxX / CHUNK);
    const j0 = Math.floor(minZ / CHUNK), j1 = Math.floor(maxZ / CHUNK);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const ch = this.chunks.get(i + ',' + j);
      if (!ch) continue;
      for (const b of ch.boxes) {
        if (b.active && b.x1 >= minX && b.x0 <= maxX && b.z1 >= minZ && b.z0 <= maxZ) out.push(b);
      }
    }
  }

  // objeto interativo mais próximo (árvore, pedra, caixa)
  nearestInteractable(x, z) {
    let best = null, bd = Infinity;
    const ccx = Math.floor(x / CHUNK), ccz = Math.floor(z / CHUNK);
    for (let i = ccx - 1; i <= ccx + 1; i++) for (let j = ccz - 1; j <= ccz + 1; j++) {
      const ch = this.chunks.get(i + ',' + j);
      if (!ch) continue;
      for (const o of ch.objs) {
        if (!o.active) continue;
        const d = Math.hypot(o.x - x, o.z - z);
        if (d < o.r && d < bd) { bd = d; best = o; }
      }
    }
    return best;
  }

  // retorna {mat, amount, depleted} ou {loot:true}
  interact(o) {
    if (!o || !o.active) return null;
    if (o.type === 'crate') {
      this._deplete(o, 150);
      return { loot: true };
    }
    o.hits++;
    const res = { mat: o.type === 'tree' ? 'wood' : 'brick', amount: 20, depleted: false };
    if (o.hits >= 7) { this._deplete(o, 80); res.depleted = true; }
    return res;
  }
  _deplete(o, secs) {
    o.active = false;
    if (o.box) o.box.active = false;
    o.mesh.setMatrixAt(o.index, ZERO_M);
    o.mesh.instanceMatrix.needsUpdate = true;
    o.regrow = this.time + secs;
    this.depleted.push(o);
  }
}

// ---------- céu, nuvens, luzes ----------
export function createEnvironment(scene) {
  scene.background = new THREE.Color(FOG_HEX);
  scene.fog = new THREE.Fog(FOG_HEX, 100, 190);

  const hemi = new THREE.HemisphereLight(0xbfe0ff, 0x6c9a4e, 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.3);
  sun.castShadow = true;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);
  const fxLight = new THREE.PointLight(0xffaa55, 0, 28, 2); // flashes e explosões
  scene.add(fxLight);

  // domo do céu (cores em sRGB direto, sem conversão)
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sunDir: { value: SUN_DIR.clone() } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 sunDir; varying vec3 vDir;
      void main(){
        float h = clamp(vDir.y, -0.2, 1.0);
        vec3 bottom = vec3(0.812, 0.902, 0.984);
        vec3 mid = vec3(0.55, 0.78, 0.98);
        vec3 top = vec3(0.22, 0.50, 0.90);
        vec3 c = mix(bottom, mid, smoothstep(-0.02, 0.22, h));
        c = mix(c, top, smoothstep(0.2, 0.85, h));
        float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
        c += vec3(1.0, 0.95, 0.8) * (pow(s, 900.0) * 2.0 + pow(s, 14.0) * 0.16);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 14), skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // nuvens: uma geometria mesclada, várias instâncias
  const rnd = mulberry32(99);
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    parts.push({ geo: g, color: 0xffffff, x: (i - 3) * 0.9 + (rnd() - 0.5), y: rnd() * 0.4, z: (rnd() - 0.5) * 1.2, sx: 1.1 + rnd() * 0.7, sy: 0.55 + rnd() * 0.25, sz: 1.0 + rnd() * 0.6 });
  }
  const cloudGeo = mergeColored(parts);
  {
    const p = cloudGeo.attributes.position, c = cloudGeo.attributes.color;
    for (let i = 0; i < p.count; i++) {
      const k = THREE.MathUtils.clamp((p.getY(i) + 0.6) / 1.6, 0, 1);
      c.setXYZ(i, 0.78 + 0.22 * k, 0.84 + 0.16 * k, 0.92 + 0.08 * k);
    }
  }
  const cloudMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, opacity: 0.96 });
  const NC = 26, W = 1300;
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, NC);
  clouds.frustumCulled = false;
  const cd = [];
  for (let i = 0; i < NC; i++) cd.push({ x: (rnd() - 0.5) * W, z: (rnd() - 0.5) * W, y: 130 + rnd() * 60, s: 22 + rnd() * 34, ry: rnd() * 6.28 });
  scene.add(clouds);

  let t = 0;
  const env = {
    hemi, sun, fxLight, sky, fog: scene.fog,
    quality(q, mobile) {
      sun.castShadow = q.shadows;
      sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      const A = q.shadowArea;
      Object.assign(sun.shadow.camera, { left: -A, right: A, top: A, bottom: -A, near: 1, far: 240 });
      sun.shadow.camera.updateProjectionMatrix();
      const far = q.radius * CHUNK * 0.98;
      scene.fog.near = far * 0.5; scene.fog.far = far;
    },
    update(dt, cam, target) {
      t += dt;
      sky.position.copy(cam.position);
      sun.target.position.set(target.x, 0, target.z);
      sun.position.set(target.x + SUN_DIR.x * 110, SUN_DIR.y * 110, target.z + SUN_DIR.z * 110);
      for (let i = 0; i < NC; i++) {
        const c = cd[i];
        let x = c.x + t * 4, z = c.z + t * 1.5;
        x = ((((x - cam.position.x + W / 2) % W) + W) % W) - W / 2 + cam.position.x;
        z = ((((z - cam.position.z + W / 2) % W) + W) % W) - W / 2 + cam.position.z;
        _dummy.position.set(x, c.y, z); _dummy.rotation.set(0, c.ry, 0); _dummy.scale.setScalar(c.s); _dummy.updateMatrix();
        clouds.setMatrixAt(i, _dummy.matrix);
      }
      clouds.instanceMatrix.needsUpdate = true;
      if (fxLight.intensity > 0) { fxLight.intensity = Math.max(0, fxLight.intensity - dt * 160); }
    },
    flash(x, y, z, intensity) { fxLight.position.set(x, y, z); fxLight.intensity = intensity; },
  };
  return env;
}
