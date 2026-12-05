import * as THREE from 'three';

// ============================================================
// НАСТРОЙКИ СЕТИ (ВАШ СЕРВЕР VERCEL)
// ============================================================
// ВНИМАНИЕ: Вставьте сюда ваш домен из Vercel БЕЗ https://
const PEER_HOST = 'peerjs-server-vercel.vercel.app'; 

// ============================================================
// КОНСТАНТЫ
// ============================================================
const CHUNK_SIZE = 16;
const WORLD_HEIGHT = 48;
const IS_MOBILE = /Android|iPhone|iPad|iPod|Windows Phone|Mobi/i.test(navigator.userAgent);
const SAVE_KEY = 'mycraft_save_v1';

// ============================================================
// БЛОКИ
// ============================================================
const BLOCKS = {
  1: { name: 'Трава',    colors: { top: 0x6aa84f, side: 0x8b6a3f, bottom: 0x8b6a3f } },
  2: { name: 'Земля',    colors: { top: 0x8b6a3f, side: 0x8b6a3f, bottom: 0x8b6a3f } },
  3: { name: 'Камень',   colors: { top: 0x9a9a9a, side: 0x8a8a8a, bottom: 0x7a7a7a } },
  4: { name: 'Дерево',   colors: { top: 0xb08b52, side: 0x6b4f2a, bottom: 0xb08b52 } },
  5: { name: 'Листва',   colors: { top: 0x3f7f2f, side: 0x356b28, bottom: 0x2d5a22 } },
  6: { name: 'Песок',    colors: { top: 0xe0d090, side: 0xd8c888, bottom: 0xc8b878 } },
  7: { name: 'Доски',    colors: { top: 0xc8a060, side: 0xb89050, bottom: 0xa88048 } },
  8: { name: 'Кирпич',   colors: { top: 0xa04030, side: 0x904030, bottom: 0x803028 } },
};
const HOTBAR = [1, 2, 3, 4, 5, 6, 7, 8];
let selected = 0;

// ============================================================
// СОСТОЯНИЕ МИРА
// ============================================================
let seed = Math.floor(Math.random() * 1000000);
const chunks = new Map();
const worldDiffs = new Map();
let viewDistance = 4;
let sensitivity = 1.0;

class Chunk {
  constructor(cx, cz) {
    this.cx = cx; this.cz = cz;
    this.data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
    this.mesh = null;
    this.dirty = true;
  }
  idx(x, y, z) { return x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE; }
  get(x, y, z) {
    if (x < 0 || x >= CHUNK_SIZE || y < 0 || y >= WORLD_HEIGHT || z < 0 || z >= CHUNK_SIZE) return 0;
    return this.data[this.idx(x, y, z)];
  }
  set(x, y, z, v) {
    if (x < 0 || x >= CHUNK_SIZE || y < 0 || y >= WORLD_HEIGHT || z < 0 || z >= CHUNK_SIZE) return;
    this.data[this.idx(x, y, z)] = v;
  }
}

const chunkKey = (cx, cz) => cx + ',' + cz;
const getChunk = (cx, cz) => chunks.get(chunkKey(cx, cz));

function getBlock(x, y, z) {
  if (y < 0 || y >= WORLD_HEIGHT) return 0;
  const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
  const c = getChunk(cx, cz);
  if (!c) return 0;
  return c.get(x - cx * CHUNK_SIZE, y, z - cz * CHUNK_SIZE);
}

function setBlockRaw(x, y, z, v) {
  if (y < 0 || y >= WORLD_HEIGHT) return;
  const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
  let c = getChunk(cx, cz);
  if (!c) { c = new Chunk(cx, cz); generateChunk(c); chunks.set(chunkKey(cx, cz), c); }
  c.set(x - cx * CHUNK_SIZE, y, z - cz * CHUNK_SIZE, v);
  markChunkDirty(x, z);
}

function markChunkDirty(wx, wz) {
  const cx = Math.floor(wx / CHUNK_SIZE), cz = Math.floor(wz / CHUNK_SIZE);
  const lx = wx - cx * CHUNK_SIZE, lz = wz - cz * CHUNK_SIZE;
  const mark = (a, b) => { const c = getChunk(a, b); if (c) c.dirty = true; };
  mark(cx, cz);
  if (lx === 0) mark(cx - 1, cz);
  if (lx === CHUNK_SIZE - 1) mark(cx + 1, cz);
  if (lz === 0) mark(cx, cz - 1);
  if (lz === CHUNK_SIZE - 1) mark(cx, cz + 1);
}

// ============================================================
// ШУМ
// ============================================================
function hash(x, z) {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) + seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise2D(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi);
  const c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}
function heightAt(wx, wz) {
  const h = noise2D(wx * 0.02, wz * 0.02) * 12
          + noise2D(wx * 0.06, wz * 0.06) * 4
          + noise2D(wx * 0.15, wz * 0.15) * 1.5;
  return Math.floor(h) + 20;
}

