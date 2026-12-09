// shared.js — regras do jogo compartilhadas entre o cliente (navegador) e o servidor (Node.js).
// Não depende de DOM nem de Three.js: física do personagem, peças de construção, armas e colisões.

export const GRID = 4;            // tamanho horizontal de uma célula de construção (m)
export const LEVEL_H = 4;         // altura de um andar (m)
export const CHUNK = 64;          // tamanho de um chunk do mundo (m)
export const WORLD_SEED = 20240611;
export const MAX_PIECES = 3500;
export const BUILD_RANGE = 28;

export const PLAYER = {
  radius: 0.4, height: 1.8, eye: 1.62,
  maxHp: 100, maxShield: 100,
  walk: 5.2, run: 8.6, jump: 8.6, gravity: 26,
  step: 0.55, snap: 0.6,
};

export const MATS = {
  wood:  { id: 'wood',  name: 'Madeira', color: 0xc9964a, hp: 150 },
  brick: { id: 'brick', name: 'Pedra',   color: 0xb5604a, hp: 300 },
  metal: { id: 'metal', name: 'Metal',   color: 0x9fb0c2, hp: 450 },
};
export const MAT_LIST = ['wood', 'brick', 'metal'];

export const PIECES = {
  wall:     { id: 'wall',     name: 'Parede',     cost: 10, hpMul: 1 },
  floor:    { id: 'floor',    name: 'Piso',       cost: 10, hpMul: 1 },
  ramp:     { id: 'ramp',     name: 'Rampa',      cost: 10, hpMul: 1 },
  stairs:   { id: 'stairs',   name: 'Escada',     cost: 10, hpMul: 1 },
  roof:     { id: 'roof',     name: 'Telhado',    cost: 10, hpMul: 1 },
  tower:    { id: 'tower',    name: 'Torre',      cost: 40, hpMul: 2 },
  platform: { id: 'platform', name: 'Plataforma', cost: 30, hpMul: 1.5 },
};
export const PIECE_LIST = ['wall', 'floor', 'ramp', 'stairs', 'roof', 'tower', 'platform'];
export const VARIANTS = { wall: 4, floor: 2 };
export const VARIANT_NAMES = { wall: ['Sólida', 'Porta', 'Janela', 'Arco'], floor: ['Sólido', 'Buraco'] };

export const WEAPONS = {
  pistol:   { id: 'pistol',   name: 'Pistola',           slot: 1, dmg: 26, interval: 0.22,  mag: 12, reserve: 84,  reload: 1.2, spread: 0.012, aimSpread: 0.003,  range: 120, auto: false, pellets: 1, head: 2.0, bmul: 0.6, recoil: 0.012, zoom: 1.25, color: 0x2f3542 },
  rifle:    { id: 'rifle',    name: 'Rifle de Assalto',  slot: 2, dmg: 21, interval: 0.11,  mag: 30, reserve: 150, reload: 2.1, spread: 0.020, aimSpread: 0.005,  range: 170, auto: true,  pellets: 1, head: 2.0, bmul: 0.7, recoil: 0.010, zoom: 1.35, color: 0x3a4a3a },
  shotgun:  { id: 'shotgun',  name: 'Escopeta',          slot: 3, dmg: 11, interval: 0.85,  mag: 5,  reserve: 30,  reload: 2.6, spread: 0.075, aimSpread: 0.055,  range: 45,  auto: false, pellets: 8, head: 1.5, bmul: 0.8, recoil: 0.05,  zoom: 1.2,  color: 0x6a4a2a },
  sniper:   { id: 'sniper',   name: 'Rifle de Precisão', slot: 4, dmg: 88, interval: 1.4,   mag: 4,  reserve: 20,  reload: 3.0, spread: 0.02,  aimSpread: 0.0003, range: 400, auto: false, pellets: 1, head: 2.0, bmul: 1.0, recoil: 0.06,  zoom: 5.0,  color: 0x1f2a44 },
  smg:      { id: 'smg',      name: 'Submetralhadora',   slot: 6, dmg: 14, interval: 0.075, mag: 30, reserve: 180, reload: 1.7, spread: 0.032, aimSpread: 0.012,  range: 90,  auto: true,  pellets: 1, head: 1.6, bmul: 0.6, recoil: 0.008, zoom: 1.3,  color: 0x4a2f55 },
  launcher: { id: 'launcher', name: 'Lançador',          slot: 7, dmg: 85, interval: 1.1,   mag: 2,  reserve: 10,  reload: 2.6, spread: 0.0,   aimSpread: 0.0,    range: 200, auto: false, pellets: 1, head: 1.0, bmul: 3.5, recoil: 0.04,  zoom: 1.3,  color: 0x7a2a2a,
              projectile: true, speed: 42, gravity: 14, splash: 5.5 },
};
export const WEAPON_ORDER = ['pistol', 'rifle', 'shotgun', 'sniper', 'smg', 'launcher'];
export const SLOT_WEAPON = { 1: 'pistol', 2: 'rifle', 3: 'shotgun', 4: 'sniper', 6: 'smg', 7: 'launcher' };
export const BUILD_SLOT = 5;

