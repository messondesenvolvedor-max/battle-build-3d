// main.js — orquestra o jogo: renderização, laço principal, entrada, rede, combate e construção.
import * as THREE from 'three';
import { PLAYER, WEAPONS, SLOT_WEAPON, BUILD_SLOT, MATS, PIECES, VARIANTS, rayPlayer, clamp } from './shared.js';
import { World, QUALITY, createEnvironment } from './world.js';
import { LocalPlayer, ThirdPersonCamera, RemotePlayer, setCharWeapon } from './player.js';
import { BuildingSystem } from './building.js';
import { WeaponSystem, FX, weaponFlash } from './weapons.js';
import { Controls, detectTouch } from './controls.js';
import { UI, Sfx } from './interface.js';
import { createNetwork } from './multiplayer.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const hasTouch = detectTouch();

const ui = new UI();
const sfx = new Sfx();
const S = ui.settings;
sfx.vol = S.volume / 100;

// ---------- renderizador ----------
const canvas = $('game');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !hasTouch, powerPreference: 'high-performance' });
} catch (e) {
  $('start').innerHTML = '<div class="panel"><h1>WebGL indisponível</h1><p>Este navegador/aparelho não conseguiu iniciar o WebGL. Tente o Chrome ou o Safari atualizados.</p></div>';
  throw e;
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(S.fov, window.innerWidth / window.innerHeight, 0.1, 1500);
const env = createEnvironment(scene);

let qName = 'medium';
function resolveQuality() { return S.quality === 'auto' ? (hasTouch ? 'medium' : 'high') : S.quality; }
const world = new World(scene, QUALITY[resolveQuality()]);
function applySize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  ui.rotateHint(G.running && controls.touchUI && window.innerHeight > window.innerWidth);
}
function applyQuality(name) {
  qName = name;
  const q = QUALITY[name];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
  env.quality(q);
  world.setQuality(q);
  world.setAnisotropy(Math.min(renderer.capabilities.getMaxAnisotropy(), name === 'high' ? 8 : 2));
  applySize();
}

// ---------- sistemas ----------
const build = new BuildingSystem(scene);
const weapons = new WeaponSystem();
const fx = new FX(scene, env);
const lp = new LocalPlayer(scene, 200);
const tpc = new ThirdPersonCamera(camera);
const controls = new Controls(canvas, $('touch-layer'), $('touch-ui'));
const remotes = new Map();

const G = {
  running: false, paused: false, net: null, mode: 'offline',
  me: { id: null, name: '', hp: 100, sh: 0, mats: { wood: 0, brick: 0, metal: 0 }, kills: 0, deaths: 0 },
  lastWeapon: 'rifle', lastSend: 0, placeCd: 0, lastPlaceKey: '', lastPlaceT: 0, interactCd: 0,
  respawnT: 0, deathBy: '', menuT: 0, fpsAcc: 0, fpsN: 0, fps: 60, lowFpsRuns: 0, promptT: 0, lastAim: false, cfg: { respawn: 4 },
};
window.__bb3d = { G, lp, build, weapons, world, remotes, scene, camera }; // útil para depuração

const _v = new THREE.Vector3();

function queryBoxes(a, b, c, d, out) { build.store.queryBoxes(a, b, c, d, out); world.queryBoxes(a, b, c, d, out); }

// ---------- configurações ----------
function applyTouchMode() {
  const on = S.touch === 'on' || (S.touch === 'auto' && hasTouch);
  controls.setTouchUI(on);
  controls.setScale(S.tscale);
}
ui.bindSettings((key) => {
  if (key === 'volume') sfx.vol = S.volume / 100;
  else if (key === 'quality') applyQuality(resolveQuality());
  else if (key === 'touch' || key === 'tscale') applyTouchMode();
  else if (key === 'fps') ui.setFPS(G.fps, G.mode === 'online' ? 'online' : 'offline');
});
ui.buildInventory();
applyTouchMode();
applyQuality(resolveQuality());
window.addEventListener('resize', applySize);
window.addEventListener('orientationchange', () => setTimeout(applySize, 200));

