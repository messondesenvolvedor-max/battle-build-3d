// interface.js — HUD estilo Battle Royale, menus, configurações e efeitos sonoros (Web Audio sintetizado).
import { WEAPONS, PIECES, PIECE_LIST, MATS, MAT_LIST, VARIANT_NAMES, VARIANTS, SLOT_WEAPON, BUILD_SLOT } from './shared.js';

const NOP = document.createElement('div');
const $ = (id) => document.getElementById(id) || NOP;

const DEFAULTS = { sens: 1, fov: 75, volume: 70, tscale: 1, quality: 'auto', touch: 'auto', fps: true, name: '' };

export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('bb3d-settings') || '{}') }; } catch (e) { return { ...DEFAULTS }; }
}
export function saveSettings(s) {
  try { localStorage.setItem('bb3d-settings', JSON.stringify(s)); } catch (e) { /* ignorado */ }
}

// ---------- som ----------
export class Sfx {
  constructor() { this.ctx = null; this.vol = 0.7; this.noiseBuf = null; }
  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const n = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, n, n);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { this.ctx = null; }
  }
  resume() { this.init(); if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); }
  noise(dur, gain, f0, f1, type = 'lowpass') {
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(c.destination);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }
  tone(f0, f1, dur, type, gain) {
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  play(name, v = 1) {
    if (!this.ctx || this.vol <= 0 || v <= 0.02) return;
    const k = this.vol * v;
    switch (name) {
      case 'pistol': this.noise(0.12, 0.5 * k, 5000, 500); this.tone(220, 70, 0.1, 'square', 0.18 * k); break;
      case 'smg': this.noise(0.08, 0.38 * k, 6000, 800); this.tone(260, 90, 0.07, 'square', 0.12 * k); break;
      case 'rifle': this.noise(0.14, 0.5 * k, 4500, 400); this.tone(160, 55, 0.12, 'sawtooth', 0.2 * k); break;
      case 'shotgun': this.noise(0.32, 0.9 * k, 3500, 200); this.tone(110, 40, 0.25, 'sawtooth', 0.3 * k); break;
      case 'sniper': this.noise(0.5, 0.9 * k, 3000, 120); this.tone(90, 30, 0.4, 'sawtooth', 0.35 * k); break;
      case 'launcher': this.noise(0.35, 0.55 * k, 1800, 200); this.tone(200, 60, 0.3, 'triangle', 0.3 * k); break;
      case 'explode': this.noise(0.9, 1.0 * k, 2500, 60); this.tone(80, 25, 0.8, 'sine', 0.6 * k); break;
      case 'hit': this.tone(1400, 900, 0.06, 'square', 0.12 * k); break;
      case 'headshot': this.tone(2200, 1500, 0.09, 'square', 0.16 * k); break;
      case 'hurt': this.noise(0.12, 0.35 * k, 900, 200); this.tone(180, 90, 0.15, 'triangle', 0.25 * k); break;
      case 'build': this.noise(0.05, 0.3 * k, 2500, 900, 'bandpass'); this.tone(520, 320, 0.06, 'triangle', 0.14 * k); break;
      case 'destroy': this.noise(0.25, 0.5 * k, 2000, 150); break;
      case 'reload': this.tone(700, 500, 0.05, 'square', 0.1 * k); setTimeout(() => this.ctx && this.tone(500, 800, 0.05, 'square', 0.1 * k), 140); break;
      case 'click': this.tone(900, 700, 0.03, 'square', 0.09 * k); break;
      case 'pickup': this.tone(500, 900, 0.1, 'triangle', 0.2 * k); setTimeout(() => this.ctx && this.tone(800, 1300, 0.12, 'triangle', 0.2 * k), 90); break;
      case 'harvest': this.noise(0.09, 0.4 * k, 1800, 400); this.tone(160, 90, 0.07, 'square', 0.12 * k); break;
      case 'kill': this.tone(600, 1200, 0.18, 'sawtooth', 0.18 * k); break;
      case 'error': this.tone(200, 140, 0.15, 'square', 0.12 * k); break;
      default: break;
    }
  }
}

// ---------- interface ----------
const SHORT_NAMES = { pistol: 'Pistola', rifle: 'Rifle', shotgun: 'Escopeta', sniper: 'Sniper', smg: 'SMG', launcher: 'Lançador' };

export class UI {
  constructor() {
    this.settings = loadSettings();
    this.feed = $('kill-feed');
    this.toastT = 0;
    this.chatOpen = false;
    this.slotEls = {};
    this.pieceEls = {};
    this.matEls = {};
    this.hitT = 0;
    this.onSlot = null; this.onPiece = null; this.onMat = null; this.onChatSend = null;
  }