// ---------- utilidades ----------
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash2(x, z, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

// ---------- geometria das peças ----------
// Coordenadas locais: origem no centro da célula (no nível da base), +z = "frente" (borda da parede / lado alto da rampa).
const ROT = [
  (x, z) => [x, z],
  (x, z) => [z, -x],
  (x, z) => [-x, -z],
  (x, z) => [-z, x],
];

function localParts(type, variant) {
  const B = (x0, y0, z0, x1, y1, z1) => [x0, y0, z0, x1, y1, z1];
  switch (type) {
    case 'wall': {
      const W = (x0, x1, y0, y1) => B(x0, y0, 1.85, x1, y1, 2.15);
      if (variant === 1) return { visual: 'boxes', boxes: [W(-2, -0.85, 0, 4), W(0.85, 2, 0, 4), W(-0.85, 0.85, 2.9, 4)] };
      if (variant === 2) return { visual: 'boxes', boxes: [W(-2, 2, 0, 1), W(-2, 2, 2.6, 4), W(-2, -1, 1, 2.6), W(1, 2, 1, 2.6)] };
      if (variant === 3) return { visual: 'boxes', boxes: [W(-2, -1.3, 0, 4), W(1.3, 2, 0, 4), W(-1.3, 1.3, 3.2, 4)] };
      return { visual: 'boxes', boxes: [W(-2, 2, 0, 4)] };
    }
    case 'floor':
      if (variant === 1) return { visual: 'boxes', boxes: [B(-2, -0.3, -2, 2, 0, -1), B(-2, -0.3, 1, 2, 0, 2), B(-2, -0.3, -1, -1, 0, 1), B(1, -0.3, -1, 2, 0, 1)] };
      return { visual: 'boxes', boxes: [B(-2, -0.3, -2, 2, 0, 2)] };
    case 'platform':
      return { visual: 'boxes', boxes: [B(-4, -0.3, -4, 4, 0, 4), B(-4, 0, -4, 4, 0.8, -3.8), B(-4, 0, 3.8, 4, 0.8, 4), B(-4, 0, -3.8, -3.8, 0.8, 3.8), B(3.8, 0, -3.8, 4, 0.8, 3.8)] };
    case 'tower':
      return { visual: 'boxes', boxes: [B(-1, 0, -1, 1, 12, 1), B(-2, 11.6, -2, 2, 12, 2), B(-2, 12, -2, 2, 12.8, -1.8), B(-2, 12, 1.8, 2, 12.8, 2), B(-2, 12, -1.8, -1.8, 12.8, 1.8), B(1.8, 12, -1.8, 2, 12.8, 1.8)] };
    case 'stairs': {
      const boxes = [];
      for (let i = 0; i < 10; i++) boxes.push(B(-2, 0, -2 + i * 0.4, 2, (i + 1) * 0.4, -2 + (i + 1) * 0.4));
      return { visual: 'boxes', boxes };
    }
    case 'ramp': {
      const boxes = [];
      for (let i = 0; i < 16; i++) boxes.push(B(-2, 0, -2 + i * 0.25, 2, (i + 0.5) * 0.25, -2 + (i + 1) * 0.25));
      return { visual: 'wedge', boxes };
    }
    case 'roof': {
      const boxes = [];
      for (let i = 0; i < 8; i++) {
        const x0 = -2 + i * 0.25, x1 = x0 + 0.25, top = (i + 0.5) * 0.25;
        boxes.push(B(x0, 0, -2, x1, top, 2));
        boxes.push(B(-x1, 0, -2, -x0, top, 2));
      }
      return { visual: 'gable', boxes };
    }
  }
  return { visual: 'boxes', boxes: [] };
}

export function pieceOrigin(p) {
  let cx = p.gx * GRID, cz = p.gz * GRID;
  if (p.type === 'platform') { cx += GRID / 2; cz += GRID / 2; }
  return [cx, p.gy * LEVEL_H, cz];
}

export function buildPieceGeometry(p) {
  const { boxes, visual } = localParts(p.type, p.variant | 0);
  const [cx, cy, cz] = pieceOrigin(p);
  const r = ROT[p.rot & 3];
  const out = [];
  for (const b of boxes) {
    const [ax, az] = r(b[0], b[2]);
    const [bx, bz] = r(b[3], b[5]);
    out.push({ x0: cx + Math.min(ax, bx), y0: cy + b[1], z0: cz + Math.min(az, bz), x1: cx + Math.max(ax, bx), y1: cy + b[4], z1: cz + Math.max(az, bz) });
  }
  return { boxes: out, visual, cx, cy, cz };
}

export function canonical(p) {
  let { type, gx, gy, gz } = p;
  let rot = (((p.rot | 0) % 4) + 4) % 4;
  if (type === 'wall') {
    if (rot === 2) { rot = 0; gz -= 1; } else if (rot === 3) { rot = 1; gx -= 1; }
  } else if (type === 'roof') rot = rot % 2;
  else if (type !== 'ramp' && type !== 'stairs') rot = 0;
  return { type, gx: gx | 0, gy: gy | 0, gz: gz | 0, rot };
}

export function slotKey(p) {
  const k = p.gx + ',' + p.gy + ',' + p.gz;
  switch (p.type) {
    case 'wall': return 'w' + p.rot + ':' + k;
    case 'floor': return 'f:' + k;
    case 'platform': return 'p:' + k;
    case 'tower': return 't:' + k;
    default: return 'r:' + k; // rampa / escada / telhado dividem o mesmo espaço
  }
}

// ---------- interseções ----------
export function rayBox(ox, oy, oz, dx, dy, dz, b, maxT) {
  let tmin = -Infinity, tmax = Infinity, nx = 0, ny = 0, nz = 0;
  // eixo X
  if (Math.abs(dx) < 1e-9) { if (ox < b.x0 || ox > b.x1) return null; }
  else {
    let t1 = (b.x0 - ox) / dx, t2 = (b.x1 - ox) / dx, s = -1;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = s; ny = 0; nz = 0; }
    if (t2 < tmax) tmax = t2;
  }
  if (Math.abs(dy) < 1e-9) { if (oy < b.y0 || oy > b.y1) return null; }
  else {
    let t1 = (b.y0 - oy) / dy, t2 = (b.y1 - oy) / dy, s = -1;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = s; nz = 0; }
    if (t2 < tmax) tmax = t2;
  }
  if (Math.abs(dz) < 1e-9) { if (oz < b.z0 || oz > b.z1) return null; }
  else {
    let t1 = (b.z0 - oz) / dz, t2 = (b.z1 - oz) / dz, s = -1;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = s; }
    if (t2 < tmax) tmax = t2;
  }
  if (tmax < tmin || tmax < 0 || tmin < 0 || tmin > maxT) return null;
  return { t: tmin, nx, ny, nz };
}

