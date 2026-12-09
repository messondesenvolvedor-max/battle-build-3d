// controls.js — entrada unificada: teclado + mouse (pointer lock) + toque (joystick virtual, arrastar para olhar, botões).

export function detectTouch() {
  try {
    return ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0 || (window.matchMedia && matchMedia('(pointer: coarse)').matches);
  } catch (e) { return false; }
}

const KEY_ACTIONS = {
  KeyR: 'reload', KeyE: 'interact', KeyB: 'build', KeyG: 'edit', KeyZ: 'prevPiece', KeyX: 'nextPiece', KeyC: 'material', KeyT: 'chat', Enter: 'chat',
  Digit1: 'slot:1', Digit2: 'slot:2', Digit3: 'slot:3', Digit4: 'slot:4', Digit5: 'slot:5', Digit6: 'slot:6', Digit7: 'slot:7',
};

const TOUCH_LOOK_FACTOR = 3.0; // pixels -> "contagem de mouse" equivalente

export class Controls {
  constructor(canvas, layer, touchRoot) {
    this.canvas = canvas;
    this.layer = layer;
    this.touchRoot = touchRoot;
    this.enabled = false;
    this.touchUI = false;
    this.locked = false;
    this.keys = new Set();
    this.joy = { id: null, x: 0, y: 0, ox: 0, oy: 0, mag: 0 };
    this.look = { id: null, lx: 0, ly: 0 };
    this.lookX = 0; this.lookY = 0;
    this.fireHeld = false; this.firePressed = false;
    this.aimHeld = false; this.aimToggle = false;
    this.jumpHeld = false;
    this.scoreHeld = false;
    this.actions = [];
    this.scale = 1;
    this.moveX = 0; this.moveY = 0; this.sprint = false;
    this.onLockChange = null;
    this.onAction = null;
    this._bindKeyboard();
    this._bindMouse();
    this._buildTouchUI();
    this._bindTouchLayer();
    // evita zoom/scroll acidental no celular
    const stop = (e) => { if (this.enabled && this.touchUI) e.preventDefault(); };
    document.addEventListener('touchmove', stop, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('contextmenu', (e) => { if (this.enabled) e.preventDefault(); });
  }

  get aim() { return this.aimHeld || this.aimToggle; }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.releaseAll();
    this.layer.style.display = on && this.touchUI ? 'block' : 'none';
  }
  setTouchUI(on) {
    this.touchUI = on;
    document.body.classList.toggle('touch', on);
    this.layer.style.display = this.enabled && on ? 'block' : 'none';
  }
  setScale(s) {
    this.scale = s;
    document.documentElement.style.setProperty('--tscale', String(s));
  }
  setBuildMode(b) { this.touchRoot.classList.toggle('build-mode', b); }
  setAimActive(b) { const el = this.touchRoot.querySelector('[data-a="aim"]'); if (el) el.classList.toggle('on', b); }
  releaseAll() {
    this.keys.clear();
    this.fireHeld = false; this.aimHeld = false; this.jumpHeld = false; this.scoreHeld = false;
    this.joy.id = null; this.joy.x = this.joy.y = 0; this.joy.mag = 0;
    this.look.id = null;
    const base = document.getElementById('joy-base');
    if (base) base.classList.remove('active');
  }
  push(a) { this.actions.push(a); if (this.onAction) this.onAction(a); }