  // ----- configurações -----
  bindSettings(onChange) {
    document.querySelectorAll('[data-setting]').forEach((el) => {
      const key = el.dataset.setting;
      const apply = () => {
        let v = el.type === 'checkbox' ? el.checked : el.value;
        if (el.type === 'range') v = parseFloat(v);
        this.settings[key] = v;
        const out = document.querySelector(`[data-out="${key}"]`);
        if (out) out.textContent = el.type === 'range' ? (key === 'volume' ? Math.round(v) + '%' : String(Math.round(v * 100) / 100)) : '';
        saveSettings(this.settings);
        onChange(key, v);
      };
      if (el.type === 'checkbox') el.checked = !!this.settings[key]; else el.value = this.settings[key];
      el.addEventListener('input', apply);
      el.addEventListener('change', apply);
      const out = document.querySelector(`[data-out="${key}"]`);
      if (out && el.type === 'range') out.textContent = key === 'volume' ? Math.round(this.settings[key]) + '%' : String(Math.round(this.settings[key] * 100) / 100);
    });
  }

  // ----- construção do HUD -----
  buildInventory() {
    const inv = $('inventory');
    inv.innerHTML = '';
    const order = [1, 2, 3, 4, 5, 6, 7];
    for (const n of order) {
      const b = document.createElement('button');
      b.className = 'slot ui-interactive';
      const id = SLOT_WEAPON[n];
      b.innerHTML = `<i>${n}</i><span>${n === BUILD_SLOT ? 'Constr.' : SHORT_NAMES[id] || WEAPONS[id].name}</span>`;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (this.onSlot) this.onSlot(n); });
      inv.appendChild(b);
      this.slotEls[n] = b;
    }
    const panel = $('build-panel');
    panel.innerHTML = '';
    PIECE_LIST.forEach((id, i) => {
      const b = document.createElement('button');
      b.className = 'piece ui-interactive';
      b.innerHTML = `<span>${PIECES[id].name}</span><small>${PIECES[id].cost}</small>`;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (this.onPiece) this.onPiece(id); });
      panel.appendChild(b);
      this.pieceEls[id] = b;
    });
    const mats = $('mats');
    mats.innerHTML = '';
    for (const id of MAT_LIST) {
      const d = document.createElement('div');
      d.className = 'mat ui-interactive m-' + id;
      d.innerHTML = `<i></i><b>0</b><small>${MATS[id].name}</small>`;
      d.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (this.onMat) this.onMat(id); });
      mats.appendChild(d);
      this.matEls[id] = d;
    }
  }

  showHUD(b) { $('hud').classList.toggle('hidden', !b); }
  setActiveSlot(n) { for (const k in this.slotEls) this.slotEls[k].classList.toggle('active', Number(k) === n); }
  setBuildMode(on, pieceId, matId, variantName) {
    $('hud').classList.toggle('building', on);
    for (const id in this.pieceEls) this.pieceEls[id].classList.toggle('active', id === pieceId);
    for (const id in this.matEls) this.matEls[id].classList.toggle('active', id === matId);
    $('build-info').textContent = on ? `${PIECES[pieceId].name} · ${MATS[matId].name} · custo ${PIECES[pieceId].cost}` + (variantName ? ` · ${variantName}` : '') : '';
  }
  setHealth(hp, sh) {
    $('hp-fill').style.width = Math.max(0, hp) + '%'; $('hp-txt').textContent = Math.max(0, Math.round(hp));
    $('sh-fill').style.width = Math.max(0, sh) + '%'; $('sh-txt').textContent = Math.max(0, Math.round(sh));
    $('hp-fill').classList.toggle('low', hp <= 30);
  }
  setAmmo(weaponId, mag, reserve, reloadFrac) {
    const wrap = $('ammo');
    if (!weaponId) { wrap.classList.add('hidden'); return; }
    wrap.classList.remove('hidden');
    $('wname').textContent = WEAPONS[weaponId].name;
    $('ammo-mag').textContent = mag;
    $('ammo-res').textContent = '/' + reserve;
    $('ammo-mag').classList.toggle('empty', mag === 0);
    $('reload-bar').style.display = reloadFrac > 0 ? 'block' : 'none';
    $('reload-bar').firstElementChild.style.width = Math.round((1 - reloadFrac) * 100) + '%';
  }
  setMats(mats) {
    for (const id of MAT_LIST) {
      const b = this.matEls[id] && this.matEls[id].querySelector('b');
      if (b) b.textContent = mats[id] | 0;
    }
  }
  setCounts(alive, total, kills) {
    $('pc-alive').textContent = alive; $('pc-total').textContent = total; $('pc-kills').textContent = kills;
  }
  setFPS(n, mode) {
    const el = $('fps');
    el.style.display = this.settings.fps ? 'inline-block' : 'none';
    el.textContent = n + ' FPS' + (mode ? ' · ' + mode : '');
  }
  crosshair(aim, build, scoped) {
    const c = $('crosshair');
    c.classList.toggle('aim', aim);
    c.classList.toggle('build', build);
    c.classList.toggle('hidden', !!scoped);
    $('scope').classList.toggle('on', !!scoped);
  }
  prompt(text) {
    const p = $('prompt');
    if (text) { p.textContent = text; p.classList.add('on'); } else p.classList.remove('on');
  }
  toast(msg, ms = 2200) {
    const t = $('toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('on'), ms);
  }
  killFeed(text, mine) {
    const d = document.createElement('div');
    d.className = 'feed-item' + (mine ? ' mine' : '');
    d.textContent = text;
    this.feed.appendChild(d);
    while (this.feed.children.length > 5) this.feed.removeChild(this.feed.firstChild);
    setTimeout(() => d.remove(), 7000);
  }
  chat(name, msg, mine) {
    const log = $('chat-log');
    const d = document.createElement('div');
    d.className = 'chat-line' + (mine ? ' mine' : '');
    const b = document.createElement('b'); b.textContent = name + ': ';
    d.appendChild(b); d.appendChild(document.createTextNode(msg));
    log.appendChild(d);
    while (log.children.length > 40) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
    setTimeout(() => d.classList.add('old'), 9000);
  }
  openChat() {
    this.chatOpen = true;
    $('chat').classList.add('open');
    const inp = $('chat-input');
    $('chat-form').classList.remove('hidden');
    inp.value = '';
    setTimeout(() => inp.focus(), 30);
  }
  closeChat() {
    this.chatOpen = false;
    $('chat').classList.remove('open');
    $('chat-form').classList.add('hidden');
    $('chat-input').blur();
  }
  bindChat(onSend, onClose) {
    $('chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('chat-input').value.trim();
      if (v) onSend(v);
      this.closeChat(); onClose();
    });
    $('chat-input').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { this.closeChat(); onClose(); }
      e.stopPropagation();
    });
  }
  hitMarker(head, kill) {
    const h = $('hitmarker');
    h.className = 'on' + (head ? ' head' : '') + (kill ? ' kill' : '');
    clearTimeout(this.hitT);
    this.hitT = setTimeout(() => { h.className = ''; }, kill ? 350 : 160);
  }
  damageFlash(strength = 1) {
    const v = $('vignette');
    v.style.opacity = String(Math.min(1, 0.35 + strength * 0.5));
    clearTimeout(this.vigT);
    this.vigT = setTimeout(() => { v.style.opacity = '0'; }, 220);
  }
  floatText(x, y, text, cls) {
    const layer = $('dmg-layer');
    if (layer.children.length > 24) layer.removeChild(layer.firstChild);
    const d = document.createElement('div');
    d.className = 'dmg ' + (cls || '');
    d.textContent = text;
    d.style.left = x + 'px'; d.style.top = y + 'px';
    layer.appendChild(d);
    setTimeout(() => d.remove(), 900);
  }
  death(show, by, secs) {
    $('death').classList.toggle('hidden', !show);
    if (show) {
      $('death-by').textContent = by ? 'Eliminado por ' + by : 'Você foi eliminado';
      $('death-timer').textContent = 'Reaparecendo em ' + Math.max(0, Math.ceil(secs)) + 's';
    }
  }
  scoreboard(rows, show) {
    const sb = $('scoreboard');
    sb.classList.toggle('hidden', !show);
    if (!show) return;
    rows.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    sb.innerHTML = '<table><tr><th>Jogador</th><th>Elim.</th><th>Mortes</th></tr>' +
      rows.map((r) => `<tr class="${r.me ? 'me' : ''}"><td>${r.name.replace(/[<>&]/g, '')}</td><td>${r.kills}</td><td>${r.deaths}</td></tr>`).join('') + '</table>';
  }
  rotateHint(show) { $('rotate-hint').classList.toggle('hidden', !show); }
  setStatus(text, ok) { const s = $('net-status'); s.textContent = text; s.className = ok ? 'ok' : ''; }
  showStart(b) { $('start').classList.toggle('hidden', !b); }
  showPause(b) { $('pause').classList.toggle('hidden', !b); }
  variantName(piece) { return VARIANTS[piece.type] ? VARIANT_NAMES[piece.type][piece.variant] : ''; }
}
