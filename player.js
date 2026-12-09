// player.js — personagem estilizado, animações, jogador local, câmera em terceira pessoa e jogadores remotos.
import * as THREE from 'three';
import { PLAYER, WEAPON_ORDER, moveCharacter, clamp, wrapAngle } from './shared.js';
import { createWeaponModel, weaponTick, weaponFlash } from './weapons.js';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const sphGeo = new THREE.SphereGeometry(0.5, 14, 10);
const matCache = new Map();
function lam(c) {
  const key = typeof c === 'number' ? c : c.getHex();
  let m = matCache.get(key);
  if (!m) { m = new THREE.MeshLambertMaterial({ color: key }); matCache.set(key, m); }
  return m;
}

// ---------- personagem ----------
export function createCharacter(hue) {
  const h = (hue % 360) / 360;
  const shirt = new THREE.Color().setHSL(h, 0.7, 0.52);
  const pants = new THREE.Color().setHSL((h + 0.55) % 1, 0.3, 0.3);
  const cap = new THREE.Color().setHSL((h + 0.08) % 1, 0.8, 0.45);
  const skin = 0xf2c9a0, dark = 0x2b2f3a;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const add = (parent, geo, color, sx, sy, sz, x, y, z) => {
    const m = new THREE.Mesh(geo, lam(color));
    m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = true;
    parent.add(m);
    return m;
  };
  add(body, boxGeo, shirt, 0.58, 0.62, 0.34, 0, 1.08, 0);        // tronco
  add(body, boxGeo, dark, 0.6, 0.1, 0.36, 0, 0.8, 0);              // cinto
  add(body, boxGeo, dark, 0.38, 0.5, 0.2, 0, 1.1, -0.27);          // mochila
  const head = new THREE.Group(); head.position.set(0, 1.4, 0); body.add(head);
  add(head, sphGeo, skin, 0.46, 0.48, 0.46, 0, 0.22, 0);
  add(head, boxGeo, cap, 0.5, 0.14, 0.5, 0, 0.4, 0);
  add(head, boxGeo, cap, 0.4, 0.05, 0.24, 0, 0.36, 0.3);           // aba do boné
  add(head, boxGeo, dark, 0.07, 0.1, 0.04, -0.1, 0.24, 0.22);
  add(head, boxGeo, dark, 0.07, 0.1, 0.04, 0.1, 0.24, 0.22);
  const mkLeg = (x) => {
    const g = new THREE.Group(); g.position.set(x, 0.74, 0); body.add(g);
    add(g, boxGeo, pants, 0.25, 0.7, 0.27, 0, -0.35, 0);
    add(g, boxGeo, dark, 0.27, 0.1, 0.36, 0, -0.7, 0.04);
    return g;
  };
  const mkArm = (x) => {
    const g = new THREE.Group(); g.position.set(x, 1.34, 0); body.add(g);
    add(g, boxGeo, shirt, 0.2, 0.46, 0.2, 0, -0.22, 0);
    add(g, boxGeo, skin, 0.17, 0.17, 0.17, 0, -0.52, 0);
    return g;
  };
  // de frente (+z), a direita do personagem é -x
  const legR = mkLeg(-0.15), legL = mkLeg(0.15);
  const armR = mkArm(-0.4), armL = mkArm(0.4);
  const hand = new THREE.Object3D(); hand.position.set(0, -0.55, 0); armR.add(hand);
  return { root, body, head, legL, legR, armL, armR, hand, weapon: null, weaponId: null, s: { phase: 0, kick: 0, fireT: 0, dead: 0 } };
}

export function setCharWeapon(ch, id) {
  if (ch.weaponId === id) return;
  if (ch.weapon) ch.hand.remove(ch.weapon);
  const m = createWeaponModel(id);
  m.rotation.x = Math.PI / 2;
  m.position.set(0, -0.02, 0.02);
  ch.hand.add(m);
  ch.weapon = m; ch.weaponId = id;
}