// ---------- utilidades ----------
function projectToScreen(x, y, z) {
  _v.set(x, y, z).project(camera);
  if (_v.z > 1) return null;
  return [(_v.x * 0.5 + 0.5) * window.innerWidth, (-_v.y * 0.5 + 0.5) * window.innerHeight];
}
function soundAt(name, x, y, z, mul = 1) {
  const d = camera.position.distanceTo(_v.set(x, y, z));
  sfx.play(name, mul * (14 / (14 + d * 0.9)));
}
function localTrace(o, d, range) {
  let t = range;
  if (d[1] < -1e-4) { const tg = -o[1] / d[1]; if (tg > 0 && tg < t) t = tg; }
  const h = build.store.raycast(o, d, t);
  if (h && h.t < t) t = h.t;
  for (const r of remotes.values()) {
    if (!r.alive) continue;
    const hit = rayPlayer(o, d, r, t);
    if (hit && hit.t < t) t = hit.t;
  }
  return t;
}
function weaponName(id) { return WEAPONS[id] ? WEAPONS[id].name : 'Arma'; }

// ---------- armas e construção ----------
weapons.hooks.change = refreshAmmo;
weapons.hooks.reloadStart = () => { sfx.play('reload'); };
weapons.hooks.empty = () => sfx.play('click');
weapons.hooks.fire = doFire;

function refreshAmmo() {
  if (build.active || !weapons.wp) { ui.setAmmo(null); return; }
  const a = weapons.a, wp = weapons.wp;
  ui.setAmmo(weapons.cur, a.mag, a.reserve, weapons.reloading ? weapons.reloadT / wp.reload : 0);
}
function slotOf(id) { for (const k in SLOT_WEAPON) if (SLOT_WEAPON[k] === id) return Number(k); return 2; }

function selectSlot(n) {
  if (!lp.alive) return;
  controls.aimToggle = false; controls.setAimActive(false);
  if (n === BUILD_SLOT) { if (build.active) exitBuild(); else enterBuild(); return; }
  const id = SLOT_WEAPON[n];
  if (!id) return;
  if (build.active) exitBuild(true);
  G.lastWeapon = id;
  weapons.select(id);
  setCharWeapon(lp.char, id);
  ui.setActiveSlot(n);
  sfx.play('click', 0.6);
  refreshAmmo();
}
function enterBuild() {
  if (build.active) return;
  G.lastWeapon = weapons.cur === 'build' ? G.lastWeapon : weapons.cur;
  weapons.select('build');
  build.setActive(true);
  setCharWeapon(lp.char, 'build');
  controls.setBuildMode(true);
  ui.setActiveSlot(BUILD_SLOT);
  refreshBuildUI(); refreshAmmo();
  sfx.play('click', 0.6);
}
function exitBuild(silent) {
  if (!build.active) return;
  build.setActive(false);
  controls.setBuildMode(false);
  ui.setBuildMode(false, build.piece, build.mat);
  if (!silent) { weapons.select(G.lastWeapon); setCharWeapon(lp.char, G.lastWeapon); ui.setActiveSlot(slotOf(G.lastWeapon)); }
  refreshAmmo();
}
function refreshBuildUI() {
  ui.setBuildMode(build.active, build.piece, build.mat);
  ui.setMats(G.me.mats);
}
function cycleWeapon(dir) {
  const slots = [1, 2, 3, 4, 6, 7];
  const cur = slotOf(build.active ? G.lastWeapon : weapons.cur);
  const i = slots.indexOf(cur);
  selectSlot(slots[(i + dir + slots.length) % slots.length]);
}

function doFire(wp) {
  const ray = tpc.aimRay();
  const t = localTrace(ray.o, ray.d, wp.range);
  const T = [ray.o[0] + ray.d[0] * t, ray.o[1] + ray.d[1] * t, ray.o[2] + ray.d[2] * t];
  const eye = lp.eye();
  let dir = [T[0] - eye[0], T[1] - eye[1], T[2] - eye[2]];
  const len = Math.hypot(dir[0], dir[1], dir[2]);
  if (len < 1.2) dir = ray.d.slice(); else dir = [dir[0] / len, dir[1] / len, dir[2] / len];
  const o = [eye[0] + dir[0] * 0.4, eye[1] + dir[1] * 0.4, eye[2] + dir[2] * 0.4];
  G.net.send('shoot', { w: wp.id, o, d: dir });
  weaponFlash(lp.char.weapon);
  lp.char.s.fireT = 0.8; lp.char.s.kick = 0.4;
  tpc.kick += wp.recoil * (controls.aim ? 0.6 : 1);
  if (lp.char.weapon) {
    lp.char.weapon.userData.muzzle.getWorldPosition(_v);
    fx.muzzleLight(_v.x, _v.y, _v.z);
    fx.burst(_v.x, _v.y, _v.z, 0xffd27a, 2, 3, 0.05, 0.12, 0);
  }
  sfx.play(wp.id, 0.8);
}