  lock() {
    if (this.touchUI && !this.canvas.requestPointerLock) return;
    try {
      const r = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
      if (r && r.catch) r.catch(() => {});
    } catch (e) { /* ignorado */ }
  }
  unlock() { try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) { /* ignorado */ } }

  // ---------- teclado ----------
  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.code === 'Tab') { e.preventDefault(); this.scoreHeld = true; return; }
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') this.jumpHeld = true;
      const a = KEY_ACTIONS[e.code];
      if (a) { e.preventDefault(); this.push(a); }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Space') this.jumpHeld = false;
      if (e.code === 'Tab') this.scoreHeld = false;
    });
    window.addEventListener('blur', () => this.releaseAll());
  }

  // ---------- mouse ----------
  _bindMouse() {
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) { this.fireHeld = false; this.aimHeld = false; }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled || !this.locked) return;
      this.lookX += e.movementX || 0;
      this.lookY += e.movementY || 0;
    });
    window.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (!this.locked) return;
      if (e.button === 0) { this.fireHeld = true; this.firePressed = true; }
      else if (e.button === 2) { this.aimHeld = true; this.push('rmb'); }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.fireHeld = false;
      else if (e.button === 2) this.aimHeld = false;
    });
    window.addEventListener('wheel', (e) => {
      if (!this.enabled || !this.locked) return;
      this.push('wheel:' + (e.deltaY > 0 ? 1 : -1));
    }, { passive: true });
    this.canvas.addEventListener('click', () => { if (this.enabled && !this.locked && !this.touchUI) this.lock(); });
  }

  // ---------- toque ----------
  _buildTouchUI() {
    const r = this.touchRoot;
    r.innerHTML = `
      <div id="joy-base"><div id="joy-knob"></div></div>
      <div id="joy-hint">◀ mover</div>
      <button class="tbtn t-fire" data-a="fire"><span>ATIRAR</span></button>
      <button class="tbtn t-jump" data-a="jump"><span>PULAR</span></button>
      <button class="tbtn t-aim" data-a="aim"><span>MIRAR</span></button>
      <button class="tbtn t-reload weapon-only" data-a="reload"><span>RECARR.</span></button>
      <button class="tbtn t-use" data-a="interact"><span>USAR</span></button>
      <button class="tbtn t-build" data-a="build"><span>🧱 CONSTR.</span></button>
      <button class="tbtn t-destroy build-only" data-a="rmb"><span>DEMOLIR</span></button>
      <button class="tbtn t-rotate build-only" data-a="rotate"><span>GIRAR</span></button>
      <button class="tbtn t-edit build-only" data-a="edit"><span>EDITAR</span></button>
      <button class="tbtn t-mat build-only" data-a="material"><span>MATERIAL</span></button>
      <button class="tbtn t-prev build-only" data-a="prevPiece"><span>◀</span></button>
      <button class="tbtn t-next build-only" data-a="nextPiece"><span>▶</span></button>`;
    r.querySelectorAll('.tbtn').forEach((b) => this._bindButton(b));
  }

  _bindButton(b) {
    const a = b.dataset.a;
    const holdMove = a === 'fire'; // arrastar o dedo no botão de tiro também gira a câmera
    let lx = 0, ly = 0, pid = null;
    b.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      e.preventDefault(); e.stopPropagation();
      pid = e.pointerId; lx = e.clientX; ly = e.clientY;
      try { b.setPointerCapture(e.pointerId); } catch (err) { /* ignorado */ }
      b.classList.add('down');
      switch (a) {
        case 'fire': this.fireHeld = true; this.firePressed = true; break;
        case 'jump': this.jumpHeld = true; break;
        case 'aim': this.aimToggle = !this.aimToggle; b.classList.toggle('on', this.aimToggle); break;
        default: this.push(a);
      }
    });
    b.addEventListener('pointermove', (e) => {
      if (!holdMove || pid !== e.pointerId) return;
      this.lookX += (e.clientX - lx) * TOUCH_LOOK_FACTOR; this.lookY += (e.clientY - ly) * TOUCH_LOOK_FACTOR;
      lx = e.clientX; ly = e.clientY;
    });
    const up = (e) => {
      if (pid !== null && e.pointerId !== pid) return;
      pid = null;
      b.classList.remove('down');
      if (a === 'fire') this.fireHeld = false;
      else if (a === 'jump') this.jumpHeld = false;
    };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('lostpointercapture', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _bindTouchLayer() {
    const L = this.layer;
    const base = () => document.getElementById('joy-base');
    const knob = () => document.getElementById('joy-knob');
    L.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse') { if (!this.locked) this.lock(); return; }
      e.preventDefault();
      const left = e.clientX < window.innerWidth * 0.42;
      if (left && this.joy.id === null) {
        this.joy.id = e.pointerId; this.joy.ox = e.clientX; this.joy.oy = e.clientY;
        const b = base();
        b.style.left = e.clientX + 'px'; b.style.top = e.clientY + 'px';
        b.classList.add('active');
        knob().style.transform = 'translate(-50%,-50%)';
        try { L.setPointerCapture(e.pointerId); } catch (err) { /* ignorado */ }
      } else if (!left && this.look.id === null) {
        this.look.id = e.pointerId; this.look.lx = e.clientX; this.look.ly = e.clientY;
        try { L.setPointerCapture(e.pointerId); } catch (err) { /* ignorado */ }
      }
    });
    L.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.joy.id) {
        const R = 58 * this.scale;
        let dx = e.clientX - this.joy.ox, dy = e.clientY - this.joy.oy;
        const len = Math.hypot(dx, dy);
        if (len > R) { dx = dx / len * R; dy = dy / len * R; }
        knob().style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        let vx = dx / R, vy = -dy / R;
        const m = Math.hypot(vx, vy);
        if (m < 0.12) { vx = 0; vy = 0; }
        this.joy.x = vx; this.joy.y = vy; this.joy.mag = m;
      } else if (e.pointerId === this.look.id) {
        this.lookX += (e.clientX - this.look.lx) * TOUCH_LOOK_FACTOR;
        this.lookY += (e.clientY - this.look.ly) * TOUCH_LOOK_FACTOR;
        this.look.lx = e.clientX; this.look.ly = e.clientY;
      }
    });
    const end = (e) => {
      if (e.pointerId === this.joy.id) {
        this.joy.id = null; this.joy.x = this.joy.y = 0; this.joy.mag = 0;
        base().classList.remove('active');
      } else if (e.pointerId === this.look.id) this.look.id = null;
    };
    L.addEventListener('pointerup', end);
    L.addEventListener('pointercancel', end);
    L.addEventListener('lostpointercapture', end);
  }

  // ---------- leitura por frame ----------
  poll() {
    let x = 0, y = 0;
    const k = this.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    x += this.joy.x; y += this.joy.y;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    this.moveX = x; this.moveY = y;
    this.sprint = k.has('ShiftLeft') || k.has('ShiftRight') || this.joy.mag > 0.92;
  }
  takeLook() {
    const r = { x: this.lookX, y: this.lookY };
    this.lookX = 0; this.lookY = 0;
    return r;
  }
  takeFirePressed() { const v = this.firePressed; this.firePressed = false; return v; }
  takeActions() {
    if (!this.actions.length) return this.actions;
    const a = this.actions; this.actions = [];
    return a;
  }
}
