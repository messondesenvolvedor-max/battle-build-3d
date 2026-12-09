// BATTLE BUILD 3D — servidor multiplayer (Node.js + Socket.IO)
// Serve os arquivos do jogo e roda a simulação autoritativa (sim.js):
// o servidor valida tiros, dano, construções, materiais e movimento.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { GameSim } from './sim.js';

const PORT = Number(process.env.PORT) || 3000;
const BOTS = process.env.BOTS == null || process.env.BOTS === '' ? 4 : Math.max(0, Math.min(16, Number(process.env.BOTS) || 0));
const TICK_MS = 33; // ~30 Hz
const MAX_PLAYERS = 32;
const MAX_MSG_PER_SEC = 150; // proteção contra flood por conexão

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const STATIC = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/style.css': 'style.css',
  '/main.js': 'main.js',
  '/player.js': 'player.js',
  '/world.js': 'world.js',
  '/building.js': 'building.js',
  '/weapons.js': 'weapons.js',
  '/multiplayer.js': 'multiplayer.js',
  '/interface.js': 'interface.js',
  '/controls.js': 'controls.js',
  '/shared.js': 'shared.js',
  '/sim.js': 'sim.js',
};
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

const httpServer = http.createServer((req, res) => {
  let pathname = '/';
  try { pathname = new URL(req.url, 'http://x').pathname; } catch { /* mantém '/' */ }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  if (pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
  const file = STATIC[pathname];
  if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado'); return; }
  fs.readFile(path.join(ROOT, file), (err, data) => {
    if (err) { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Erro ao ler arquivo'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

const io = new Server(httpServer, {
  cors: { origin: '*' },
  maxHttpBufferSize: 1e5,
  pingInterval: 10000,
  pingTimeout: 15000,
});

// emit(to, ev, data): to = null (todos) | id | {except: id}
const sim = new GameSim((to, ev, data) => {
  if (to == null) io.emit(ev, data);
  else if (typeof to === 'string') io.to(to).emit(ev, data);
  else if (to.except) io.except(to.except).emit(ev, data);
}, { bots: BOTS });

const CLIENT_EVENTS = new Set(['state', 'shoot', 'build', 'destroy', 'edit', 'gather', 'loot', 'chat']);

io.on('connection', (socket) => {
  let joined = false;
  let winStart = Date.now();
  let winCount = 0;

  socket.on('join', (d) => {
    if (joined) return;
    if (sim.players.size - countBots() >= MAX_PLAYERS) { socket.emit('berr', { m: 'Servidor cheio' }); socket.disconnect(true); return; }
    joined = true;
    const name = d && typeof d === 'object' ? d.name : '';
    sim.addPlayer(socket.id, typeof name === 'string' ? name : '');
    console.log(`[+] ${socket.id} entrou (${humans()} jogadores)`);
  });

  socket.onAny((ev, data) => {
    if (!joined || !CLIENT_EVENTS.has(ev)) return;
    const now = Date.now();
    if (now - winStart > 1000) { winStart = now; winCount = 0; }
    if (++winCount > MAX_MSG_PER_SEC) return;
    try { sim.handle(socket.id, ev, data); } catch (e) { console.error('Erro ao tratar evento', ev, e); }
  });

  socket.on('disconnect', () => {
    if (!joined) return;
    sim.removePlayer(socket.id);
    console.log(`[-] ${socket.id} saiu (${humans()} jogadores)`);
  });
});

function countBots() { let n = 0; for (const p of sim.players.values()) if (p.bot) n++; return n; }
function humans() { return sim.players.size - countBots(); }

let last = performance.now();
const loop = setInterval(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  try { sim.tick(dt); } catch (e) { console.error('Erro no tick', e); }
}, TICK_MS);

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  }
  return out;
}

httpServer.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`A porta ${PORT} já está em uso. Use outra: PORT=3001 npm start`);
  else console.error(e);
  process.exit(1);
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log('\n  BATTLE BUILD 3D — servidor no ar\n');
  console.log(`  Neste computador : http://localhost:${PORT}`);
  for (const ip of lanAddresses()) console.log(`  No celular (Wi-Fi): http://${ip}:${PORT}`);
  console.log(`  Bots: ${BOTS}  (mude com BOTS=0 npm start)\n`);
});

function shutdown() {
  clearInterval(loop);
  io.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
