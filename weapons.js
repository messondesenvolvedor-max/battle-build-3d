// weapons.js — modelos 3D das armas, estado de munição/recarga e efeitos visuais (tiros, impactos, explosões).
import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER } from './shared.js';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map();
function lam(color) {
  let m = matCache.get(color);
  if (!m) { m = new THREE.MeshLambertMaterial({ color }); matCache.set(color, m); }
  return m;
}
const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const flashGeo = new THREE.PlaneGeometry(0.34, 0.34);

// partes: [largura, altura, profundidade, x, y, z, cor] — a arma aponta para +z, origem na empunhadura
const DARK = 0x22262d, METAL = 0x8a93a0, WOOD = 0x7a5230, ACCENT = 0xffc24a;
const MODELS = {
  pistol: { muzzle: [0, 0.03, 0.3], parts: (c) => [[0.05, 0.09, 0.22, 0, 0.02, 0.11, c], [0.045, 0.13, 0.055, 0, -0.08, 0.02, DARK], [0.03, 0.03, 0.08, 0, 0.03, 0.26, METAL], [0.02, 0.02, 0.02, 0, 0.075, 0.2, ACCENT]] },
  smg: { muzzle: [0, 0.03, 0.5], parts: (c) => [[0.06, 0.1, 0.36, 0, 0.02, 0.17, c], [0.04, 0.22, 0.06, 0, -0.15, 0.12, DARK], [0.045, 0.12, 0.05, 0, -0.08, 0.02, DARK], [0.03, 0.03, 0.14, 0, 0.03, 0.43, METAL], [0.05, 0.05, 0.12, 0, 0.08, 0.18, DARK]] },
  rifle: { muzzle: [0, 0.04, 0.88], parts: (c) => [[0.07, 0.11, 0.55, 0, 0.02, 0.25, c], [0.035, 0.035, 0.32, 0, 0.04, 0.7, METAL], [0.06, 0.13, 0.22, 0, -0.01, -0.12, DARK], [0.05, 0.2, 0.08, 0, -0.14, 0.18, DARK], [0.04, 0.05, 0.16, 0, 0.1, 0.24, METAL], [0.045, 0.12, 0.05, 0, -0.09, 0.02, DARK]] },
  shotgun: { muzzle: [0, 0.04, 0.82], parts: (c) => [[0.07, 0.1, 0.5, 0, 0.02, 0.22, c], [0.05, 0.05, 0.42, 0, 0.05, 0.6, METAL], [0.09, 0.07, 0.2, 0, -0.03, 0.4, WOOD], [0.06, 0.13, 0.24, 0, -0.01, -0.14, WOOD], [0.045, 0.12, 0.05, 0, -0.09, 0.02, DARK]] },
  sniper: { muzzle: [0, 0.04, 1.2], parts: (c) => [[0.065, 0.11, 0.7, 0, 0.02, 0.3, c], [0.03, 0.03, 0.55, 0, 0.04, 0.95, METAL], [0.06, 0.14, 0.26, 0, -0.01, -0.2, DARK], [0.05, 0.05, 0.3, 0, 0.115, 0.3, DARK], [0.058, 0.058, 0.04, 0, 0.115, 0.46, 0x66ccff], [0.04, 0.16, 0.07, 0, -0.12, 0.22, DARK], [0.045, 0.12, 0.05, 0, -0.09, 0.02, DARK]] },
  launcher: { muzzle: [0, 0.06, 0.95], parts: (c) => [[0.15, 0.15, 0.8, 0, 0.06, 0.35, c], [0.2, 0.2, 0.1, 0, 0.06, 0.78, DARK], [0.05, 0.15, 0.06, 0, -0.1, 0.15, DARK], [0.05, 0.06, 0.12, 0, 0.18, 0.3, METAL], [0.17, 0.17, 0.04, 0, 0.06, -0.05, ACCENT]] },
  build: { muzzle: [0, 0.2, 0.5], parts: () => [[0.05, 0.05, 0.42, 0, 0, 0.15, WOOD], [0.16, 0.14, 0.1, 0, 0.0, 0.4, 0x9aa7b5], [0.05, 0.09, 0.05, 0, 0, 0.45, ACCENT]] },
};