function tryPlace() {
  const d = build.placeData();
  if (!d) return;
  if (!build.placement.valid) { ui.toast(build.placement.reason, 900); sfx.play('error', 0.5); return; }
  const key = d.type + '|' + d.gx + ',' + d.gy + ',' + d.gz + '|' + d.rot;
  const now = performance.now();
  if (key === G.lastPlaceKey && now - G.lastPlaceT < 400) return;
  G.lastPlaceKey = key; G.lastPlaceT = now;
  G.net.send('build', d);
  lp.char.s.kick = 0.35; lp.char.s.fireT = 0.4;
}
function destroyTarget() {
  if (build.targetId) G.net.send('destroy', { id: build.targetId });
}
function editTarget() {
  if (build.targetId) G.net.send('edit', { id: build.targetId });
  else ui.toast('Mire em uma parede ou piso para editar', 1400);
}

// ---------- interação (tecla E / botão USAR) ----------
function findInteract() {
  const cands = [];
  const tw = build.store.nearest('tower', lp.x, lp.z, 2.8);
  if (tw && lp.y < tw.cy + 11.5 && lp.y > tw.cy - 1.5) cands.push({ k: 'tower', d: Math.hypot(tw.cx - lp.x, tw.cz - lp.z), ref: tw, text: 'Escalar torre' });
  const o = world.nearestInteractable(lp.x, lp.z);
  if (o) cands.push({ k: o.type, d: Math.hypot(o.x - lp.x, o.z - lp.z), ref: o, text: o.type === 'tree' ? 'Coletar madeira' : o.type === 'rock' ? 'Coletar pedra' : 'Abrir caixa de suprimentos' });
  cands.sort((a, b) => a.d - b.d);
  return cands[0] || null;
}
function doInteract() {
  if (!lp.alive || G.interactCd > 0) return;
  const c = findInteract();
  if (!c) { ui.toast('Nada para usar aqui', 900); return; }
  G.interactCd = 0.25;
  if (c.k === 'tower') { lp.startClimb(c.ref); sfx.play('click'); return; }
  const r = world.interact(c.ref);
  if (!r) return;
  lp.char.s.kick = 0.5; lp.char.s.fireT = 0.4;
  if (r.loot) {
    G.net.send('loot', {});
    weapons.addAmmoPack();
    sfx.play('pickup');
    fx.burst(c.ref.x, 0.8, c.ref.z, 0x6ec6ff, 18, 5, 0.12, 0.7);
    ui.toast('Caixa aberta: munição, escudo e materiais!', 1800);
  } else {
    G.net.send('gather', { m: r.mat });
    sfx.play('harvest');
    fx.burst(c.ref.x, 1.4, c.ref.z, r.mat === 'wood' ? 0xb07a3a : 0xb8bec6, 8, 4, 0.1, 0.5);
    if (r.depleted) ui.toast(r.mat === 'wood' ? 'Árvore esgotada (volta a crescer)' : 'Pedra esgotada (volta depois)', 1600);
  }
}

// ---------- ações vindas dos controles ----------
function handleAction(a) {
  if (!G.running || G.paused) return;
  if (a === 'chat') { openChat(); return; }
  if (!lp.alive) return;
  if (a.startsWith('slot:')) { selectSlot(parseInt(a.slice(5), 10)); return; }
  if (a.startsWith('wheel:')) {
    const dir = parseInt(a.slice(6), 10);
    if (build.active) { build.cyclePiece(dir); refreshBuildUI(); } else cycleWeapon(dir);
    return;
  }
  switch (a) {
    case 'reload': if (build.active) { build.rotate(); } else weapons.reload(); break;
    case 'rotate': build.rotate(); break;
    case 'interact': doInteract(); break;
    case 'build': if (build.active) exitBuild(); else enterBuild(); break;
    case 'edit': if (build.active) editTarget(); break;
    case 'rmb': if (build.active) destroyTarget(); break;
    case 'prevPiece': if (build.active) { build.cyclePiece(-1); refreshBuildUI(); } break;
    case 'nextPiece': if (build.active) { build.cyclePiece(1); refreshBuildUI(); } break;
    case 'material': if (build.active) { build.cycleMat(); refreshBuildUI(); sfx.play('click', 0.6); } break;
    default: break;
  }
}
ui.onSlot = (n) => { if (G.running && !G.paused) selectSlot(n); };
ui.onPiece = (id) => { if (!build.active) enterBuild(); build.setPiece(id); refreshBuildUI(); sfx.play('click', 0.5); };
ui.onMat = (id) => { build.mat = id; refreshBuildUI(); sfx.play('click', 0.5); };