// ============================================================
// ГЕНЕРАЦИЯ ЧАНКА
// ============================================================
function generateChunk(c) {
  const ox = c.cx * CHUNK_SIZE, oz = c.cz * CHUNK_SIZE;
  for (let x = 0; x < CHUNK_SIZE; x++) {
    for (let z = 0; z < CHUNK_SIZE; z++) {
      const wx = ox + x, wz = oz + z;
      const h = heightAt(wx, wz);
      const sandy = h <= 22;
      for (let y = 0; y <= h; y++) {
        let b = 3;
        if (y === h) b = sandy ? 6 : 1;
        else if (y > h - 3) b = sandy ? 6 : 2;
        c.set(x, y, z, b);
      }
      if (!sandy && h > 22 && hash(wx * 17, wz * 13) > 0.985) {
        const th = 4 + Math.floor(hash(wx, wz * 3) * 2);
        for (let t = 1; t <= th; t++) c.set(x, h + t, z, 4);
        const cy = h + th;
        for (let dx = -2; dx <= 2; dx++) {
          for (let dz = -2; dz <= 2; dz++) {
            for (let dy = -1; dy <= 2; dy++) {
              if (dx * dx + dz * dz + dy * dy > 5) continue;
              if (dx === 0 && dz === 0 && dy <= 0) continue;
              const lx = x + dx, lz = z + dz, ly = cy + dy;
              if (ly < WORLD_HEIGHT && c.get(lx, ly, lz) === 0) c.set(lx, ly, lz, 5);
            }
          }
        }
      }
    }
  }
  for (const [k, v] of worldDiffs) {
    const [x, y, z] = k.split(',').map(Number);
    if (x >= ox && x < ox + CHUNK_SIZE && z >= oz && z < oz + CHUNK_SIZE) {
      c.set(x - ox, y, z - oz, v);
    }
  }
}

// ============================================================
// МЕШИ
// ============================================================
const FACES = [
  { n: [ 1, 0, 0], v: [[1,0,1],[1,0,0],[1,1,0],[1,1,1]] },
  { n: [-1, 0, 0], v: [[0,0,0],[0,0,1],[0,1,1],[0,1,0]] },
  { n: [ 0, 1, 0], v: [[0,1,0],[0,1,1],[1,1,1],[1,1,0]], top: true },
  { n: [ 0,-1, 0], v: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]], bottom: true },
  { n: [ 0, 0, 1], v: [[0,0,1],[1,0,1],[1,1,1],[0,1,1]] },
  { n: [ 0, 0,-1], v: [[1,0,0],[0,0,0],[0,1,0],[1,1,0]] }
];

function buildChunkMesh(c) {
  const ox = c.cx * CHUNK_SIZE, oz = c.cz * CHUNK_SIZE;
  const pos = [], col = [], idx = [];
  let vi = 0;
  let hasAny = false;
  for (let i = 0; i < c.data.length; i++) if (c.data[i]) { hasAny = true; break; }

  if (hasAny) {
    for (let y = 0; y < WORLD_HEIGHT; y++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        for (let x = 0; x < CHUNK_SIZE; x++) {
          const b = c.get(x, y, z);
          if (!b) continue;
          const block = BLOCKS[b];
          if (!block) continue;
          for (let f = 0; f < 6; f++) {
            const F = FACES[f];
            const nx = x + F.n[0], ny = y + F.n[1], nz = z + F.n[2];
            if (ny < 0) continue;
            let neighbor;
            if (nx < 0 || nx >= CHUNK_SIZE || nz < 0 || nz >= CHUNK_SIZE) {
              neighbor = getBlock(ox + nx, ny, oz + nz);
            } else {
              neighbor = c.get(nx, ny, nz);
            }
            if (neighbor) continue;
            const clr = F.top ? block.colors.top : (F.bottom ? block.colors.bottom : block.colors.side);
            const r = ((clr >> 16) & 255) / 255;
            const g = ((clr >> 8) & 255) / 255;
            const bl = (clr & 255) / 255;
            for (let k = 0; k < 4; k++) {
              const v = F.v[k];
              pos.push(ox + x + v[0], y + v[1], oz + z + v[2]);
              col.push(r, g, bl);
            }
            idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
            vi += 4;
          }
        }
      }
    }
  }

  if (c.mesh) {
    scene.remove(c.mesh);
    c.mesh.geometry.dispose();
    c.mesh = null;
  }
  if (pos.length === 0) { c.dirty = false; return; }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, worldMat);
  mesh.frustumCulled = true;
  scene.add(mesh);
  c.mesh = mesh;
  c.dirty = false;
}

