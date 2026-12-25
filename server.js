// Banana Canopy multiplayer server for Render
// Uses the WebSocket message format already implemented in index.html.
const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const PORT = process.env.PORT || 10000;
const OWNER_KEY = process.env.OWNER_KEY || ""; // Optional: set this in Render Environment
const MAX_PER_ROOM = 10;
const MAX_MESSAGE_BYTES = 16 * 1024;
const rooms = new Map();
const clients = new Map();
const bans = new Map();

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
  if (pathname === "/health") {
    res.writeHead(200, {"content-type":"text/plain"}); return res.end("ok");
  }
  if (pathname !== "/" && pathname !== "/index.html" && pathname !== "/manifest.webmanifest") {
    res.writeHead(404); return res.end("Not found");
  }
  const file = pathname === "/manifest.webmanifest" ? "manifest.webmanifest" : "index.html";
  fs.readFile(path.join(__dirname, file), (err, data) => {
    if (err) { res.writeHead(404); return res.end("Game file not found"); }
    res.writeHead(200, {"content-type": file.endsWith("webmanifest") ? "application/manifest+json" : "text/html; charset=utf-8"});
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server, maxPayload: MAX_MESSAGE_BYTES });
const send = (ws, data) => {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
};
function members(room) {
  return [...(rooms.get(room) || [])].map(id => clients.get(id)).filter(Boolean);
}
function broadcast(room, data, exceptId) {
  for (const c of members(room)) if (c.id !== exceptId) send(c.ws, data);
}
function leave(c) {
  if (!c.room) return;
  const old = c.room;
  rooms.get(old)?.delete(c.id);
  if (rooms.get(old)?.size === 0) rooms.delete(old);
  c.room = null;
  broadcast(old, {left:c.id});
}
function join(c, requested) {
  leave(c);
  let room;
  if (requested == null) {
    // Put public players into the first available public room.
    let n = 1;
    while (true) {
      const candidate = `PUBLIC-${n}`;
      if (!rooms.has(candidate) || rooms.get(candidate).size < MAX_PER_ROOM) { room = candidate; break; }
      n++;
    }
  } else {
    room = String(requested).toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 16);
    if (room.length < 4) return send(c.ws, {error:"Room code must be at least 4 characters"});
  }
  if (!rooms.has(room)) rooms.set(room, new Set());
  const set = rooms.get(room);
  if (set.size >= MAX_PER_ROOM) return send(c.ws, {full:true});
  c.room = room;
  set.add(c.id);
  send(c.ws, {joined:room});
  // Send current player poses to the new player.
  for (const other of members(room)) {
    if (other.id !== c.id && other.pose) send(c.ws, other.pose);
  }
  broadcast(room, {id:c.id, p:c.pose?.p || [0,0,0,0,0,0,0,0,0], w:c.pose?.w || 0, owner:c.owner}, c.id);
}
wss.on("connection", ws => {
  const c = {ws, id:Math.floor(Math.random()*60000)+1, room:null, device:"", owner:false, pose:null, lastVoice:0};
  while ([...clients.values()].some(x => x.id === c.id)) c.id = Math.floor(Math.random()*60000)+1;
  clients.set(c.id, c);
  ws.on("message", (raw, isBinary) => {
    if (isBinary) {
      if (!c.room || c.room.startsWith("PUBLIC") || raw.length > 8192) return;
      const now = Date.now();
      if (now - c.lastVoice < 35) return; // simple rate limit
      c.lastVoice = now;
      // Prefix PCM audio with the sender's numeric player id for the existing client.
      const packet = Buffer.allocUnsafe(raw.length + 2);
      packet.writeUInt16LE(c.id, 0); raw.copy(packet, 2);
      for (const other of members(c.room)) {
        if (other.id !== c.id && other.ws.readyState === WebSocket.OPEN) other.ws.send(packet, {binary:true});
      }
      return;
    }
    let d;
    try { d = JSON.parse(raw.toString()); } catch { return; }
    if (d.hello) {
      c.device = String(d.hello).slice(0,100);
      const until = bans.get(c.device) || 0;
      if (until > Date.now()) { send(ws,{banned:true}); ws.close(); return; }
      c.owner = !!OWNER_KEY && d.key === OWNER_KEY;
      send(ws,{owner:c.owner});
      return;
    }
    if (d.try && OWNER_KEY && String(d.try) === OWNER_KEY) {
      c.owner = true; send(ws,{owner:true}); return;
    }
    if (d.join !== undefined) { join(c, d.join); return; }
    if (d.p && Array.isArray(d.p) && d.p.length === 9 && d.p.every(Number.isFinite) && c.room) {
      c.pose = {id:c.id, p:d.p, w:Number(d.w)||0, owner:c.owner};
      broadcast(c.room, c.pose, c.id); return;
    }
    if ((d.kick || d.ban) && c.owner) {
      const target = members(c.room || "").find(x => x.id === Number(d.kick || d.ban));
      if (!target || target.owner) return;
      if (d.ban && target.device) bans.set(target.device, Date.now()+2*24*60*60*1000);
      send(target.ws, d.ban ? {banned:true} : {kicked:true});
      target.ws.close();
    }
  });
  ws.on("close", () => { leave(c); clients.delete(c.id); });
  ws.on("error", () => {});
});
server.listen(PORT, "0.0.0.0", () => console.log(`Banana Canopy server listening on ${PORT}`));