export function animateCharacter(ch, dt, s) {
  const st = ch.s;
  st.phase += dt * (2.5 + s.speed * 1.25);
  const move = clamp(s.speed / 6, 0, 1);
  const sw = Math.sin(st.phase) * 0.95 * move;
  st.kick = Math.max(0, st.kick - dt * 7);
  st.fireT = Math.max(0, st.fireT - dt);
  const air = !s.onGround;
  ch.legL.rotation.x = air ? 0.65 : sw;
  ch.legR.rotation.x = air ? -0.45 : -sw;
  ch.body.position.y = air ? 0 : Math.abs(Math.sin(st.phase)) * 0.06 * move;
  ch.body.rotation.x = clamp(s.speed / 9, 0, 1) * 0.12;
  const p = clamp(s.pitch, -1, 1);
  ch.head.rotation.x = -p * 0.55;
  const raised = s.aim || st.fireT > 0;
  if (s.building) {
    ch.armR.rotation.x = -1.05 - p * 0.4 + Math.sin(st.phase * 0.5) * 0.05; ch.armL.rotation.x = -0.9; ch.armL.rotation.z = -0.2;
  } else if (raised) {
    ch.armR.rotation.x = -1.5 - p * 0.9 + st.kick; ch.armL.rotation.x = -1.4 - p * 0.9; ch.armL.rotation.z = -0.4;
  } else {
    ch.armR.rotation.x = -0.75 + sw * 0.2; ch.armL.rotation.x = -sw * 0.9; ch.armL.rotation.z = 0;
  }
  st.dead += ((s.dead ? 1 : 0) - st.dead) * (1 - Math.exp(-dt * 6));
  ch.root.rotation.x = -st.dead * 1.5;
  weaponTick(ch.weapon, dt);
}

// ---------- jogador local ----------
export class LocalPlayer {
  constructor(scene, hue) {
    this.scene = scene;
    this.x = 0; this.y = 0; this.z = 0; this.vx = 0; this.vy = 0; this.vz = 0; this.onGround = true;
    this.yaw = 0; this.pitch = 0; this.modelYaw = 0;
    this.speed = 0; this.alive = true; this.climb = null;
    this.char = createCharacter(hue || 200);
    scene.add(this.char.root);
  }
  setHue(hue) {
    this.scene.remove(this.char.root);
    this.char = createCharacter(hue);
    this.scene.add(this.char.root);
  }
  teleport(x, y, z) { this.x = x; this.y = y; this.z = z; this.vx = this.vy = this.vz = 0; this.climb = null; }
  startClimb(tower) {
    this.climb = { x: tower.cx, z: tower.cz + 1.45, top: tower.cy + 12 };
    this.vx = this.vz = this.vy = 0;
  }
  // input: {moveX, moveY, lookX, lookY, sprint, jump}; ctx: {query, aiming, firing, building, lookSens, canMove}
  update(dt, input, ctx) {
    this.yaw -= input.lookX * ctx.lookSens;
    this.pitch = clamp(this.pitch - input.lookY * ctx.lookSens, -1.35, 1.4);
    const px = this.x, pz = this.z;
    if (this.alive && this.climb) {
      const c = this.climb;
      this.x += (c.x - this.x) * Math.min(1, dt * 10); this.z += (c.z - this.z) * Math.min(1, dt * 10);
      this.y += 5.5 * dt;
      this.onGround = false;
      if (input.jump) { this.climb = null; this.vy = 5; } else if (this.y >= c.top) { this.y = c.top; this.climb = null; this.vy = 0; this.onGround = true; }
    } else if (this.alive && ctx.canMove) {
      let mx = input.moveX, my = input.moveY;
      const len = Math.hypot(mx, my);
      if (len > 1) { mx /= len; my /= len; }
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      const wx = sy * my - cy * mx, wz = cy * my + sy * mx;
      let sp = PLAYER.walk;
      if (input.sprint && my > 0.2 && !ctx.aiming) sp = PLAYER.run;
      if (ctx.aiming) sp *= 0.6;
      moveCharacter(this, wx * sp, wz * sp, input.jump, dt, ctx.query);
    } else {
      moveCharacter(this, 0, 0, false, dt, ctx.query);
    }
    this.speed = Math.hypot(this.x - px, this.z - pz) / Math.max(dt, 1e-3);
    if (this.speed > 30) this.speed = 0;
    // direção do modelo
    const face = ctx.aiming || ctx.firing || ctx.building;
    let target = this.modelYaw, rate = 12;
    if (face) { target = this.yaw; rate = 20; }
    else if (this.speed > 0.6) target = Math.atan2(this.vx, this.vz);
    this.modelYaw += wrapAngle(target - this.modelYaw) * (1 - Math.exp(-dt * rate));
    const ch = this.char;
    ch.root.position.set(this.x, this.y + ch.s.dead * 0.18, this.z);
    ch.root.rotation.y = this.modelYaw;
    animateCharacter(ch, dt, { speed: this.speed, onGround: this.onGround, aim: ctx.aiming, building: ctx.building, dead: !this.alive, pitch: this.pitch });
  }
  eye() { return [this.x, this.y + 1.45, this.z]; }
}