function ensureChunk(cx, cz) {
  const k = chunkKey(cx, cz);
  let c = chunks.get(k);
  if (!c) {
    c = new Chunk(cx, cz);
    generateChunk(c);
    chunks.set(k, c);
  }
  return c;
}

// ============================================================
// THREE.JS
// ============================================================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fc6e8);
scene.fog = new THREE.Fog(0x8fc6e8, 40, 80);

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 500);
camera.rotation.order = 'YXZ';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.getElementById('game').replaceWith(renderer.domElement);
renderer.domElement.id = 'game';

scene.add(new THREE.AmbientLight(0xffffff, 0.55));
const sun = new THREE.DirectionalLight(0xffffff, 0.6);
sun.position.set(0.5, 1, 0.3);
scene.add(sun);

const worldMat = new THREE.MeshLambertMaterial({ vertexColors: true });

// ============================================================
// ИГРОК
// ============================================================
const player = {
  pos: new THREE.Vector3(0.5, 30, 0.5),
  vel: new THREE.Vector3(),
  onGround: false,
  sneaking: false,
};
let yaw = 0, pitch = 0;
const keys = {};
const P_W = 0.3, P_H = 1.8, EYE = 1.62;

function collidesAt(px, py, pz) {
  const x0 = Math.floor(px - P_W), x1 = Math.floor(px + P_W);
  const y0 = Math.floor(py + 0.001), y1 = Math.floor(py + P_H - 0.001);
  const z0 = Math.floor(pz - P_W), z1 = Math.floor(pz + P_W);
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++)
        if (getBlock(x, y, z)) return true;
  return false;
}

function hasGroundBelow() {
  const p = player.pos;
  const x0 = Math.floor(p.x - P_W), x1 = Math.floor(p.x + P_W);
  const z0 = Math.floor(p.z - P_W), z1 = Math.floor(p.z + P_W);
  const y = Math.floor(p.y - 0.1);
  for (let x = x0; x <= x1; x++)
    for (let z = z0; z <= z1; z++)
      if (getBlock(x, y, z)) return true;
  return false;
}

function moveAxis(axis, amount) {
  if (!amount) return;
  const steps = Math.ceil(Math.abs(amount) / 0.2);
  const step = amount / steps;
  for (let i = 0; i < steps; i++) {
    const old = player.pos[axis];
    player.pos[axis] += step;
    if (player.sneaking && player.onGround && (axis === 'x' || axis === 'z')) {
      if (!hasGroundBelow()) { player.pos[axis] = old; return; }
    }
    if (collidesAt(player.pos.x, player.pos.y, player.pos.z)) {
      player.pos[axis] = old;
      if (axis === 'y') {
        if (step < 0) player.onGround = true;
        player.vel.y = 0;
      } else player.vel[axis] = 0;
      return;
    }
  }
}

function updatePlayer(dt) {
  const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const r = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const wish = new THREE.Vector3();
  if (keys['KeyW'] || keys['ArrowUp']) wish.add(f);
  if (keys['KeyS'] || keys['ArrowDown']) wish.sub(f);
  if (keys['KeyD'] || keys['ArrowRight']) wish.add(r);
  if (keys['KeyA'] || keys['ArrowLeft']) wish.sub(r);

  if (IS_MOBILE && (Math.abs(joyX) > 0.1 || Math.abs(joyY) > 0.1)) {
    wish.add(f.clone().multiplyScalar(-joyY));
    wish.add(r.clone().multiplyScalar(joyX));
  }

  let speed = 6;
  if (player.sneaking) speed *= 0.3;
  if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);

  player.vel.x = wish.x;
  player.vel.z = wish.z;
  player.vel.y -= 26 * dt;
  if (player.vel.y < -55) player.vel.y = -55;

  if ((keys['Space'] || mobileJump) && player.onGround) {
    player.vel.y = 9;
    player.onGround = false;
    mobileJump = false;
  }

  player.onGround = false;
  moveAxis('y', player.vel.y * dt);
  moveAxis('x', player.vel.x * dt);
  moveAxis('z', player.vel.z * dt);

  if (player.pos.y < -10) {
    const h = heightAt(player.pos.x, player.pos.z);
    player.pos.y = h + 2;
    player.vel.set(0, 0, 0);
    ensureChunk(Math.floor(player.pos.x / CHUNK_SIZE), Math.floor(player.pos.z / CHUNK_SIZE));
  }

  camera.position.set(player.pos.x, player.pos.y + EYE, player.pos.z);
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
}

