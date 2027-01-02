// Gorilla game server: serves the game, relays players, and handles owner kick and ban.
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const OWNER_KEY = 'PLAYGRIMLOCK';
const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;
const files = { '/manifest.webmanifest': 'application/manifest+json', '/icon-192.png': 'image/png', '/icon-512.png': 'image/png' };
const web = http.createServer((req, res) => {
  const name = files[req.url] ? req.url.slice(1) : 'index.html';
  res.writeHead(200, { 'Content-Type': files[req.url] || 'text/html; charset=utf-8' });
  fs.createReadStream(path.join(__dirname, name)).pipe(res);
});
const wss = new WebSocketServer({ server: web, maxPayload: 4096 });
const rooms = new Map(), bans = new Map();
let nextId = 1;
const send = (ws, data) => ws.readyState === 1 && ws.send(JSON.stringify(data));
const banned = ws => !ws.owner && [ws.ip, ws.device].some(k => k && bans.get(k) > Date.now());
function leave(ws) {
  const room = rooms.get(ws.room);
  if (!room) return;
  room.delete(ws);
  room.forEach(o => send(o, { left: ws.id }));
  if (!room.size) rooms.delete(ws.room);
  ws.room = null;
}
function join(ws, code) {
  leave(ws);
  if (banned(ws)) return send(ws, { banned: true });
  let name;
  if (code === null) {
    let n = 1;
    while ((rooms.get('PUBLIC ' + n)?.size || 0) >= 10) n++;
    name = 'PUBLIC ' + n;
  } else {
    if (!/^[A-Z]{4,8}$/.test(code)) return;
    name = code;
  }
  const room = rooms.get(name) || new Set();
  if (room.size >= 10) return send(ws, { full: true });
  rooms.set(name, room.add(ws));
  ws.room = name;
  send(ws, { joined: name });
}
wss.on('connection', (ws, req) => {
  ws.id = String(nextId++);
  ws.ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
  let count = 0, since = Date.now();
  ws.on('error', () => {});
  ws.on('close', () => leave(ws));
  ws.on('message', (raw, isBinary) => {
    if (Date.now() - since > 1000) { count = 0; since = Date.now(); }
    if (++count > 40) return;
    // voice: passed on only inside private rooms
    if (isBinary) {
      const room = rooms.get(ws.room);
      if (!room || ws.room.startsWith('PUBLIC') || raw.length % 2) return;
      const id = Buffer.alloc(2);
      id.writeUInt16LE(Number(ws.id) % 65536);
      const packet = Buffer.concat([id, raw]);
      room.forEach(o => o !== ws && o.readyState === 1 && o.send(packet));
      return;
    }
    if (raw.length > 1024) return;
    let d;
    try { d = JSON.parse(raw); } catch { return; }
    if (!d) return;
    if (d.hello !== undefined && ws.device === undefined) {
      ws.device = String(d.hello).slice(0, 40);
      ws.owner = OWNER_KEY.length >= 8 && String(d.key).toUpperCase() === OWNER_KEY;
      return send(ws, { owner: ws.owner });
    }
    // checked after every letter typed on the in-game computer, so no button is needed
    if (typeof d.try === 'string') {
      if (OWNER_KEY.length >= 8 && d.try.endsWith(OWNER_KEY)) { ws.owner = true; send(ws, { owner: true }); }
      return;
    }
    if (d.join !== undefined) return join(ws, d.join);
    const room = rooms.get(ws.room);
    if (!room) return;
    if ((d.kick || d.ban) && ws.owner) {
      const t = [...room].find(o => o.id === (d.kick || d.ban));
      if (!t || t.owner) return;
      if (d.ban) [t.ip, t.device].forEach(k => k && bans.set(k, Date.now() + TWO_DAYS));
      send(t, d.ban ? { banned: true } : { kicked: true });
      return leave(t);
    }
    if (!Array.isArray(d.p) || d.p.length !== 9 || !d.p.every(Number.isFinite)) return;
    room.forEach(o => o !== ws && send(o, { id: ws.id, p: d.p, owner: ws.owner && d.tag === true, w: d.w & 63, role: ws.owner && [1, 2, 3].includes(d.role) ? d.role : 0, m: d.m === true, lv: Number.isInteger(d.lv) && d.lv >= 0 && d.lv < 10000 ? d.lv : -1 }));
  });
});
web.listen(process.env.PORT || 3000, () => console.log('Game server running'));