// ---------- câmera em terceira pessoa ----------
export class ThirdPersonCamera {
  constructor(camera) {
    this.cam = camera;
    this.pos = new THREE.Vector3();
    this.fwd = [0, 0, 1];
    this.head = [0, 1.5, 0];
    this.dist = 4.6; this.shoulder = 0.75;
    this.curDist = 4.6; this.curSh = 0.75;
    this.kick = 0; this.fy = 0; this.init = false; this.first = true;
    this.shake = 0;
  }
  update(dt, lp, o) {
    const yaw = lp.yaw;
    const pitch = clamp(lp.pitch + this.kick, -1.45, 1.45);
    this.kick *= Math.exp(-dt * 6);
    const cp = Math.cos(pitch);
    const fx = Math.sin(yaw) * cp, fy = Math.sin(pitch), fz = Math.cos(yaw) * cp;
    const rx = -Math.cos(yaw), rz = Math.sin(yaw);
    if (!this.init) { this.fy = lp.y; this.init = true; }
    this.fy += (lp.y - this.fy) * (1 - Math.exp(-dt * 10));
    const hx = lp.x, hy = this.fy + 1.55, hz = lp.z;
    this.head = [lp.x, lp.y + 1.5, lp.z];
    const k = 1 - Math.exp(-dt * 14);
    this.curDist += ((o.scoped ? 0.05 : o.aiming ? 2.7 : this.dist) - this.curDist) * k;
    this.curSh += ((o.scoped ? 0 : o.aiming ? 0.55 : this.shoulder) - this.curSh) * k;
    const px = hx + rx * this.curSh, py = hy, pz = hz + rz * this.curSh;
    const d = this.curDist;
    const dx = -fx * d, dy = -fy * d + 0.15, dz = -fz * d;
    const L = Math.hypot(dx, dy, dz) || 0.001;
    let t = L;
    if (o.store && L > 0.2) {
      const h = o.store.raycast([px, py, pz], [dx / L, dy / L, dz / L], L);
      if (h) t = Math.max(0.3, h.t - 0.3);
    }
    if (py + dy < 0.25 && py > 0.25 && dy < 0) t = Math.min(t, Math.max(0.3, ((py - 0.25) / -dy) * L));
    const tx = px + (dx / L) * t, ty = Math.max(0.2, py + (dy / L) * t), tz = pz + (dz / L) * t;
    const kk = t < L ? 1 : 1 - Math.exp(-dt * 40);
    if (this.first) { this.pos.set(tx, ty, tz); this.first = false; }
    else {
      this.pos.x += (tx - this.pos.x) * kk;
      this.pos.y += (ty - this.pos.y) * kk;
      this.pos.z += (tz - this.pos.z) * kk;
    }
    let sx = 0, sy2 = 0;
    if (this.shake > 0.001) { sx = (Math.random() - 0.5) * this.shake; sy2 = (Math.random() - 0.5) * this.shake; this.shake *= Math.exp(-dt * 7); }
    this.cam.position.set(this.pos.x + sx, this.pos.y + sy2, this.pos.z);
    this.cam.lookAt(this.pos.x + fx + sx, this.pos.y + fy + sy2, this.pos.z + fz);
    this.fwd = [fx, fy, fz];
    if (Math.abs(this.cam.fov - o.fov) > 0.02) {
      this.cam.fov += (o.fov - this.cam.fov) * (1 - Math.exp(-dt * 12));
      this.cam.updateProjectionMatrix();
    }
  }
  // raio de mira: parte do ponto da linha de visão mais próximo da cabeça (ignora coisas atrás do jogador)
  aimRay() {
    const f = this.fwd, c = this.cam.position, h = this.head;
    const s = Math.max(0.3, (h[0] - c.x) * f[0] + (h[1] - c.y) * f[1] + (h[2] - c.z) * f[2]);
    return { o: [c.x + f[0] * s, c.y + f[1] * s, c.z + f[2] * s], d: [f[0], f[1], f[2]] };
  }
}