// ============================================================
// РЕЙКАСТ
// ============================================================
function raycastVoxel(ox, oy, oz, dx, dy, dz, maxD) {
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
  const dX = Math.abs(1 / dx), dY = Math.abs(1 / dy), dZ = Math.abs(1 / dz);
  let tX = dx === 0 ? Infinity : (dx > 0 ? (x + 1 - ox) : (ox - x)) * dX;
  let tY = dy === 0 ? Infinity : (dy > 0 ? (y + 1 - oy) : (oy - y)) * dY;
  let tZ = dz === 0 ? Infinity : (dz > 0 ? (z + 1 - oz) : (oz - z)) * dZ;
  let nx = 0, ny = 0, nz = 0, t = 0;
  while (t <= maxD) {
    if (getBlock(x, y, z)) return { x, y, z, nx, ny, nz };
    if (tX < tY && tX < tZ)      { x += sx; t = tX; tX += dX; nx = -sx; ny = 0; nz = 0; }
    else if (tY < tZ)            { y += sy; t = tY; tY += dY; nx = 0; ny = -sy; nz = 0; }
    else                         { z += sz; t = tZ; tZ += dZ; nx = 0; ny = 0; nz = -sz; }
  }
  return null;
}

function getTarget() {
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  return raycastVoxel(camera.position.x, camera.position.y, camera.position.z,
                      dir.x, dir.y, dir.z, 6);
}

// ============================================================
// ДЕЙСТВИЯ С БЛОКАМИ
// ============================================================
function blockIntersectsPlayer(bx, by, bz) {
  const p = player.pos;
  return bx + 1 > p.x - P_W && bx < p.x + P_W &&
         by + 1 > p.y      && by < p.y + P_H &&
         bz + 1 > p.z - P_W && bz < p.z + P_W;
}

function breakBlock() {
  const hit = getTarget();
  if (!hit) return;
  setBlockRaw(hit.x, hit.y, hit.z, 0);
  worldDiffs.set(hit.x + ',' + hit.y + ',' + hit.z, 0);
  if (net.conn) net.send({ type: 'blockChange', x: hit.x, y: hit.y, z: hit.z, id: 0 });
}

function placeBlock() {
  const hit = getTarget();
  if (!hit) return;
  const px = hit.x + hit.nx, py = hit.y + hit.ny, pz = hit.z + hit.nz;
  if (getBlock(px, py, pz)) return;
  if (blockIntersectsPlayer(px, py, pz)) return;
  const id = HOTBAR[selected];
  setBlockRaw(px, py, pz, id);
  worldDiffs.set(px + ',' + py + ',' + pz, id);
  if (net.conn) net.send({ type: 'blockChange', x: px, y: py, z: pz, id });
}

// ============================================================
// СТИВ (персонаж второго игрока)
// ============================================================
function createSteve() {
  const g = new THREE.Group();
  const skin = new THREE.MeshLambertMaterial({ color: 0xc68642 });
  const hair = new THREE.MeshLambertMaterial({ color: 0x3b2a1a });
  const shirt = new THREE.MeshLambertMaterial({ color: 0x00aaaa });
  const pants = new THREE.MeshLambertMaterial({ color: 0x3b3b8f });

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), skin);
  head.position.y = 1.5; g.add(head);
  const hairM = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.1, 0.52), hair);
  hairM.position.y = 1.78; g.add(hairM);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.75, 0.25), shirt);
  body.position.y = 0.875; g.add(body);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.75, 0.2), shirt);
  armL.position.set(-0.35, 0.875, 0); g.add(armL);
  const armR = armL.clone(); armR.position.x = 0.35; g.add(armR);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.75, 0.22), pants);
  legL.position.set(-0.13, 0.375, 0); g.add(legL);
  const legR = legL.clone(); legR.position.x = 0.13; g.add(legR);
  return g;
}

let remoteSteve = null;
let remotePos = null;
let remotePosCur = null;
let remoteYaw = 0;
let remoteYawCur = 0;

function updateRemoteSteve(dt) {
  if (!remoteSteve || !remotePos) return;

  if (!remotePosCur) {
    remotePosCur = [remotePos[0], remotePos[1], remotePos[2]];
    remoteYawCur = remoteYaw;
  } else {
    const k = Math.min(1, dt * 18);
    remotePosCur[0] += (remotePos[0] - remotePosCur[0]) * k;
    remotePosCur[1] += (remotePos[1] - remotePosCur[1]) * k;
    remotePosCur[2] += (remotePos[2] - remotePosCur[2]) * k;
  }
  remoteSteve.position.set(remotePosCur[0], remotePosCur[1], remotePosCur[2]);

  let dy = remoteYaw - remoteYawCur;
  while (dy >  Math.PI) dy -= Math.PI * 2;
  while (dy < -Math.PI) dy += Math.PI * 2;
  remoteYawCur += dy * Math.min(1, dt * 18);
  remoteSteve.rotation.y = remoteYawCur;
}

// ============================================================
// СЕТЬ (PeerJS с вашим сервером Vercel)
// ============================================================
const net = {
  peer: null, conn: null, isHost: false, myId: null, mode: 'solo', syncTimer: null,
  send(msg) { if (this.conn && this.conn.open) this.conn.send(msg); },
};