export function createWeaponModel(id) {
  const def = MODELS[id] || MODELS.pistol;
  const color = (WEAPONS[id] && WEAPONS[id].color) || 0x777777;
  const g = new THREE.Group();
  for (const p of def.parts(color)) {
    const m = new THREE.Mesh(boxGeo, lam(p[6]));
    m.scale.set(p[0], p[1], p[2]); m.position.set(p[3], p[4], p[5]);
    m.castShadow = true;
    g.add(m);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(def.muzzle[0], def.muzzle[1], def.muzzle[2]);
  g.add(muzzle);
  const flash = new THREE.Group();
  const a = new THREE.Mesh(flashGeo, flashMat);
  const b = new THREE.Mesh(flashGeo, flashMat); b.rotation.y = Math.PI / 2;
  const c = new THREE.Mesh(flashGeo, flashMat); c.rotation.x = Math.PI / 2;
  flash.add(a, b, c);
  flash.position.copy(muzzle.position);
  flash.position.z += 0.12;
  flash.visible = false;
  g.add(flash);
  g.userData = { muzzle, flash, flashT: 0, id };
  return g;
}

export function weaponFlash(model, dur = 0.05) {
  if (!model || !model.userData.flash) return;
  model.userData.flash.visible = true;
  model.userData.flash.rotation.z = Math.random() * 3;
  model.userData.flash.scale.setScalar(0.8 + Math.random() * 0.7);
  model.userData.flashT = dur;
}
export function weaponTick(model, dt) {
  const u = model && model.userData;
  if (u && u.flashT > 0) { u.flashT -= dt; if (u.flashT <= 0) u.flash.visible = false; }
}

// ---------- estado das armas do jogador local ----------
export class WeaponSystem {
  constructor() {
    this.cur = 'rifle';
    this.ammo = {};
    for (const id of WEAPON_ORDER) this.ammo[id] = { mag: WEAPONS[id].mag, reserve: WEAPONS[id].reserve };
    this.cd = 0; this.reloadT = 0; this.switchT = 0;
    this.hooks = { fire() {}, change() {}, reloadStart() {}, reloadEnd() {}, empty() {} };
  }
  get wp() { return WEAPONS[this.cur] || null; }
  get a() { return this.ammo[this.cur] || null; }
  get reloading() { return this.reloadT > 0; }
  select(id) {
    if (id === this.cur) return;
    this.cur = id; this.reloadT = 0; this.switchT = 0.28;
    this.hooks.change();
  }
  reload() {
    const wp = this.wp, a = this.a;
    if (!wp || !a || this.reloadT > 0 || a.mag >= wp.mag || a.reserve <= 0) return;
    this.reloadT = wp.reload;
    this.hooks.reloadStart(wp);
    this.hooks.change();
  }
  addAmmoPack() {
    for (const id of WEAPON_ORDER) {
      const wp = WEAPONS[id];
      this.ammo[id].reserve = Math.min(wp.reserve * 3, this.ammo[id].reserve + Math.ceil(wp.mag * 1.5));
    }
    this.hooks.change();
  }
  resetAll() {
    for (const id of WEAPON_ORDER) { this.ammo[id].mag = WEAPONS[id].mag; this.ammo[id].reserve = WEAPONS[id].reserve; }
    this.cd = 0; this.reloadT = 0;
    this.hooks.change();
  }
  update(dt, held, pressed, canAct) {
    this.cd = Math.max(0, this.cd - dt);
    this.switchT = Math.max(0, this.switchT - dt);
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        this.reloadT = 0;
        const wp = this.wp, a = this.a;
        const take = Math.min(wp.mag - a.mag, a.reserve);
        a.mag += take; a.reserve -= take;
        this.hooks.reloadEnd(wp); this.hooks.change();
      }
    }
    if (!canAct || !this.wp) return;
    const wp = this.wp, a = this.a;
    const want = wp.auto ? held : pressed;
    if (want && this.cd <= 0 && this.switchT <= 0 && this.reloadT <= 0) {
      if (a.mag > 0) { a.mag--; this.cd = wp.interval; this.hooks.fire(wp); this.hooks.change(); }
      else if (a.reserve > 0) this.reload();
      else if (pressed) this.hooks.empty();
    }
  }
}