// ---------- jogadores remotos ----------
function makeTag(name) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, fog: false }));
  sprite.scale.set(2.3, 0.575, 1);
  sprite.renderOrder = 20;
  const draw = (hp, sh) => {
    g.clearRect(0, 0, 256, 64);
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.beginPath(); g.roundRect ? g.roundRect(4, 4, 248, 56, 14) : g.rect(4, 4, 248, 56); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 24px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(name, 128, 30);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(28, 40, 200, 9);
    g.fillStyle = hp > 50 ? '#4ade80' : hp > 25 ? '#facc15' : '#f87171';
    g.fillRect(28, 40, 2 * clamp(hp, 0, 100), 9);
    if (sh > 0) { g.fillStyle = '#5cc8ff'; g.fillRect(28, 36, 2 * clamp(sh, 0, 100), 4); }
    tex.needsUpdate = true;
  };
  return { sprite, draw, tex };
}

export class RemotePlayer {
  constructor(scene, info) {
    this.scene = scene;
    this.id = info.id; this.name = info.name; this.bot = !!info.bot; this.color = info.color;
    this.char = createCharacter(info.color);
    scene.add(this.char.root);
    this.x = this.tx = info.x || 0; this.y = this.ty = info.y || 0; this.z = this.tz = info.z || 0;
    this.yaw = this.tyaw = info.yaw || 0; this.pitch = 0; this.speed = 0;
    this.hp = info.hp == null ? 100 : info.hp; this.sh = info.sh || 0; this.alive = info.alive !== false;
    this.flags = 9; this.kills = info.kills || 0; this.deaths = info.deaths || 0;
    this.w = info.w || 'rifle';
    setCharWeapon(this.char, this.w);
    this.tag = makeTag(this.name);
    this.tag.sprite.position.set(0, 2.45, 0);
    this.char.root.add(this.tag.sprite);
    this.tag.draw(this.hp, this.sh);
    this.tagKey = this.hp + ':' + this.sh;
  }
  // [id,x,y,z,my,pitch,hp,sh,flags,wIdx,kills,deaths,sp]
  snap(a) {
    this.tx = a[1]; this.ty = a[2]; this.tz = a[3]; this.tyaw = a[4]; this.pitch = a[5];
    this.hp = a[6]; this.sh = a[7]; this.flags = a[8];
    const w = WEAPON_ORDER[a[9]];
    if (w && w !== this.w) { this.w = w; setCharWeapon(this.char, w); }
    this.kills = a[10]; this.deaths = a[11]; this.speed = a[12];
    this.alive = !!(a[8] & 8);
  }
  fire() { weaponFlash(this.char.weapon); this.char.s.fireT = 0.7; this.char.s.kick = 0.3; }
  muzzleWorld(out) {
    const m = this.char.weapon && this.char.weapon.userData.muzzle;
    if (!m) { out.set(this.x, this.y + 1.4, this.z); return out; }
    return m.getWorldPosition(out);
  }
  update(dt, camPos) {
    const k = 1 - Math.exp(-dt * 14);
    if (Math.hypot(this.tx - this.x, this.tz - this.z) > 12) { this.x = this.tx; this.y = this.ty; this.z = this.tz; }
    this.x += (this.tx - this.x) * k; this.y += (this.ty - this.y) * k; this.z += (this.tz - this.z) * k;
    this.yaw += wrapAngle(this.tyaw - this.yaw) * (1 - Math.exp(-dt * 14));
    const ch = this.char;
    ch.root.position.set(this.x, this.y + ch.s.dead * 0.18, this.z);
    ch.root.rotation.y = this.yaw;
    const f = this.flags;
    animateCharacter(ch, dt, { speed: this.speed, onGround: !!(f & 1), aim: !!(f & 2), building: !!(f & 4), dead: !this.alive, pitch: this.pitch });
    if (f & 16) ch.s.fireT = Math.max(ch.s.fireT, 0.3);
    const key = this.hp + ':' + this.sh;
    if (key !== this.tagKey) { this.tagKey = key; this.tag.draw(this.hp, this.sh); }
    const dx = this.x - camPos.x, dz = this.z - camPos.z;
    this.tag.sprite.visible = this.alive && dx * dx + dz * dz < 90 * 90;
  }
  dispose() {
    this.scene.remove(this.char.root);
    this.tag.tex.dispose();
    this.tag.sprite.material.dispose();
  }
}