const roomInfoEl = document.getElementById('room-info');
function showRoomInfo(text) {
  if (!text) { roomInfoEl.style.display = 'none'; return; }
  roomInfoEl.textContent = text;
  roomInfoEl.style.display = 'block';
}
roomInfoEl.addEventListener('click', () => {
  if (net.myId) {
    navigator.clipboard.writeText(net.myId).then(() => {
      showRoomInfo('✓ ID скопирован: ' + net.myId);
      setTimeout(() => showRoomInfo('Ваш ID (нажмите, чтобы скопировать):\n' + net.myId), 1500);
    });
  }
});

function initHost() {
  net.isHost = true;
  net.mode = 'host';
  
  net.peer = new Peer(undefined, {
    host: PEER_HOST,
    port: 443,
    path: '/',
    secure: true,
    key: 'peerjs'
  });

  net.peer.on('open', (id) => {
    net.myId = id;
    showRoomInfo('Ваш ID (нажмите, чтобы скопировать):\n' + id + '\n\nЖдём друга...');
  });
  net.peer.on('connection', (c) => {
    if (net.conn && net.conn.open) { c.close(); return; }
    net.conn = c;
    setupConnection();
  });
  net.peer.on('error', (err) => {
    console.error(err);
    showRoomInfo('Ошибка сети: ' + err.type);
  });
}

function initClient(hostId) {
  net.isHost = false;
  net.mode = 'client';
  
  net.peer = new Peer(undefined, {
    host: PEER_HOST,
    port: 443,
    path: '/',
    secure: true,
    key: 'peerjs'
  });

  net.peer.on('open', () => {
    net.conn = net.peer.connect(hostId);
    setupConnection();
    showRoomInfo('Подключаемся к ' + hostId + '...');
  });
  net.peer.on('error', (err) => {
    console.error(err);
    showRoomInfo('Ошибка: ' + err.type);
  });
}

function setupConnection() {
  net.conn.on('open', () => {
    remotePos = null;
    remotePosCur = null;
    remoteYaw = 0;
    remoteYawCur = 0;

    if (net.isHost) {
      net.send({
        type: 'worldInit',
        seed,
        diffs: Array.from(worldDiffs.entries()),
        hostPos: [player.pos.x, player.pos.y, player.pos.z],
      });
      showRoomInfo('✓ Друг подключился');
      setTimeout(() => { if (net.conn && net.conn.open) showRoomInfo(''); }, 3000);
    } else {
      showRoomInfo('✓ Подключено к хосту');
      setTimeout(() => showRoomInfo(''), 3000);
    }
    if (!remoteSteve) {
      remoteSteve = createSteve();
      scene.add(remoteSteve);
    }
    if (net.syncTimer) clearInterval(net.syncTimer);
    net.syncTimer = setInterval(() => {
      net.send({
        type: 'playerMove',
        pos: [player.pos.x, player.pos.y, player.pos.z],
        yaw,
      });
    }, 50);
  });

  net.conn.on('data', (data) => {
    if (data.type === 'worldInit' && !net.isHost) {
      resetWorldFromHost(data);
    } else if (data.type === 'playerMove') {
      remotePos = data.pos;
      remoteYaw = data.yaw;
    } else if (data.type === 'blockChange') {
      setBlockRaw(data.x, data.y, data.z, data.id);
      worldDiffs.set(data.x + ',' + data.y + ',' + data.z, data.id);
    }
  });

  net.conn.on('close', () => {
    showRoomInfo('Друг отключился');
    if (remoteSteve) { scene.remove(remoteSteve); remoteSteve = null; }
    remotePos = null;
    remotePosCur = null;
    if (net.syncTimer) { clearInterval(net.syncTimer); net.syncTimer = null; }
  });
}

function resetWorldFromHost(data) {
  for (const c of chunks.values()) {
    if (c.mesh) { scene.remove(c.mesh); c.mesh.geometry.dispose(); }
  }
  chunks.clear();
  worldDiffs.clear();
  for (const [k, v] of data.diffs) worldDiffs.set(k, v);
  seed = data.seed;

  const sx = Math.floor(data.hostPos[0]) + 2.5;
  const sz = Math.floor(data.hostPos[2]) + 2.5;
  const sy = Math.max(data.hostPos[1], heightAt(sx, sz) + 2);
  player.pos.set(sx, sy, sz);
  player.vel.set(0, 0, 0);
  player.onGround = false;

  const pcx = Math.floor(player.pos.x / CHUNK_SIZE);
  const pcz = Math.floor(player.pos.z / CHUNK_SIZE);
  for (let cx = pcx - 1; cx <= pcx + 1; cx++)
    for (let cz = pcz - 1; cz <= pcz + 1; cz++) {
      const c = ensureChunk(cx, cz);
      buildChunkMesh(c);
    }
}