export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const lx = cx - ox, ly = cy - oy, lz = cz - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  const r2 = r * r;
  if (d2 > r2) return -1;
  const thc = Math.sqrt(r2 - d2);
  const t0 = tca - thc, t1 = tca + thc;
  if (t0 >= 0) return t0;
  if (t1 >= 0) return t1;
  return -1;
}

// Acerto em um jogador (3 esferas: pernas, tronco, cabeça). Retorna {t, head} ou null.
export function rayPlayer(o, d, p, maxT) {
  const x = p.x, y = p.y, z = p.z;
  let best = Infinity, head = false;
  const th = raySphere(o[0], o[1], o[2], d[0], d[1], d[2], x, y + 1.6, z, 0.27);
  if (th >= 0 && th < best) { best = th; head = true; }
  const tt = raySphere(o[0], o[1], o[2], d[0], d[1], d[2], x, y + 1.1, z, 0.45);
  if (tt >= 0 && tt < best - 0.02) { best = tt; head = false; }
  const tl = raySphere(o[0], o[1], o[2], d[0], d[1], d[2], x, y + 0.45, z, 0.45);
  if (tl >= 0 && tl < best - 0.02) { best = tl; head = false; }
  if (best > maxT || best === Infinity) return null;
  return { t: best, head };
}

