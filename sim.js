// sim.js — simulação autoritativa do jogo (usada pelo server.js e também pelo modo offline no navegador).
// Valida tiros, dano, construções, materiais e movimentação. Também controla os bots.

import {
  PLAYER, WEAPONS, WEAPON_ORDER, PIECES, MATS, MAT_LIST, VARIANTS, MAX_PIECES, BUILD_RANGE,
  BuildStore, canonical, pieceOrigin, rayPlayer, moveCharacter, clamp,
} from './shared.js';

const SNAP_DT = 1 / 15;
const RESPAWN_TIME = 4;
const MAX_PER_PLAYER = 1500;
const BOT_NAMES = ['Zeca', 'Luna', 'Rafa', 'Mimi', 'Bento', 'Nina', 'Tigre', 'Pipoca', 'Duda', 'Chico', 'Safira', 'Bolt'];
const BOT_WEAPONS = ['rifle', 'smg', 'pistol', 'shotgun', 'rifle', 'sniper'];

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const r2 = (v) => Math.round(v * 100) / 100;

function cleanText(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
}

export class GameSim {
  // emit(to, event, data): to = null (todos) | id | {except: id}
  constructor(emit, opts = {}) {
    this.emit = emit;
    this.players = new Map();
    this.build = new BuildStore();
    this.projectiles = [];
    this.time = 0;
    this.snapAcc = 0;
    this.nextProj = 1;
    this.botSeq = 0;
    const bots = opts.bots == null ? 4 : opts.bots;
    for (let i = 0; i < bots; i++) this.addBot();
  }