// ---------- chat e pausa ----------
function openChat() {
  ui.openChat();
  controls.setEnabled(false);
  controls.unlock();
}
function closeChat() {
  if (!G.running || G.paused) return;
  controls.setEnabled(true);
  if (!controls.touchUI) controls.lock();
}
ui.bindChat((m) => G.net && G.net.send('chat', { m }), closeChat);
$('btn-chat').addEventListener('click', () => { if (G.running && !G.paused) openChat(); });

function openPause() {
  if (!G.running || G.paused) return;
  G.paused = true;
  controls.setEnabled(false);
  ui.showPause(true);
  controls.unlock();
}
function closePause() {
  G.paused = false;
  ui.showPause(false);
  controls.setEnabled(true);
  if (!controls.touchUI) controls.lock();
}
controls.onLockChange = (locked) => {
  if (!locked && G.running && !G.paused && !ui.chatOpen && !controls.touchUI) openPause();
};
$('btn-menu').addEventListener('click', () => (G.paused ? closePause() : openPause()));
$('btn-resume').addEventListener('click', closePause);
$('btn-quit').addEventListener('click', () => location.reload());
function toggleFullscreen() {
  const el = document.documentElement;
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else if (el.requestFullscreen || el.webkitRequestFullscreen) {
      const p = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      if (p && p.then) p.then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* ignorado */ } }).catch(() => {});
    } else ui.toast('Neste aparelho use "Adicionar à Tela de Início" para tela cheia', 3000);
  } catch (e) { /* ignorado */ }
}
$('btn-full').addEventListener('click', toggleFullscreen);
$('btn-full2').addEventListener('click', toggleFullscreen);

// ---------- rede ----------
function addRemote(info) {
  if (remotes.has(info.id) || info.id === G.me.id) return;
  remotes.set(info.id, new RemotePlayer(scene, info));
}
function setMe(d) {
  const m = G.me;
  if (d.hp != null) m.hp = d.hp;
  if (d.sh != null) m.sh = d.sh;
  if (d.mats) m.mats = d.mats;
  if (d.kills != null) m.kills = d.kills;
  if (d.deaths != null) m.deaths = d.deaths;
  ui.setHealth(m.hp, m.sh);
  ui.setMats(m.mats);
}
function updateCounts(aliveFromSnap) {
  let alive = lp.alive ? 1 : 0;
  for (const r of remotes.values()) if (r.alive) alive++;
  ui.setCounts(aliveFromSnap != null ? aliveFromSnap : alive, remotes.size + 1, G.me.kills);
}

