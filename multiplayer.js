// multiplayer.js — camada de rede. Tenta conectar ao servidor Node.js (Socket.IO); se não houver servidor,
// roda a mesma simulação autoritativa localmente (modo offline com bots), com a mesma API.
import { GameSim } from './sim.js';

class Emitter {
  constructor() { this.h = {}; }
  on(ev, fn) { (this.h[ev] || (this.h[ev] = [])).push(fn); return this; }
  fire(ev, data) { const a = this.h[ev]; if (a) for (const fn of a) fn(data); }
}

class LocalTransport extends Emitter {
  constructor(bots) {
    super();
    this.mode = 'offline';
    this.id = 'local';
    this.sim = new GameSim((to, ev, d) => this.deliver(to, ev, d), { bots });
  }
  deliver(to, ev, d) {
    if (to === null || to === this.id || (to && typeof to === 'object' && to.except !== this.id)) this.fire(ev, d);
  }
  connect(name) { this.sim.addPlayer(this.id, name); }
  send(ev, data) { this.sim.handle(this.id, ev, data); }
  update(dt) { this.sim.tick(dt); }
}

class SocketTransport extends Emitter {
  constructor(socket) {
    super();
    this.mode = 'online';
    this.socket = socket;
    this.id = socket.id;
    socket.onAny((ev, data) => this.fire(ev, data));
    socket.on('disconnect', () => this.fire('disconnect', {}));
  }
  connect(name) { this.socket.emit('join', { name }); }
  send(ev, data) { this.socket.emit(ev, data); }
  update() {}
}

function loadScript(src, timeout) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    const t = setTimeout(() => { s.remove(); reject(new Error('timeout')); }, timeout);
    s.src = src;
    s.onload = () => { clearTimeout(t); resolve(); };
    s.onerror = () => { clearTimeout(t); s.remove(); reject(new Error('erro ao carregar')); };
    document.head.appendChild(s);
  });
}

// opts.server: URL do servidor (opcional, ?server=http://IP:3000). opts.bots: bots no modo offline.
export async function createNetwork(opts = {}) {
  const base = (opts.server || '').replace(/\/$/, '');
  if (location.protocol !== 'file:' || base) {
    try {
      await loadScript(base + '/socket.io/socket.io.js', 2500);
      if (typeof window.io === 'function') {
        const socket = window.io(base || undefined, { transports: ['websocket', 'polling'], timeout: 3500, reconnection: false });
        await new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('timeout')), 4500);
          socket.on('connect', () => { clearTimeout(t); resolve(); });
          socket.on('connect_error', (e) => { clearTimeout(t); reject(e); });
        });
        return new SocketTransport(socket);
      }
    } catch (e) { /* sem servidor: modo offline */ }
  }
  return new LocalTransport(opts.bots == null ? 5 : opts.bots);
}