// ============================================================
// UI: МЕНЮ, ПАУЗА, НАСТРОЙКИ
// ============================================================
const $ = id => document.getElementById(id);
let gameStarted = false, gamePaused = false;

function startGame(mode) {
  if (!gameStarted) {
    if (mode !== 'client') prepareSpawn();
    gameStarted = true;
  }
  $('menu').classList.add('hidden');
  $('join-dialog').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('settings').classList.add('hidden');
  $('crosshair').style.display = 'block';
  $('hotbar').style.display = 'flex';
  $('hint').style.display = IS_MOBILE ? 'none' : 'block';
  $('stats').style.display = 'block';
  if (IS_MOBILE) $('touch-controls').style.display = 'block';
  gamePaused = false;

  if (mode === 'host') initHost();
  else if (mode === 'client') { }
  else if (!IS_MOBILE) {
    try { renderer.domElement.requestPointerLock(); } catch (e) {}
  }
}

function pauseGame() {
  if (!gameStarted || gamePaused) return;
  gamePaused = true;
  $('pause').classList.remove('hidden');
  $('crosshair').style.display = 'none';
  $('hint').style.display = 'none';
  if (!IS_MOBILE && document.pointerLockElement) document.exitPointerLock();
}

function resumeGame() {
  if (!gameStarted) return;
  gamePaused = false;
  $('pause').classList.add('hidden');
  $('crosshair').style.display = 'block';
  $('hint').style.display = IS_MOBILE ? 'none' : 'block';
  if (!IS_MOBILE) {
    try { renderer.domElement.requestPointerLock(); } catch (e) {}
  }
}

function prepareSpawn() {
  const h = heightAt(0, 0);
  player.pos.set(0.5, h + 2, 0.5);
  yaw = 0; pitch = 0;
  const pcx = Math.floor(player.pos.x / CHUNK_SIZE);
  const pcz = Math.floor(player.pos.z / CHUNK_SIZE);
  for (let cx = pcx - 2; cx <= pcx + 2; cx++)
    for (let cz = pcz - 2; cz <= pcz + 2; cz++) {
      const c = ensureChunk(cx, cz);
      buildChunkMesh(c);
    }
}

$('btn-single').onclick = () => startGame('solo');
$('btn-host').onclick = () => startGame('host');
$('btn-join').onclick = () => {
  $('menu').classList.add('hidden');
  $('join-dialog').classList.remove('hidden');
};
$('btn-join-cancel').onclick = () => {
  $('join-dialog').classList.add('hidden');
  $('menu').classList.remove('hidden');
};
$('btn-join-confirm').onclick = () => {
  const id = $('host-id-input').value.trim();
  if (!id) return;
  $('join-dialog').classList.add('hidden');
  showRoomInfo('Подключаемся к ' + id + '...\nЖдём мир от хоста');

  initClient(id);

  const connectTimeout = setTimeout(() => {
    if (!gameStarted) {
      clearInterval(checkReady);
      alert('Не удалось подключиться к хосту.\nПроверьте ID и что хост в игре.');
      location.reload();
    }
  }, 20000);

  const checkReady = setInterval(() => {
    if (net.conn && net.conn.open && chunks.size > 0 && !gameStarted) {
      clearInterval(checkReady);
      clearTimeout(connectTimeout);
      startGame('client');
      showRoomInfo('');
    }
  }, 100);
};
$('btn-settings-menu').onclick = () => {
  $('menu').classList.add('hidden');
  $('settings').classList.remove('hidden');
};

$('btn-resume').onclick = resumeGame;
$('btn-settings-pause').onclick = () => {
  $('pause').classList.add('hidden');
  $('settings').classList.remove('hidden');
};
$('btn-save').onclick = () => { saveGame(); alert('Сохранено!'); };
$('btn-menu').onclick = () => {
  if (net.peer) { try { net.peer.destroy(); } catch (e) {} }
  saveGame();
  location.reload();
};

$('btn-settings-back').onclick = () => {
  $('settings').classList.add('hidden');
  if (gameStarted) $('pause').classList.remove('hidden');
  else $('menu').classList.remove('hidden');
};

const setRd = $('set-rd'), setFov = $('set-fov'), setSens = $('set-sens');
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem('mycraft_settings') || '{}');
    if (s.rd) { viewDistance = s.rd; setRd.value = s.rd; }
    if (s.fov) { camera.fov = s.fov; setFov.value = s.fov; camera.updateProjectionMatrix(); }
    if (s.sens) { sensitivity = s.sens; setSens.value = s.sens; }
  } catch (e) {}
  updateSettingLabels();
  updateFog();
}
function saveSettings() {
  localStorage.setItem('mycraft_settings', JSON.stringify({
    rd: viewDistance, fov: camera.fov, sens: sensitivity,
  }));
}
function updateSettingLabels() {
  $('val-rd').textContent = viewDistance;
  $('val-fov').textContent = Math.round(camera.fov);
  $('val-sens').textContent = sensitivity.toFixed(1);
}
function updateFog() {
  const far = viewDistance * CHUNK_SIZE;
  scene.fog.near = far * 0.6;
  scene.fog.far = far;
}
setRd.oninput = () => { viewDistance = +setRd.value; updateSettingLabels(); updateFog(); saveSettings(); };
setFov.oninput = () => { camera.fov = +setFov.value; camera.updateProjectionMatrix(); updateSettingLabels(); saveSettings(); };
setSens.oninput = () => { sensitivity = +setSens.value; updateSettingLabels(); saveSettings(); };