function wireNet(net) {
  net.on('init', (d) => {
    G.me.id = d.id;
    G.cfg = d.cfg || G.cfg;
    lp.setHue(d.you.color);
    lp.teleport(d.you.x, d.you.y, d.you.z);
    lp.alive = d.you.alive;
    setMe(d.you);
    for (const p of d.players) addRemote(p);
    for (const p of d.pieces) build.addPiece(p);
    world.update(lp.x, lp.z, 0, true);
    weapons.resetAll();
    startPlaying();
  });
  net.on('join', (p) => { addRemote(p); if (!p.bot) ui.toast(p.name + ' entrou na partida', 1800); updateCounts(); });
  net.on('leave', (d) => {
    const r = remotes.get(d.id);
    if (r) { ui.toast(r.name + ' saiu', 1500); r.dispose(); remotes.delete(d.id); }
    updateCounts();
  });
  net.on('snap', (d) => {
    let alive = 0;
    for (const a of d.p) {
      if (a[8] & 8) alive++;
      if (a[0] === G.me.id) { G.me.kills = a[10]; G.me.deaths = a[11]; continue; }
      const r = remotes.get(a[0]);
      if (r) r.snap(a);
    }
    updateCounts(alive);
  });
  net.on('self', (d) => {
    const wasDead = !lp.alive;
    setMe(d);
    if (d.alive === false && lp.alive) { lp.alive = false; }
    if (d.alive === true && wasDead) lp.alive = true;
  });
  net.on('hit', (d) => {
    const r = remotes.get(d.id);
    if (r) { r.hp = d.hp; r.sh = d.sh; }
    if (d.id === G.me.id) {
      G.me.hp = d.hp; G.me.sh = d.sh; ui.setHealth(d.hp, d.sh);
      ui.damageFlash(d.d / 50);
      sfx.play('hurt');
      tpc.shake = Math.max(tpc.shake, 0.12);
    }
    if (d.by === G.me.id && d.id !== G.me.id) {
      ui.hitMarker(!!d.h, d.hp <= 0);
      sfx.play(d.h ? 'headshot' : 'hit');
      if (r) {
        const s = projectToScreen(r.x, r.y + 2.1, r.z);
        if (s) ui.floatText(s[0], s[1], String(d.d), d.h ? 'head' : '');
      }
    }
  });
  net.on('kill', (d) => {
    const w = weaponName(d.w);
    const text = d.k && d.k !== d.v ? `${d.kn} eliminou ${d.vn} (${w})` : `${d.vn} foi eliminado`;
    ui.killFeed(text, d.k === G.me.id);
    const r = remotes.get(d.v);
    if (r) r.alive = false;
    if (d.v === G.me.id) {
      lp.alive = false; G.deathBy = d.k && d.k !== d.v ? d.kn : ''; G.respawnT = G.cfg.respawn;
      controls.aimToggle = false; controls.setAimActive(false);
      if (build.active) exitBuild(true);
    } else if (d.k === G.me.id) { sfx.play('kill'); ui.toast('Você eliminou ' + d.vn + '!', 1600); }
  });
  net.on('resp', (d) => {
    if (d.id === G.me.id) {
      lp.teleport(d.x, d.y, d.z); lp.alive = true;
      weapons.resetAll(); selectSlot(slotOf(G.lastWeapon));
      world.update(lp.x, lp.z, 0, true);
      tpc.init = false; tpc.first = true;
      ui.death(false);
    } else {
      const r = remotes.get(d.id);
      if (r) { r.x = r.tx = d.x; r.y = r.ty = d.y; r.z = r.tz = d.z; r.alive = true; }
    }
  });
  net.on('shot', (d) => {
    const wp = WEAPONS[d.w];
    if (!wp) return;
    const mine = d.id === G.me.id;
    let o = d.o;
    const r = remotes.get(d.id);
    if (mine) { if (lp.char.weapon) { lp.char.weapon.userData.muzzle.getWorldPosition(_v); o = [_v.x, _v.y, _v.z]; } }
    else if (r) { r.fire(); r.muzzleWorld(_v); o = [_v.x, _v.y, _v.z]; soundAt(d.w, _v.x, _v.y, _v.z, 1); }
    else soundAt(d.w, d.o[0], d.o[1], d.o[2], 1);
    for (const e of d.e) {
      fx.tracer(o, e, d.w === 'sniper' ? 0.07 : 0.035);
      fx.impact(e[3], e[0], e[1], e[2]);
    }
  });
  net.on('proj', (d) => {
    fx.addProjectile(d.id, d.o, d.v);
    if (d.id2 !== G.me.id) soundAt('launcher', d.o[0], d.o[1], d.o[2]);
  });
  net.on('explode', (d) => {
    fx.removeProjectile(d.id);
    if (d.r > 0) { fx.explosion(d.p[0], d.p[1], d.p[2], d.r); soundAt('explode', d.p[0], d.p[1], d.p[2], 1.2); }
  });
  net.on('badd', (p) => {
    const piece = build.addPiece(p);
    if (piece) soundAt('build', piece.cx, piece.cy + 1, piece.cz, 0.9);
  });
  net.on('brm', (d) => {
    const p = build.store.pieces.get(d.id);
    if (p) {
      const col = MATS[p.mat].color;
      fx.burst(p.mx, p.my, p.mz, col, 16, 6, 0.2, 0.8);
      soundAt('destroy', p.mx, p.my, p.mz);
    }
    build.removePiece(d.id);
  });
  net.on('bup', (d) => { build.setVariant(d.id, d.variant); sfx.play('click', 0.6); });
  net.on('bhp', (d) => build.setHp(d.id, d.hp));
  net.on('berr', (d) => {
    if (d.m === 'Espaço ocupado' && performance.now() - G.lastPlaceT < 600) return;
    ui.toast(d.m, 1500); sfx.play('error', 0.5);
  });
  net.on('chat', (d) => ui.chat(d.n, d.m, d.id === G.me.id));
  net.on('correct', (d) => { lp.x = d.x; lp.y = d.y; lp.z = d.z; lp.vx = lp.vy = lp.vz = 0; });
  net.on('disconnect', () => {
    ui.toast('Conexão com o servidor perdida. Recarregando...', 3000);
    setTimeout(() => location.reload(), 2500);
  });
}
fx.onShake = (x, y, z, r) => {
  const d = camera.position.distanceTo(_v.set(x, y, z));
  tpc.shake = Math.max(tpc.shake, clamp(1.3 - d / 35, 0, 1) * 0.6);
};