  // ---------- jogadores ----------
  newPlayer(id, name, bot) {
    const sp = this.findSpawn();
    return {
      id, name, bot: !!bot, color: Math.floor(Math.random() * 360),
      x: sp.x, y: sp.y, z: sp.z, vx: 0, vy: 0, vz: 0, onGround: true,
      yaw: Math.random() * 6.28, pitch: 0, my: 0, aim: false, bld: false, w: 'rifle', g: true, sp: 0,
      hp: PLAYER.maxHp, shield: 0, alive: true, invuln: this.time + 2,
      mats: { wood: 300, brick: 300, metal: 300 }, kills: 0, deaths: 0, pcount: 0,
      lastShot: -10, lastGather: -10, lastLoot: -10, lastChat: -10, lastState: this.time, respawnAt: 0,
      ai: bot ? { think: 0, target: null, react: 0, strafe: 1, strafeT: 2, wanderYaw: Math.random() * 6.28, wanderT: 2, stuckT: 0, lx: sp.x, lz: sp.z, jump: false } : null,
    };
  }
  findSpawn() {
    // sorteia vários pontos livres e escolhe o mais distante dos jogadores vivos
    const boxes = [];
    let best = null, bestScore = -1;
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 60;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      boxes.length = 0;
      this.build.queryBoxes(x - 1, z - 1, x + 1, z + 1, boxes);
      const blocked = boxes.some((b) => b.y1 > 0.05 && b.y0 < 2 && x + 0.5 > b.x0 && x - 0.5 < b.x1 && z + 0.5 > b.z0 && z - 0.5 < b.z1);
      if (blocked) continue;
      let nd = 1e9;
      for (const q of this.players.values()) if (q.alive) nd = Math.min(nd, Math.hypot(q.x - x, q.z - z));
      if (nd > bestScore) { bestScore = nd; best = { x, y: 0, z }; }
    }
    return best || { x: 0, y: 0, z: 0 };
  }
  pub(p) {
    return { id: p.id, name: p.name, color: p.color, bot: p.bot, w: p.w, hp: p.hp, sh: p.shield, alive: p.alive, x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r2(p.my), kills: p.kills, deaths: p.deaths };
  }
  selfInfo(p) {
    return { hp: p.hp, sh: p.shield, mats: { ...p.mats }, alive: p.alive, kills: p.kills, deaths: p.deaths };
  }
  sendSelf(p) { if (!p.bot) this.emit(p.id, 'self', this.selfInfo(p)); }

  addPlayer(id, name) {
    const p = this.newPlayer(id, cleanText(name, 16) || 'Jogador', false);
    this.players.set(id, p);
    this.emit(id, 'init', {
      id, you: { ...this.pub(p), ...this.selfInfo(p) },
      players: [...this.players.values()].map((q) => this.pub(q)),
      pieces: [...this.build.pieces.values()].map((q) => this.build.toPublic(q)),
      cfg: { maxPieces: MAX_PIECES, respawn: RESPAWN_TIME },
    });
    this.emit({ except: id }, 'join', this.pub(p));
    return p;
  }
  addBot() {
    const id = 'bot' + (++this.botSeq);
    const name = '[BOT] ' + BOT_NAMES[(this.botSeq - 1) % BOT_NAMES.length];
    const b = this.newPlayer(id, name, true);
    b.w = BOT_WEAPONS[Math.floor(Math.random() * BOT_WEAPONS.length)];
    this.players.set(id, b);
    this.emit(null, 'join', this.pub(b));
    return b;
  }
  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.emit(null, 'leave', { id });
  }

  // ---------- entrada de eventos ----------
  handle(id, ev, d) {
    const p = this.players.get(id);
    if (!p || d == null || typeof d !== 'object') { if (!(p && ev === 'ping')) return; }
    switch (ev) {
      case 'state': return this.onState(p, d);
      case 'shoot': return this.onShoot(p, d);
      case 'build': return this.onBuild(p, d);
      case 'destroy': return this.onDestroy(p, d);
      case 'edit': return this.onEdit(p, d);
      case 'gather': return this.onGather(p, d);
      case 'loot': return this.onLoot(p);
      case 'chat': return this.onChat(p, d);
      default: return undefined;
    }
  }

  onState(p, d) {
    if (!p.alive) return;
    if (!(num(d.x) && num(d.y) && num(d.z) && num(d.yaw) && num(d.pitch))) return;
    const dt = clamp(this.time - p.lastState, 0.02, 1.5);
    const dh = Math.hypot(d.x - p.x, d.z - p.z), dv = Math.abs(d.y - p.y);
    if (dh > (PLAYER.run * 1.7 + 2) * dt + 1.5 || dv > 70 * dt + 2 || Math.abs(d.x) > 1e6 || Math.abs(d.z) > 1e6 || d.y < -5 || d.y > 500) {
      p.lastState = this.time;
      this.emit(p.id, 'correct', { x: p.x, y: p.y, z: p.z });
      return;
    }
    p.lastState = this.time;
    p.x = d.x; p.y = d.y; p.z = d.z; p.yaw = d.yaw; p.pitch = clamp(d.pitch, -1.6, 1.6);
    p.my = num(d.my) ? d.my : d.yaw;
    p.aim = !!d.aim; p.bld = !!d.bld; p.g = !!d.g;
    p.sp = num(d.sp) ? clamp(d.sp, 0, 20) : 0;
    if (typeof d.w === 'string' && WEAPONS[d.w]) p.w = d.w;
  }

  // ---------- tiros ----------
  traceHit(o, d, range, ownerId) {
    let best = { t: range, kind: 'none' };
    if (d[1] < -1e-6) {
      const t = -o[1] / d[1];
      if (t > 0 && t < best.t) best = { t, kind: 'g' };
    }
    const pr = this.build.raycast(o, d, best.t);
    if (pr && pr.t < best.t) best = { t: pr.t, kind: 'b', id: pr.id };
    for (const q of this.players.values()) {
      if (!q.alive || q.id === ownerId) continue;
      const h = rayPlayer(o, d, q, best.t);
      if (h && h.t < best.t) best = { t: h.t, kind: 'p', id: q.id, head: h.head };
    }
    return best;
  }

  onShoot(p, d) {
    if (!p.alive || !Array.isArray(d.o) || !Array.isArray(d.d)) return;
    if (!d.o.every(num) || !d.d.every(num)) return;
    const w = typeof d.w === 'string' && WEAPONS[d.w] ? d.w : p.w;
    p.w = w;
    this.fire(p, w, d.o, d.d, 0, 1);
  }

  fire(p, w, o, dir, extra, dmgMul) {
    const wp = WEAPONS[w];
    if (!wp || !p.alive) return false;
    if (this.time - p.lastShot < wp.interval * 0.85) return false;
    p.lastShot = this.time;
    // origem precisa estar perto do jogador
    const ex = p.x, ey = p.y + 1.45, ez = p.z;
    if (Math.hypot(o[0] - ex, o[1] - ey, o[2] - ez) > 3.5) o = [ex, ey, ez];
    o = [o[0], o[1], o[2]];
    let l = Math.hypot(dir[0], dir[1], dir[2]);
    if (l < 1e-6) return false;
    const base = [dir[0] / l, dir[1] / l, dir[2] / l];

    if (wp.projectile) {
      const id = this.nextProj++;
      const pr = { id, owner: p.id, w, x: o[0], y: o[1], z: o[2], vx: base[0] * wp.speed, vy: base[1] * wp.speed, vz: base[2] * wp.speed, age: 0, dmgMul };
      this.projectiles.push(pr);
      this.emit(null, 'proj', { id, id2: p.id, w, o, v: [pr.vx, pr.vy, pr.vz] });
      return true;
    }

    const spread = (p.aim ? wp.aimSpread : wp.spread) + extra;
    const ends = [];
    const hitsP = new Map();
    const hitsB = new Map();
    // base ortonormal para o cone de dispersão
    let ux = base[2], uy = 0, uz = -base[0];
    let ul = Math.hypot(ux, uz);
    if (ul < 1e-4) { ux = 1; uz = 0; ul = 1; }
    ux /= ul; uz /= ul;
    const vx = base[1] * uz - base[2] * uy, vy = base[2] * ux - base[0] * uz, vz = base[0] * uy - base[1] * ux;
    for (let i = 0; i < wp.pellets; i++) {
      let dx = base[0], dy = base[1], dz = base[2];
      if (spread > 0) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
        const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
        dx += ux * ca + vx * sa; dy += uy * ca + vy * sa; dz += uz * ca + vz * sa;
        const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n;
      }
      const dd = [dx, dy, dz];
      const h = this.traceHit(o, dd, wp.range, p.id);
      const ep = [r2(o[0] + dx * h.t), r2(o[1] + dy * h.t), r2(o[2] + dz * h.t)];
      let code = 0;
      if (h.kind === 'g') code = 1;
      else if (h.kind === 'b') {
        code = 2;
        hitsB.set(h.id, (hitsB.get(h.id) || 0) + wp.dmg * wp.bmul * dmgMul);
      } else if (h.kind === 'p') {
        code = 3;
        const fall = 1 - 0.35 * clamp((h.t - wp.range * 0.35) / (wp.range * 0.65), 0, 1);
        const dm = wp.dmg * fall * (h.head ? wp.head : 1) * dmgMul;
        const cur = hitsP.get(h.id) || { dmg: 0, head: false };
        cur.dmg += dm; cur.head = cur.head || h.head;
        hitsP.set(h.id, cur);
      }
      ep.push(code);
      ends.push(ep);
    }
    this.emit(null, 'shot', { id: p.id, w, o: [r2(o[0]), r2(o[1]), r2(o[2])], e: ends });
    for (const [pid, h] of hitsP) {
      const t = this.players.get(pid);
      if (t) this.damage(t, h.dmg, p, w, h.head);
    }
    for (const [bid, dm] of hitsB) this.damagePiece(bid, dm);
    return true;
  }

  damage(t, amount, attacker, w, head) {
    if (!t.alive || amount <= 0 || this.time < t.invuln) return;
    amount = Math.round(amount);
    let rest = amount;
    const sh = Math.min(t.shield, rest);
    t.shield -= sh; rest -= sh;
    t.hp = Math.max(0, t.hp - rest);
    this.emit(null, 'hit', { id: t.id, by: attacker ? attacker.id : null, d: amount, h: head ? 1 : 0, hp: t.hp, sh: t.shield });
    this.sendSelf(t);
    if (t.hp <= 0) this.kill(t, attacker, w);
  }

  kill(t, attacker, w) {
    t.alive = false;
    t.deaths++;
    t.respawnAt = this.time + RESPAWN_TIME;
    if (attacker && attacker !== t) attacker.kills++;
    this.emit(null, 'kill', { v: t.id, vn: t.name, k: attacker ? attacker.id : null, kn: attacker ? attacker.name : '', w });
    this.sendSelf(t);
    if (attacker && attacker !== t) this.sendSelf(attacker);
  }

  damagePiece(id, dmg) {
    const p = this.build.pieces.get(id);
    if (!p) return;
    p.hp -= dmg;
    if (p.hp <= 0) this.removePiece(p, false);
    else this.emit(null, 'bhp', { id, hp: Math.round(p.hp) });
  }
  removePiece(p, refund) {
    this.build.remove(p.id);
    const owner = p.owner ? this.players.get(p.owner) : null;
    if (owner) {
      owner.pcount = Math.max(0, owner.pcount - 1);
      if (refund) { owner.mats[p.mat] = Math.min(999, owner.mats[p.mat] + Math.floor(PIECES[p.type].cost / 2)); this.sendSelf(owner); }
    }
    this.emit(null, 'brm', { id: p.id });
  }

  explode(pr, x, y, z) {
    const wp = WEAPONS[pr.w];
    const R = wp.splash;
    const owner = this.players.get(pr.owner) || null;
    for (const q of this.players.values()) {
      if (!q.alive) continue;
      const dist = Math.hypot(q.x - x, q.y + 0.9 - y, q.z - z);
      if (dist > R + 0.5) continue;
      let dm = wp.dmg * (1 - dist / (R + 0.5)) * pr.dmgMul;
      if (q.id === pr.owner) dm *= 0.5;
      this.damage(q, dm, owner, pr.w, false);
    }
    for (const p of [...this.build.pieces.values()]) {
      const dist = Math.hypot(p.mx - x, p.my - y, p.mz - z);
      if (dist > R + 2) continue;
      this.damagePiece(p.id, wp.dmg * wp.bmul * (1 - dist / (R + 2)));
    }
    this.emit(null, 'explode', { id: pr.id, p: [r2(x), r2(y), r2(z)], r: R });
  }

  stepProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const wp = WEAPONS[pr.w];
      pr.age += dt;
      pr.vy -= wp.gravity * dt;
      const sp = Math.hypot(pr.vx, pr.vy, pr.vz);
      const len = sp * dt;
      const d = [pr.vx / sp, pr.vy / sp, pr.vz / sp];
      const h = this.traceHit([pr.x, pr.y, pr.z], d, len, pr.age < 0.25 ? pr.owner : null);
      if (h.kind !== 'none') {
        this.projectiles.splice(i, 1);
        this.explode(pr, pr.x + d[0] * h.t, Math.max(0.05, pr.y + d[1] * h.t), pr.z + d[2] * h.t);
      } else {
        pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt;
        if (pr.age > 8) { this.projectiles.splice(i, 1); this.emit(null, 'explode', { id: pr.id, p: [r2(pr.x), r2(pr.y), r2(pr.z)], r: 0 }); }
      }
    }
  }

  // ---------- construção ----------
  onBuild(p, d) {
    if (!p.alive) return;
    if (!PIECES[d.type] || !MATS[d.mat]) return;
    if (![d.gx, d.gy, d.gz, d.rot].every(num)) return;
    const c = canonical({ type: d.type, gx: d.gx, gy: d.gy, gz: d.gz, rot: d.rot });
    if (c.gy < 0 || c.gy > 40 || Math.abs(c.gx) > 4000 || Math.abs(c.gz) > 4000) return;
    const cost = PIECES[c.type].cost;
    if (p.mats[d.mat] < cost) { this.emit(p.id, 'berr', { m: 'Materiais insuficientes' }); return; }
    if (this.build.pieces.size >= MAX_PIECES || p.pcount >= MAX_PER_PLAYER) { this.emit(p.id, 'berr', { m: 'Limite de construções atingido' }); return; }
    const [ox, oy, oz] = pieceOrigin(c);
    if (Math.hypot(ox - p.x, oy + 2 - (p.y + 1), oz - p.z) > BUILD_RANGE) { this.emit(p.id, 'berr', { m: 'Muito longe' }); return; }
    if (!this.build.isFree(c)) { this.emit(p.id, 'berr', { m: 'Espaço ocupado' }); return; }
    p.mats[d.mat] -= cost;
    p.pcount++;
    const piece = this.build.add({ ...c, mat: d.mat, owner: p.id });
    this.emit(null, 'badd', this.build.toPublic(piece));
    this.sendSelf(p);
  }
  onDestroy(p, d) {
    if (!p.alive) return;
    const piece = this.build.pieces.get(d.id);
    if (!piece) return;
    if (piece.owner && piece.owner !== p.id) { this.emit(p.id, 'berr', { m: 'Só dá para demolir as suas peças (atire nas outras)' }); return; }
    if (Math.hypot(piece.mx - p.x, piece.my - p.y - 1, piece.mz - p.z) > BUILD_RANGE + 10) return;
    this.removePiece(piece, true);
  }
  onEdit(p, d) {
    if (!p.alive) return;
    const piece = this.build.pieces.get(d.id);
    if (!piece || !VARIANTS[piece.type]) { if (piece) this.emit(p.id, 'berr', { m: 'Esta peça não pode ser editada' }); return; }
    if (piece.owner && piece.owner !== p.id) { this.emit(p.id, 'berr', { m: 'Peça de outro jogador' }); return; }
    if (Math.hypot(piece.mx - p.x, piece.my - p.y - 1, piece.mz - p.z) > BUILD_RANGE + 10) return;
    const v = (piece.variant + 1) % VARIANTS[piece.type];
    this.build.setVariant(piece.id, v);
    this.emit(null, 'bup', { id: piece.id, variant: v });
  }

  onGather(p, d) {
    if (!p.alive || !MATS[d.m]) return;
    if (this.time - p.lastGather < 0.2) return;
    p.lastGather = this.time;
    p.mats[d.m] = Math.min(999, p.mats[d.m] + 20);
    this.sendSelf(p);
  }
  onLoot(p) {
    if (!p.alive || this.time - p.lastLoot < 0.8) return;
    p.lastLoot = this.time;
    p.shield = Math.min(PLAYER.maxShield, p.shield + 50);
    p.hp = Math.min(PLAYER.maxHp, p.hp + 15);
    p.mats.metal = Math.min(999, p.mats.metal + 40);
    p.mats.brick = Math.min(999, p.mats.brick + 20);
    this.sendSelf(p);
  }
  onChat(p, d) {
    if (this.time - p.lastChat < 0.6) return;
    const m = cleanText(d.m, 120);
    if (!m) return;
    p.lastChat = this.time;
    this.emit(null, 'chat', { id: p.id, n: p.name, m });
  }

  // ---------- bots ----------
  updateBot(b, dt) {
    const ai = b.ai;
    const wp = WEAPONS[b.w];
    ai.think -= dt;
    if (ai.think <= 0) {
      ai.think = 0.3 + Math.random() * 0.3;
      let best = null, bd = 70 * 70;
      for (const q of this.players.values()) {
        if (q === b || !q.alive) continue;
        const dx = q.x - b.x, dz = q.z - b.z;
        const d2 = (dx * dx + dz * dz) * (q.bot ? 2.5 : 1);
        if (d2 < bd) { bd = d2; best = q; }
      }
      if (best !== ai.target) { ai.target = best; ai.react = 0.5 + Math.random() * 0.6; }
    }
    ai.strafeT -= dt;
    if (ai.strafeT <= 0) { ai.strafe = Math.random() < 0.5 ? -1 : 1; ai.strafeT = 1 + Math.random() * 2; }
    let wx = 0, wz = 0, speed = PLAYER.walk * 0.9, jump = ai.jump;
    ai.jump = false;
    const t = ai.target && ai.target.alive ? ai.target : null;
    b.aim = false;
    if (t) {
      const dx = t.x - b.x, dz = t.z - b.z, dist = Math.hypot(dx, dz) || 0.01;
      const fx = dx / dist, fz = dz / dist;
      b.yaw = Math.atan2(dx, dz); b.my = b.yaw;
      const eye = [b.x, b.y + 1.45, b.z];
      const tp = [t.x, t.y + 1.15, t.z];
      const dir = [tp[0] - eye[0], tp[1] - eye[1], tp[2] - eye[2]];
      const dl = Math.hypot(dir[0], dir[1], dir[2]);
      dir[0] /= dl; dir[1] /= dl; dir[2] /= dl;
      b.pitch = Math.asin(clamp(dir[1], -1, 1));
      let fwd = 0;
      if (dist > 18) fwd = 1; else if (dist < 7) fwd = -0.8;
      wx = (fx * fwd + -fz * ai.strafe * 0.7) * speed;
      wz = (fz * fwd + fx * ai.strafe * 0.7) * speed;
      if (ai.react > 0) ai.react -= dt;
      else if (dist < Math.min(wp.range * 0.6, 55) && this.time - b.lastShot >= wp.interval * 1.45) {
        const h = this.traceHit(eye, dir, dl + 0.5, b.id);
        if (h.kind === 'none' || (h.kind === 'p' && h.id === t.id)) {
          b.aim = Math.random() < 0.3;
          this.fire(b, b.w, eye, dir, 0.025 + dist * 0.0009, 0.45);
        }
      }
    } else {
      ai.wanderT -= dt;
      if (ai.wanderT <= 0) { ai.wanderT = 2 + Math.random() * 3; ai.wanderYaw += (Math.random() - 0.5) * 2.4; }
      b.yaw = ai.wanderYaw; b.my = b.yaw; b.pitch = 0;
      wx = Math.sin(b.yaw) * speed * 0.55; wz = Math.cos(b.yaw) * speed * 0.55;
    }
    const px = b.x, pz = b.z;
    moveCharacter(b, wx, wz, jump, dt, (a, c, d, e, out) => this.build.queryBoxes(a, c, d, e, out));
    b.sp = Math.hypot(b.x - px, b.z - pz) / Math.max(dt, 1e-3);
    b.g = b.onGround;
    // detecção de travamento
    ai.stuckT += dt;
    if (ai.stuckT > 0.7) {
      const moved = Math.hypot(b.x - ai.lx, b.z - ai.lz);
      if (moved < 0.35 && (wx !== 0 || wz !== 0)) { ai.jump = true; ai.wanderYaw += 1 + Math.random() * 2; ai.strafe = -ai.strafe; }
      ai.lx = b.x; ai.lz = b.z; ai.stuckT = 0;
    }
    if (Math.hypot(b.x, b.z) > 400) { ai.wanderYaw = Math.atan2(-b.x, -b.z); }
  }

  // ---------- laço principal ----------
  tick(dt) {
    dt = clamp(dt, 0.001, 0.1);
    this.time += dt;
    for (const p of this.players.values()) {
      if (p.bot && p.alive) this.updateBot(p, dt);
      if (!p.alive && this.time >= p.respawnAt) this.respawn(p);
    }
    this.stepProjectiles(dt);
    this.snapAcc += dt;
    if (this.snapAcc >= SNAP_DT) { this.snapAcc = 0; this.snapshot(); }
  }

  respawn(p) {
    const sp = this.findSpawn();
    p.x = sp.x; p.y = sp.y; p.z = sp.z; p.vx = p.vy = p.vz = 0; p.onGround = true;
    p.hp = PLAYER.maxHp; p.shield = 0; p.alive = true; p.invuln = this.time + 2.5;
    p.lastState = this.time;
    p.mats = { wood: 300, brick: 300, metal: 300 };
    if (p.ai) { p.ai.target = null; p.ai.lx = p.x; p.ai.lz = p.z; }
    this.emit(null, 'resp', { id: p.id, x: sp.x, y: sp.y, z: sp.z });
    this.sendSelf(p);
  }

  snapshot() {
    const arr = [];
    for (const p of this.players.values()) {
      const flags = (p.g ? 1 : 0) | (p.aim ? 2 : 0) | (p.bld ? 4 : 0) | (p.alive ? 8 : 0) | (this.time - p.lastShot < 0.25 ? 16 : 0);
      arr.push([p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.my), r2(p.pitch), p.hp, p.shield, flags, WEAPON_ORDER.indexOf(p.w), p.kills, p.deaths, r2(p.sp)]);
    }
    this.emit(null, 'snap', { t: r2(this.time), p: arr });
  }
}