// ============================================================
// ХОТБАР
// ============================================================
const hotbarEl = $('hotbar');
function buildHotbar() {
  hotbarEl.innerHTML = '';
  HOTBAR.forEach((id, i) => {
    const d = document.createElement('div');
    d.className = 'slot';
    const c = BLOCKS[id].colors.top.toString(16).padStart(6, '0');
    d.innerHTML = `<span class="num">${i + 1}</span><div class="cube" style="background:#${c}"></div>`;
    hotbarEl.appendChild(d);
  });
  updateHotbarUI();
}
function updateHotbarUI() {
  [...hotbarEl.children].forEach((el, i) => el.classList.toggle('sel', i === selected));
}
buildHotbar();

// ============================================================
// УПРАВЛЕНИЕ
// ============================================================
document.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') player.sneaking = true;
  if (e.code === 'Space') e.preventDefault();
  if (e.code === 'Escape' && gameStarted && !gamePaused) pauseGame();
  if (!gameStarted || gamePaused) return;
  if (e.code.startsWith('Digit')) {
    const n = parseInt(e.code.slice(5)) - 1;
    if (n >= 0 && n < HOTBAR.length) { selected = n; updateHotbarUI(); }
  }
});
document.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') player.sneaking = false;
});

document.addEventListener('mousemove', (e) => {
  if (!gameStarted || gamePaused || IS_MOBILE) return;
  if (!document.pointerLockElement) return;
  yaw -= e.movementX * 0.002 * sensitivity;
  pitch -= e.movementY * 0.002 * sensitivity;
  pitch = Math.max(-Math.PI / 2 + 0.001, Math.min(Math.PI / 2 - 0.001, pitch));
});

document.addEventListener('pointerlockchange', () => {
  if (gameStarted && !IS_MOBILE && !document.pointerLockElement) pauseGame();
});

renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
renderer.domElement.addEventListener('mousedown', (e) => {
  if (!gameStarted || gamePaused || IS_MOBILE) return;
  if (!document.pointerLockElement) {
    try { renderer.domElement.requestPointerLock(); } catch (err) {}
    return;
  }
  if (e.button === 0) breakBlock();
  else if (e.button === 2) placeBlock();
});

document.addEventListener('wheel', (e) => {
  if (!gameStarted || gamePaused) return;
  selected = (selected + (e.deltaY > 0 ? 1 : -1) + HOTBAR.length) % HOTBAR.length;
  updateHotbarUI();
}, { passive: true });

// ============================================================
// МОБИЛЬНОЕ УПРАВЛЕНИЕ
// ============================================================
let joyX = 0, joyY = 0, mobileJump = false;
let joyTouchId = null, joyStartX = 0, joyStartY = 0;
const joyEl = $('joystick'), joyKnob = $('joystick-knob');
const joyZone = $('joystick-zone');
const lookZone = $('look-zone');