// ---------- início do jogo ----------
let wakeLock = null;
async function requestWake() {
  try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* ignorado */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && G.running) requestWake(); });

function startPlaying() {
  if (G.running) return;
  G.running = true;
  ui.showStart(false);
  ui.showHUD(true);
  ui.setFPS(60, G.mode);
  ui.setHealth(G.me.hp, G.me.sh);
  tpc.init = false; tpc.first = true;
  controls.setEnabled(true);
  selectSlot(2);
  refreshBuildUI(); refreshAmmo();
  if (controls.touchUI) {
    requestWake();
    toggleFullscreenIfNeeded();
    ui.toast('Esquerda: mover · Direita: girar a câmera', 3200);
  } else {
    controls.lock();
    ui.toast('Clique para capturar o mouse · B = construir · E = interagir', 3500);
  }
  applySize();
}
function toggleFullscreenIfNeeded() {
  if (document.fullscreenElement || document.webkitFullscreenElement) return;
  toggleFullscreen();
}

$('play-btn').addEventListener('click', () => {
  if (!G.net) return;
  sfx.resume();
  const name = ($('name-input').value || '').trim() || 'Jogador';
  S.name = name; try { localStorage.setItem('bb3d-settings', JSON.stringify(S)); } catch (e) { /* ignorado */ }
  $('play-btn').disabled = true;
  $('play-btn').textContent = 'Entrando...';
  G.me.name = name;
  G.net.connect(name);
});
$('name-input').value = S.name || '';

(async function boot() {
  world.update(0, 0, 0, true); // carrega o mundo inicial (fundo do menu)
  ui.setStatus('Procurando servidor multiplayer...', false);
  $('play-btn').disabled = true;
  const net = await createNetwork({ server: params.get('server') || '', bots: params.has('bots') ? parseInt(params.get('bots'), 10) : 5 });
  G.net = net; G.mode = net.mode;
  wireNet(net);
  if (net.mode === 'online') ui.setStatus('Conectado ao servidor multiplayer ✔', true);
  else ui.setStatus('Sem servidor: modo offline com bots (rode "npm start" para jogar online)', false);
  $('play-btn').disabled = false;
  $('play-btn').textContent = 'JOGAR';
})();

// ---------- laço principal ----------
let last = performance.now();
const state = { aiming: false, scoped: false };

