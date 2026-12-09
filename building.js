// building.js — renderização instanciada das construções, prévia transparente (ghost), grid snapping e seleção de alvo.
import * as THREE from 'three';
import { BuildStore, MATS, MAT_LIST, PIECES, PIECE_LIST, GRID, BUILD_RANGE, canonical, buildPieceGeometry, clamp } from './shared.js';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);

function trisToGeo(tris) {
  const pos = [], uv = [];
  for (const t of tris) for (const v of t) { pos.push(v[0], v[1], v[2]); uv.push(v[0] + 0.5, v[2] + 0.5); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
function makeWedge() {
  const a0 = [-0.5, 0, -0.5], a1 = [0.5, 0, -0.5], b0 = [-0.5, 0, 0.5], b1 = [0.5, 0, 0.5], c0 = [-0.5, 1, 0.5], c1 = [0.5, 1, 0.5];
  return trisToGeo([[a0, b1, b0], [a0, a1, b1], [b0, b1, c1], [b0, c1, c0], [a0, c1, a1], [a0, c0, c1], [a0, b0, c0], [a1, c1, b1]]);
}
function makeGable() {
  const l0 = [-0.5, 0, -0.5], l1 = [-0.5, 0, 0.5], r0 = [0.5, 0, -0.5], r1 = [0.5, 0, 0.5], t0 = [0, 1, -0.5], t1 = [0, 1, 0.5];
  return trisToGeo([[l0, r0, r1], [l0, r1, l1], [l0, l1, t1], [l0, t1, t0], [r0, t0, t1], [r0, t1, r1], [l0, t0, r0], [l1, r1, t1]]);
}
function makePanelTexture() {
  const S = 64;
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#b4b4b4'; g.lineWidth = 4; g.strokeRect(2, 2, S - 4, S - 4);
  g.lineWidth = 2; g.beginPath();
  g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.moveTo(S / 2, 0); g.lineTo(S / 2, S / 2);
  g.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _d = new THREE.Object3D();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const _c2 = new THREE.Color();

class Pool {
  constructor(scene, geo, mat, cap) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, _c.set(0xffffff));
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.cap = cap; this.n = 0;
    this.ownerPiece = new Array(cap).fill(null);
    this.ownerVi = new Int32Array(cap);
    scene.add(this.mesh);
  }
  add(piece, vi, matrix, color) {
    if (this.n >= this.cap) return -1;
    const i = this.n++;
    this.mesh.setMatrixAt(i, matrix);
    this.mesh.setColorAt(i, color);
    this.ownerPiece[i] = piece; this.ownerVi[i] = vi;
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    return i;
  }
  remove(i) {
    const last = this.n - 1;
    if (i !== last) {
      this.mesh.getMatrixAt(last, _m); this.mesh.setMatrixAt(i, _m);
      this.mesh.getColorAt(last, _c2); this.mesh.setColorAt(i, _c2);
      const lp = this.ownerPiece[last], lv = this.ownerVi[last];
      this.ownerPiece[i] = lp; this.ownerVi[i] = lv;
      if (lp && lp.inst[lv]) lp.inst[lv].index = i;
    }
    this.ownerPiece[last] = null;
    this.n--;
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
  setColor(i, color) { this.mesh.setColorAt(i, color); this.mesh.instanceColor.needsUpdate = true; }
}

function visualParts(g) {
  if (g.visual === 'wedge') return [{ k: 'wedge', x: g.cx, y: g.cy, z: g.cz, sx: GRID, sy: GRID, sz: GRID, ry: g.rot * Math.PI / 2 }];
  if (g.visual === 'gable') return [{ k: 'gable', x: g.cx, y: g.cy, z: g.cz, sx: GRID, sy: GRID / 2, sz: GRID, ry: g.rot * Math.PI / 2 }];
  return g.boxes.map((b) => ({ k: 'box', x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, z: (b.z0 + b.z1) / 2, sx: b.x1 - b.x0, sy: b.y1 - b.y0, sz: b.z1 - b.z0, ry: 0 }));
}

export class BuildingSystem {
  constructor(scene) {
    this.scene = scene;
    this.store = new BuildStore();
    const tex = makePanelTexture();
    this.matBox = new THREE.MeshLambertMaterial({ map: tex });
    this.matShape = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    this.wedgeGeo = makeWedge();
    this.gableGeo = makeGable();
    this.boxes = new Pool(scene, boxGeo, this.matBox, 20000);
    this.wedges = new Pool(scene, this.wedgeGeo, this.matShape, 3600);
    this.gables = new Pool(scene, this.gableGeo, this.matShape, 3600);

    this.active = false;
    this.piece = 'wall';
    this.mat = 'wood';
    this.userRot = 0;
    this.placement = null;
    this.targetId = null;

    const gm = (color, op) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false });
    this.mOk = gm(0x3ddc84, 0.42); this.mBad = gm(0xff4d4d, 0.42); this.mTarget = gm(0xffa030, 0.4);
    this.ghost = new THREE.Group(); this.ghost.visible = false; scene.add(this.ghost);
    this.targetG = new THREE.Group(); this.targetG.visible = false; scene.add(this.targetG);
    this.ghostSig = ''; this.targetSig = '';
  }

  // ---------- peças (renderização) ----------
  _pieceColor(p, out) {
    const base = _c2.set(MATS[p.mat].color);
    const tone = 0.95 + ((p.id * 37) % 11) / 100;
    const dmg = 0.45 + 0.55 * clamp(p.hp / p.maxHp, 0, 1);
    return out.setRGB(base.r * tone * dmg, base.g * tone * dmg, base.b * tone * dmg);
  }
  _mk(p) {
    p.inst = [];
    const parts = visualParts({ visual: p.visual, boxes: p.boxes, cx: p.cx, cy: p.cy, cz: p.cz, rot: p.rot });
    this._pieceColor(p, _c);
    parts.forEach((v, vi) => {
      _d.position.set(v.x, v.y, v.z); _d.rotation.set(0, v.ry, 0); _d.scale.set(v.sx, v.sy, v.sz); _d.updateMatrix();
      const pool = v.k === 'box' ? this.boxes : v.k === 'wedge' ? this.wedges : this.gables;
      p.inst.push({ pool, index: pool.add(p, vi, _d.matrix, _c) });
    });
  }
  _rm(p) {
    if (!p.inst) return;
    for (const e of p.inst) if (e.index >= 0) e.pool.remove(e.index);
    p.inst = [];
  }
  addPiece(pub) {
    if (this.store.pieces.has(pub.id)) return null;
    const p = this.store.add(pub, pub.id);
    if (!p) return null;
    p.hp = pub.hp != null ? pub.hp : p.maxHp;
    this._mk(p);
    return p;
  }
  removePiece(id) {
    const p = this.store.remove(id);
    if (p) { this._rm(p); if (this.targetId === id) this.targetId = null; }
    return p;
  }
  setVariant(id, v) {
    const p = this.store.pieces.get(id);
    if (!p) return;
    this._rm(p);
    this.store.setVariant(id, v);
    this._mk(p);
    this.targetSig = '';
  }
  setHp(id, hp) {
    const p = this.store.pieces.get(id);
    if (!p) return;
    p.hp = hp;
    this._pieceColor(p, _c);
    for (const e of p.inst) if (e.index >= 0) e.pool.setColor(e.index, _c);
  }
  clear() {
    for (const id of [...this.store.pieces.keys()]) this.removePiece(id);
  }

  // ---------- modo construção ----------
  setActive(b) {
    this.active = b;
    this.ghost.visible = b && !!this.placement;
    if (!b) { this.targetG.visible = false; this.targetId = null; }
  }
  setPiece(id) { if (PIECES[id]) { this.piece = id; this.userRot = 0; } }
  cyclePiece(dir) {
    const i = PIECE_LIST.indexOf(this.piece);
    this.setPiece(PIECE_LIST[(i + dir + PIECE_LIST.length) % PIECE_LIST.length]);
  }
  cycleMat() { this.mat = MAT_LIST[(MAT_LIST.indexOf(this.mat) + 1) % MAT_LIST.length]; }
  rotate() { this.userRot = (this.userRot + 1) & 3; }

  _fill(group, g, rot, mat) {
    while (group.children.length) group.remove(group.children[0]);
    for (const v of visualParts({ ...g, rot })) {
      const mesh = new THREE.Mesh(v.k === 'box' ? boxGeo : v.k === 'wedge' ? this.wedgeGeo : this.gableGeo, mat);
      mesh.position.set(v.x, v.y, v.z); mesh.rotation.y = v.ry;
      mesh.scale.set(v.sx + 0.03, v.sy + 0.03, v.sz + 0.03);
      group.add(mesh);
    }
  }

  _aimPoint(ray) {
    let t = 16, n = [0, 1, 0], hit = false;
    const { o, d } = ray;
    if (d[1] < -1e-4) { const tg = -o[1] / d[1]; if (tg > 0 && tg < t) { t = tg; hit = true; } }
    const h = this.store.raycast(o, d, t);
    if (h && h.t < t) { t = h.t; n = [h.nx, h.ny, h.nz]; hit = true; }
    if (!hit) t = 9;
    return { P: [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], n, hit };
  }

  // calcula onde a peça seria colocada (grid snapping) e se é válido
  computePlacement(ray, player, camYaw, mats) {
    const { P, n } = this._aimPoint(ray);
    const type = this.piece;
    const gy = clamp(Math.floor((n[1] < -0.5 ? P[1] - 0.5 : P[1] + 0.32) / 4), 0, 40);
    const qx = P[0] + n[0] * 0.5, qz = P[2] + n[2] * 0.5;
    let c;
    if (type === 'wall') {
      const gx = Math.round(qx / GRID), gz = Math.round(qz / GRID);
      const dx = qx - gx * GRID, dz = qz - gz * GRID;
      const auto = Math.abs(dz) >= Math.abs(dx) ? (dz > 0 ? 0 : 2) : (dx > 0 ? 1 : 3);
      c = canonical({ type, gx, gy, gz, rot: auto + this.userRot });
    } else if (type === 'platform') {
      c = canonical({ type, gx: Math.round((qx - 2) / GRID), gy, gz: Math.round((qz - 2) / GRID), rot: 0 });
    } else {
      let rot = 0;
      if (type === 'ramp' || type === 'stairs' || type === 'roof') rot = ((Math.round(camYaw / (Math.PI / 2)) % 4) + 4) % 4 + this.userRot;
      c = canonical({ type, gx: Math.round(qx / GRID), gy, gz: Math.round(qz / GRID), rot });
    }
    let valid = true, reason = '';
    if (!this.store.isFree(c)) { valid = false; reason = 'Espaço ocupado'; }
    else if ((mats[this.mat] | 0) < PIECES[type].cost) { valid = false; reason = 'Materiais insuficientes'; }
    else {
      const g = buildPieceGeometry({ ...c, variant: 0 });
      if (Math.hypot(g.cx - player.x, g.cy + 2 - (player.y + 1), g.cz - player.z) > BUILD_RANGE) { valid = false; reason = 'Muito longe'; }
    }
    this.placement = { c, valid, reason };
    return this.placement;
  }

  // chamado todo frame no modo construção
  updatePreview(ray, player, camYaw, mats) {
    if (!this.active) { this.ghost.visible = false; this.targetG.visible = false; return; }
    const pl = this.computePlacement(ray, player, camYaw, mats);
    const sig = pl.c.type + '|' + pl.c.gx + ',' + pl.c.gy + ',' + pl.c.gz + '|' + pl.c.rot + '|' + pl.valid;
    if (sig !== this.ghostSig) {
      this.ghostSig = sig;
      const g = buildPieceGeometry({ ...pl.c, variant: 0 });
      this._fill(this.ghost, g, pl.c.rot, pl.valid ? this.mOk : this.mBad);
    }
    this.ghost.visible = true;
    // alvo para demolir/editar
    const h = this.store.raycast(ray.o, ray.d, 24);
    const id = h ? h.id : null;
    const p = id ? this.store.pieces.get(id) : null;
    const tsig = p ? id + ':' + p.variant : '';
    if (tsig !== this.targetSig) {
      this.targetSig = tsig;
      this.targetId = id;
      if (p) this._fill(this.targetG, { visual: p.visual, boxes: p.boxes, cx: p.cx, cy: p.cy, cz: p.cz }, p.rot, this.mTarget);
    }
    this.targetId = id;
    this.targetG.visible = !!p;
  }
  // dados para enviar ao servidor
  placeData() {
    const pl = this.placement;
    if (!this.active || !pl) return null;
    return { type: pl.c.type, gx: pl.c.gx, gy: pl.c.gy, gz: pl.c.gz, rot: pl.c.rot, mat: this.mat };
  }
  get cost() { return PIECES[this.piece].cost; }
}