if (IS_MOBILE) {
  document.body.classList.add('is-mobile');

  joyZone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    joyTouchId = t.identifier;
    joyStartX = t.clientX; joyStartY = t.clientY;
    joyEl.style.left = (t.clientX - 50) + 'px';
    joyEl.style.top = (t.clientY - 50) + 'px';
    joyEl.style.bottom = 'auto';
    joyEl.style.display = 'block';
  }, { passive: false });

  joyZone.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== joyTouchId) continue;
      let dx = t.clientX - joyStartX, dy = t.clientY - joyStartY;
      const max = 40, len = Math.hypot(dx, dy);
      if (len > max) { dx *= max / len; dy *= max / len; }
      joyKnob.style.left = (25 + dx) + 'px';
      joyKnob.style.top = (25 + dy) + 'px';
      joyX = dx / max; joyY = dy / max;
    }
  }, { passive: false });

  const joyEnd = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== joyTouchId) continue;
      joyTouchId = null; joyX = 0; joyY = 0;
      joyEl.style.display = 'none';
      joyKnob.style.left = '25px'; joyKnob.style.top = '25px';
    }
  };
  joyZone.addEventListener('touchend', joyEnd);
  joyZone.addEventListener('touchcancel', joyEnd);

  let lookTouchId = null, lookLastX = 0, lookLastY = 0;
  lookZone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    lookTouchId = t.identifier;
    lookLastX = t.clientX; lookLastY = t.clientY;
  }, { passive: false });
  lookZone.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== lookTouchId) continue;
      yaw -= (t.clientX - lookLastX) * 0.005 * sensitivity;
      pitch -= (t.clientY - lookLastY) * 0.005 * sensitivity;
      pitch = Math.max(-Math.PI / 2 + 0.001, Math.min(Math.PI / 2 - 0.001, pitch));
      lookLastX = t.clientX; lookLastY = t.clientY;
    }
  }, { passive: false });
  const lookEnd = (e) => {
    for (const t of e.changedTouches) if (t.identifier === lookTouchId) lookTouchId = null;
  };
  lookZone.addEventListener('touchend', lookEnd);
  lookZone.addEventListener('touchcancel', lookEnd);

  $('btn-jump').addEventListener('touchstart', (e) => { e.preventDefault(); mobileJump = true; }, { passive: false });
  $('btn-sneak').addEventListener('touchstart', (e) => { e.preventDefault(); player.sneaking = true; }, { passive: false });
  $('btn-sneak').addEventListener('touchend', (e) => { e.preventDefault(); player.sneaking = false; }, { passive: false });
  $('btn-break').addEventListener('touchstart', (e) => { e.preventDefault(); breakBlock(); }, { passive: false });
  $('btn-place').addEventListener('touchstart', (e) => { e.preventDefault(); placeBlock(); }, { passive: false });
  $('btn-pause').addEventListener('touchstart', (e) => { e.preventDefault(); pauseGame(); }, { passive: false });
}

// ============================================================
// СОХРАНЕНИЕ
// ============================================================
function saveGame() {
  if (!gameStarted) return;
  const data = {
    seed,
    diffs: Array.from(worldDiffs.entries()),
    playerPos: [player.pos.x, player.pos.y, player.pos.z],
    yaw, pitch,
    time: Date.now(),
  };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) { console.warn('Save failed', e); }
}

function tryLoadGame() {
  let raw;
  try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
  if (!raw) return false;
  try {
    const d = JSON.parse(raw);
    seed = d.seed;
    worldDiffs.clear();
    for (const [k, v] of d.diffs) worldDiffs.set(k, v);
    if (d.playerPos) player.pos.set(d.playerPos[0], d.playerPos[1], d.playerPos[2]);
    if (typeof d.yaw === 'number') yaw = d.yaw;
    if (typeof d.pitch === 'number') pitch = d.pitch;
    return true;
  } catch (e) { return false; }
}

setInterval(saveGame, 20000);
addEventListener('beforeunload', saveGame);
addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });

// ============================================================
// СТРИМИНГ ЧАНКОВ
// ============================================================
function streamChunks(budget) {
  const pcx = Math.floor(player.pos.x / CHUNK_SIZE);
  const pcz = Math.floor(player.pos.z / CHUNK_SIZE);
  const r = viewDistance;

  for (let cx = pcx - r; cx <= pcx + r; cx++) {
    for (let cz = pcz - r; cz <= pcz + r; cz++) {
      if (!chunks.has(chunkKey(cx, cz))) ensureChunk(cx, cz);
    }
  }
  let built = 0;
  for (const c of chunks.values()) {
    if (built >= budget) break;
    if (c.dirty) { buildChunkMesh(c); built++; }
  }
  const toDelete = [];
  for (const [k, c] of chunks) {
    if (Math.abs(c.cx - pcx) > r + 2 || Math.abs(c.cz - pcz) > r + 2) toDelete.push(k);
  }
  for (const k of toDelete) {
    const c = chunks.get(k);
    if (c && c.mesh) { scene.remove(c.mesh); c.mesh.geometry.dispose(); }
    chunks.delete(k);
  }
}

// ============================================================
// ЦИКЛ
// ============================================================
const statsEl = $('stats');
let last = performance.now();
let frames = 0, fpsTimer = 0, currentFps = 60;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  frames++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    currentFps = frames / fpsTimer;
    frames = 0; fpsTimer = 0;
  }

  if (gameStarted && !gamePaused) {
    updatePlayer(dt);
    streamChunks(3);
    updateRemoteSteve(dt);
    if (statsEl) statsEl.textContent =
      `FPS ${currentFps.toFixed(0)} | XYZ ${player.pos.x.toFixed(1)},${player.pos.y.toFixed(1)},${player.pos.z.toFixed(1)} | Chunks ${chunks.size}`;
  }

  renderer.render(scene, camera);
}

// ============================================================
// ИНИЦИАЛИЗАЦИЯ
// ============================================================
loadSettings();
tryLoadGame();
scene.fog = new THREE.Fog(0x8fc6e8, viewDistance * CHUNK_SIZE * 0.6, viewDistance * CHUNK_SIZE);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

requestAnimationFrame(animate);