// ---------- armazenamento das construções ----------
export class BuildStore {
  constructor() {
    this.pieces = new Map();
    this.slots = new Map();
    this.cells = new Map();
    this.nextId = 1;
    this.stamp = 1;
  }
  static ck(i, j) { return (i + 8192) * 16384 + (j + 8192); }
  cellsOf(p) {
    const { gx, gz } = p;
    if (p.type === 'platform') return [[gx, gz], [gx + 1, gz], [gx, gz + 1], [gx + 1, gz + 1]];
    if (p.type === 'wall') return p.rot === 0 ? [[gx, gz], [gx, gz + 1]] : [[gx, gz], [gx + 1, gz]];
    return [[gx, gz]];
  }
  isFree(c) { return !this.slots.has(slotKey(c)); }
  add(data, id) {
    const c = canonical(data);
    if (this.slots.has(slotKey(c))) return null;
    const p = {
      id: id || this.nextId++, type: c.type, gx: c.gx, gy: c.gy, gz: c.gz, rot: c.rot,
      mat: data.mat in MATS ? data.mat : 'wood', variant: data.variant | 0, owner: data.owner || null,
      stamp: 0,
    };
    if (id && id >= this.nextId) this.nextId = id + 1;
    p.maxHp = Math.round(MATS[p.mat].hp * PIECES[p.type].hpMul);
    p.hp = data.hp != null ? data.hp : p.maxHp;
    this._geom(p);
    this.pieces.set(p.id, p);
    this.slots.set(slotKey(p), p.id);
    for (const [i, j] of this.cellsOf(p)) {
      const k = BuildStore.ck(i, j);
      let s = this.cells.get(k);
      if (!s) { s = new Set(); this.cells.set(k, s); }
      s.add(p.id);
    }
    return p;
  }
  _geom(p) {
    const g = buildPieceGeometry(p);
    p.boxes = g.boxes; p.visual = g.visual; p.cx = g.cx; p.cy = g.cy; p.cz = g.cz;
    p.mx = g.cx; p.my = g.cy + 2; p.mz = g.cz;
  }
  setVariant(id, v) {
    const p = this.pieces.get(id);
    if (!p) return null;
    p.variant = v;
    this._geom(p);
    return p;
  }
  remove(id) {
    const p = this.pieces.get(id);
    if (!p) return null;
    this.pieces.delete(id);
    this.slots.delete(slotKey(p));
    for (const [i, j] of this.cellsOf(p)) {
      const s = this.cells.get(BuildStore.ck(i, j));
      if (s) { s.delete(id); if (!s.size) this.cells.delete(BuildStore.ck(i, j)); }
    }
    return p;
  }
  queryBoxes(minX, minZ, maxX, maxZ, out) {
    const i0 = Math.round((minX - 1) / GRID), i1 = Math.round((maxX + 1) / GRID);
    const j0 = Math.round((minZ - 1) / GRID), j1 = Math.round((maxZ + 1) / GRID);
    const st = ++this.stamp;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const s = this.cells.get(BuildStore.ck(i, j));
      if (!s) continue;
      for (const id of s) {
        const p = this.pieces.get(id);
        if (!p || p.stamp === st) continue;
        p.stamp = st;
        const bs = p.boxes;
        for (let k = 0; k < bs.length; k++) {
          const b = bs[k];
          if (b.x1 >= minX && b.x0 <= maxX && b.z1 >= minZ && b.z0 <= maxZ) out.push(b);
        }
      }
    }
  }
  // raio contra todas as peças; retorna {t, id, nx, ny, nz} ou null
  raycast(o, d, maxT) {
    let best = null;
    const st = ++this.stamp;
    const step = 2;
    for (let s = 0; s <= maxT + step; s += step) {
      const tt = Math.min(s, maxT);
      const qx = o[0] + d[0] * tt, qz = o[2] + d[2] * tt;
      const ci = Math.round(qx / GRID), cj = Math.round(qz / GRID);
      for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
        const set = this.cells.get(BuildStore.ck(i, j));
        if (!set) continue;
        for (const id of set) {
          const p = this.pieces.get(id);
          if (!p || p.stamp === st) continue;
          p.stamp = st;
          for (let k = 0; k < p.boxes.length; k++) {
            const h = rayBox(o[0], o[1], o[2], d[0], d[1], d[2], p.boxes[k], best ? best.t : maxT);
            if (h && (!best || h.t < best.t)) best = { t: h.t, id: p.id, nx: h.nx, ny: h.ny, nz: h.nz };
          }
        }
      }
      if (best && best.t < s - 1) break;
      if (tt >= maxT) break;
    }
    return best;
  }
  nearest(type, x, z, radius) {
    let best = null, bd = radius * radius;
    const ci = Math.round(x / GRID), cj = Math.round(z / GRID);
    const r = Math.ceil(radius / GRID) + 1;
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      const set = this.cells.get(BuildStore.ck(i, j));
      if (!set) continue;
      for (const id of set) {
        const p = this.pieces.get(id);
        if (!p || p.type !== type) continue;
        const dx = p.cx - x, dz = p.cz - z, dd = dx * dx + dz * dz;
        if (dd < bd) { bd = dd; best = p; }
      }
    }
    return best;
  }
  toPublic(p) {
    return { id: p.id, type: p.type, gx: p.gx, gy: p.gy, gz: p.gz, rot: p.rot, mat: p.mat, variant: p.variant, owner: p.owner, hp: p.hp };
  }
}