// ---------- efeitos visuais ----------
const _d = new THREE.Object3D();
const _c = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class FX {
  constructor(scene, env) {
    this.scene = scene; this.env = env;
    this.onShake = null;
    // rastros de tiro
    this.tracerMat = new THREE.MeshBasicMaterial({ color: 0xfff0b0 });
    this.tracers = [];
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(boxGeo, this.tracerMat);
      m.visible = false; m.frustumCulled = false;
      scene.add(m);
      this.tracers.push({ m, life: 0, max: 0.1, w: 0.03 });
    }
    this.tcur = 0;
    // partículas (um único InstancedMesh)
    this.maxP = 360;
    this.pm = new THREE.InstancedMesh(boxGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), this.maxP);
    this.pm.frustumCulled = false;
    this.P = [];
    for (let i = 0; i < this.maxP; i++) {
      this.pm.setMatrixAt(i, ZERO); this.pm.setColorAt(i, _c.set(0xffffff));
      this.P.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.1, g: 0, live: false });
    }
    this.pcur = 0;
    scene.add(this.pm);
    // esferas de explosão
    this.blasts = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; scene.add(m);
      this.blasts.push({ m, life: 0, max: 0.45, r: 5 });
    }
    this.bcur = 0;
    // projéteis do lançador
    this.proj = new Map();
    this.projGeo = new THREE.SphereGeometry(0.2, 10, 8);
    this.projMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a });
  }

  tracer(o, e, width = 0.035) {
    const dx = e[0] - o[0], dy = e[1] - o[1], dz = e[2] - o[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1.2) return;
    const t = this.tracers[this.tcur]; this.tcur = (this.tcur + 1) % this.tracers.length;
    t.m.visible = true;
    t.m.position.set(o[0] + dx / 2, o[1] + dy / 2, o[2] + dz / 2);
    t.m.lookAt(e[0], e[1], e[2]);
    t.life = t.max; t.w = width;
    t.m.scale.set(width, width, len);
  }

  spawn(x, y, z, vx, vy, vz, color, size, life, g) {
    const i = this.pcur; this.pcur = (this.pcur + 1) % this.maxP;
    const p = this.P[i];
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.life = life; p.max = life; p.size = size; p.g = g; p.live = true;
    this.pm.setColorAt(i, _c.set(color));
    this.pm.instanceColor.needsUpdate = true;
  }
  burst(x, y, z, color, n, speed, size, life, g = 14, up = 0.5) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = speed * (0.35 + Math.random() * 0.65);
      this.spawn(x, y, z, Math.cos(a) * s, (Math.random() * 0.8 + up) * s, Math.sin(a) * s, color, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.6), g);
    }
  }
  // code: 1 chão, 2 construção, 3 jogador
  impact(code, x, y, z) {
    if (code === 1) { this.burst(x, y + 0.05, z, 0x8a6a3a, 5, 3.2, 0.09, 0.6); this.burst(x, y + 0.05, z, 0x5aa845, 3, 2.6, 0.07, 0.5); }
    else if (code === 2) { this.burst(x, y, z, 0xe0bf86, 6, 4.2, 0.09, 0.55); this.burst(x, y, z, 0xffe9a0, 3, 6, 0.05, 0.2, 0); }
    else if (code === 3) { this.burst(x, y, z, 0xff4d6d, 6, 3.6, 0.1, 0.5); this.burst(x, y, z, 0xffffff, 3, 5, 0.05, 0.2, 0); }
  }
  explosion(x, y, z, r) {
    this.burst(x, y + 0.3, z, 0xff8a2a, 22, 11, 0.32, 0.8, 8, 0.8);
    this.burst(x, y + 0.3, z, 0xffd23f, 16, 14, 0.2, 0.6, 6, 0.6);
    this.burst(x, y + 0.5, z, 0x555a62, 16, 6, 0.45, 1.3, -1, 1.0);
    this.burst(x, y + 0.2, z, 0x8a6a3a, 10, 8, 0.25, 0.9, 12, 1.0);
    const b = this.blasts[this.bcur]; this.bcur = (this.bcur + 1) % this.blasts.length;
    b.m.visible = true; b.m.position.set(x, y + 0.5, z); b.life = b.max; b.r = Math.max(r, 3);
    this.env.flash(x, y + 2, z, 380);
    if (this.onShake) this.onShake(x, y, z, r);
  }
  muzzleLight(x, y, z) { this.env.flash(x, y, z, 14); }

  addProjectile(id, o, v) {
    const m = new THREE.Mesh(this.projGeo, this.projMat);
    m.position.set(o[0], o[1], o[2]);
    this.scene.add(m);
    this.proj.set(id, { m, x: o[0], y: o[1], z: o[2], vx: v[0], vy: v[1], vz: v[2], t: 0 });
  }
  removeProjectile(id) {
    const p = this.proj.get(id);
    if (!p) return;
    this.scene.remove(p.m);
    this.proj.delete(id);
  }

  update(dt) {
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        if (t.life <= 0) t.m.visible = false;
        else { const k = t.life / t.max; t.m.scale.x = t.m.scale.y = t.w * k; }
      }
    }
    let dirty = false;
    for (let i = 0; i < this.maxP; i++) {
      const p = this.P[i];
      if (!p.live) continue;
      p.life -= dt;
      if (p.life <= 0) { p.live = false; this.pm.setMatrixAt(i, ZERO); dirty = true; continue; }
      p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.02 && p.g > 0) { p.y = 0.02; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
      const s = p.size * (0.3 + 0.7 * (p.life / p.max));
      _d.position.set(p.x, p.y, p.z); _d.rotation.set(0, 0, 0); _d.scale.set(s, s, s); _d.updateMatrix();
      this.pm.setMatrixAt(i, _d.matrix); dirty = true;
    }
    if (dirty) this.pm.instanceMatrix.needsUpdate = true;
    for (const b of this.blasts) {
      if (b.life > 0) {
        b.life -= dt;
        const k = 1 - Math.max(0, b.life) / b.max;
        b.m.scale.setScalar(b.r * (0.25 + 0.75 * Math.sqrt(k)));
        b.m.material.opacity = Math.max(0, 0.75 * (1 - k));
        if (b.life <= 0) b.m.visible = false;
      }
    }
    const wp = WEAPONS.launcher;
    for (const p of this.proj.values()) {
      p.vy -= wp.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.m.position.set(p.x, p.y, p.z);
      p.t += dt;
      if (p.t > 0.02) { p.t = 0; this.spawn(p.x, p.y, p.z, (Math.random() - 0.5) * 1.5, Math.random() * 1.2, (Math.random() - 0.5) * 1.5, Math.random() < 0.5 ? 0xff9a3a : 0x888d96, 0.16, 0.45, 0); }
    }
  }
}