function update(dt) {
  controls.poll();
  const look = controls.takeLook();
  const firePressed = controls.takeFirePressed();
  for (const a of controls.takeActions()) handleAction(a);

  const alive = lp.alive;
  const building = build.active;
  const wp = weapons.wp;
  const aiming = alive && !building && !!wp && controls.aim && !G.paused;
  const scoped = aiming && weapons.cur === 'sniper';
  state.aiming = aiming; state.scoped = scoped;
  if (aiming !== G.lastAim) { G.lastAim = aiming; controls.setAimActive(controls.aimToggle); }

  G.interactCd = Math.max(0, G.interactCd - dt);
  G.placeCd = Math.max(0, G.placeCd - dt);
  const zoomK = aiming ? Math.pow(1 / wp.zoom, 0.8) : 1;
  const lookSens = 0.0022 * S.sens * zoomK;
  const firing = lp.char.s.fireT > 0;
  lp.update(dt, { moveX: controls.moveX, moveY: controls.moveY, lookX: look.x, lookY: look.y, sprint: controls.sprint, jump: controls.jumpHeld },
    { query: queryBoxes, aiming, firing, building, lookSens, canMove: !G.paused && !ui.chatOpen });

  // câmera
  const baseFov = S.fov;
  const fov = aiming ? baseFov / wp.zoom : baseFov + (lp.speed > 7.5 ? 4 : 0);
  tpc.update(dt, lp, { aiming, scoped, store: build.store, fov });
  lp.char.root.visible = !(scoped && tpc.curDist < 0.5);

  // armas / construção
  const canAct = alive && !G.paused && !ui.chatOpen && !lp.climb;
  weapons.update(dt, controls.fireHeld && canAct, firePressed && canAct, canAct && !building);
  if (weapons.reloading) refreshAmmo();
  if (building) {
    build.updatePreview(tpc.aimRay(), lp, lp.yaw, G.me.mats);
    if (canAct && firePressed) { G.placeCd = 0.35; tryPlace(); }
    else if (canAct && controls.fireHeld && G.placeCd <= 0) { G.placeCd = 0.14; tryPlace(); }
  }

  // enviar estado (20 Hz)
  const now = performance.now();
  if (now - G.lastSend > 50 && alive) {
    G.lastSend = now;
    G.net.send('state', { x: lp.x, y: lp.y, z: lp.z, yaw: lp.yaw, pitch: lp.pitch, my: lp.modelYaw, aim: aiming, bld: building, w: building ? G.lastWeapon : weapons.cur, g: lp.onGround, sp: lp.speed });
  }
  G.net.update(dt);

  // mundo e efeitos
  world.update(lp.x, lp.z, dt, false);
  for (const r of remotes.values()) r.update(dt, camera.position);
  fx.update(dt);
  env.update(dt, camera, lp);

  // HUD
  ui.crosshair(aiming, building, scoped);
  G.promptT -= dt;
  if (G.promptT <= 0) {
    G.promptT = 0.15;
    const c = alive && !G.paused ? findInteract() : null;
    ui.prompt(c ? `${controls.touchUI ? 'Toque USAR' : '[E]'} · ${c.text}` : '');
  }
  if (!alive) {
    G.respawnT -= dt;
    ui.death(true, G.deathBy, G.respawnT);
  }
  if (controls.scoreHeld) {
    const rows = [{ name: G.me.name || 'Você', kills: G.me.kills, deaths: G.me.deaths, me: true }];
    for (const r of remotes.values()) rows.push({ name: r.name, kills: r.kills, deaths: r.deaths, me: false });
    ui.scoreboard(rows, true);
  } else ui.scoreboard([], false);
}

function trackFps(dt) {
  G.fpsAcc += dt; G.fpsN++;
  if (G.fpsAcc >= 0.5) {
    G.fps = Math.round(G.fpsN / G.fpsAcc);
    G.fpsAcc = 0; G.fpsN = 0;
    ui.setFPS(G.fps, G.mode === 'online' ? 'online' : 'offline');
    // qualidade automática: se estiver fraco no celular, reduz sozinho
    if (G.running && S.quality === 'auto' && qName !== 'low') {
      G.lowFpsRuns = G.fps < 24 ? G.lowFpsRuns + 1 : 0;
      if (G.lowFpsRuns >= 6) {
        G.lowFpsRuns = 0;
        applyQuality(qName === 'high' ? 'medium' : 'low');
        ui.toast('Desempenho baixo: qualidade reduzida para ' + (qName === 'low' ? 'Baixa' : 'Média'), 2500);
      }
    }
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
  last = now;
  trackFps(dt);
  if (G.running) update(dt);
  else {
    G.menuT += dt * 0.12;
    camera.position.set(Math.cos(G.menuT) * 18, 7, Math.sin(G.menuT) * 18);
    camera.lookAt(0, 2.5, 0);
    env.update(dt, camera, { x: 0, z: 0 });
  }
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