// ---------- controlador de personagem (usado pelo jogador local e pelos bots) ----------
const EPS = 0.001;
const _boxes = [];

function overlapTop(boxes, x, y, z, R, H) {
  let top = -Infinity;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (x + R > b.x0 && x - R < b.x1 && z + R > b.z0 && z - R < b.z1 && y + H > b.y0 + EPS && y < b.y1 - EPS) {
      if (b.y1 > top) top = b.y1;
    }
  }
  return top;
}

function unstick(c, boxes, R, H) {
  for (let it = 0; it < 3; it++) {
    const top = overlapTop(boxes, c.x, c.y, c.z, R, H);
    if (top === -Infinity) return;
    if (top - c.y < 1.7) { c.y = top; c.vy = 0; c.onGround = true; return; }
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!(c.x + R > b.x0 && c.x - R < b.x1 && c.z + R > b.z0 && c.z - R < b.z1 && c.y + H > b.y0 + EPS && c.y < b.y1 - EPS)) continue;
      const opts = [[b.x0 - R - 0.02 - c.x, 0], [b.x1 + R + 0.02 - c.x, 0], [0, b.z0 - R - 0.02 - c.z], [0, b.z1 + R + 0.02 - c.z]];
      opts.sort((a, b2) => Math.abs(a[0] + a[1]) - Math.abs(b2[0] + b2[1]));
      c.x += opts[0][0]; c.z += opts[0][1];
      break;
    }
  }
}

// c: {x,y,z,vx,vy,vz,onGround}; wishX/wishZ = velocidade horizontal desejada (m/s)
// query(minX,minZ,maxX,maxZ,out) preenche "out" com caixas {x0,y0,z0,x1,y1,z1}
export function moveCharacter(c, wishX, wishZ, wantJump, dt, query) {
  const R = PLAYER.radius, H = PLAYER.height;
  _boxes.length = 0;
  query(c.x - R - 3, c.z - R - 3, c.x + R + 3, c.z + R + 3, _boxes);
  const boxes = _boxes;
  unstick(c, boxes, R, H);
  const n = Math.max(1, Math.ceil(dt / 0.0167));
  const h = dt / n;
  for (let s = 0; s < n; s++) {
    const wasGround = c.onGround;
    let jumped = false;
    const acc = (c.onGround ? 60 : 14) * h;
    c.vx += clamp(wishX - c.vx, -acc, acc);
    c.vz += clamp(wishZ - c.vz, -acc, acc);
    if (wantJump && c.onGround) { c.vy = PLAYER.jump; c.onGround = false; jumped = true; }
    c.vy -= PLAYER.gravity * h;
    if (c.vy < -60) c.vy = -60;

    // eixo X
    let nx = c.x + c.vx * h;
    let top = overlapTop(boxes, nx, c.y, c.z, R, H);
    if (top === -Infinity) c.x = nx;
    else if (top - c.y <= PLAYER.step && overlapTop(boxes, nx, top + EPS * 2, c.z, R, H) === -Infinity) { c.x = nx; c.y = top; if (c.vy < 0) c.vy = 0; c.onGround = true; }
    else c.vx = 0;
    // eixo Z
    let nz = c.z + c.vz * h;
    top = overlapTop(boxes, c.x, c.y, nz, R, H);
    if (top === -Infinity) c.z = nz;
    else if (top - c.y <= PLAYER.step && overlapTop(boxes, c.x, top + EPS * 2, nz, R, H) === -Infinity) { c.z = nz; c.y = top; if (c.vy < 0) c.vy = 0; c.onGround = true; }
    else c.vz = 0;

    // eixo Y
    const ny = c.y + c.vy * h;
    if (c.vy <= 0) {
      let land = -Infinity;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (c.x + R > b.x0 && c.x - R < b.x1 && c.z + R > b.z0 && c.z - R < b.z1 && ny < b.y1 - EPS && c.y >= b.y1 - 0.06 && b.y1 > land) land = b.y1;
      }
      if (land > -Infinity) { c.y = land; c.vy = 0; c.onGround = true; }
      else { c.y = ny; c.onGround = false; }
    } else {
      let ceil = Infinity;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (c.x + R > b.x0 && c.x - R < b.x1 && c.z + R > b.z0 && c.z - R < b.z1 && b.y0 >= c.y + H - 0.06 && ny + H > b.y0 + EPS && b.y0 < ceil) ceil = b.y0;
      }
      if (ceil < Infinity) { c.y = ceil - H; c.vy = 0; } else c.y = ny;
      c.onGround = false;
    }
    if (c.y <= 0) { c.y = 0; if (c.vy < 0) c.vy = 0; c.onGround = true; }

    // "gruda" no chão ao descer rampas/escadas
    if (wasGround && !jumped && !c.onGround && c.vy <= 0) {
      let best = -Infinity;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (c.x + R - 0.05 > b.x0 && c.x - R + 0.05 < b.x1 && c.z + R - 0.05 > b.z0 && c.z - R + 0.05 < b.z1 && b.y1 <= c.y + EPS && b.y1 >= c.y - PLAYER.snap && b.y1 > best) best = b.y1;
      }
      if (best === -Infinity && c.y <= PLAYER.snap) best = 0;
      if (best > -Infinity) { c.y = best; c.vy = 0; c.onGround = true; }
    }
  }
}
