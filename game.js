'use strict';

// ---------------------------------------------------------------------------
// Burger-Man: a 4th-of-July Pac-Man. You are the burger. Eat the stars.
// ---------------------------------------------------------------------------

const MAP = [
  '###################',
  '#........#........#',
  '#o##.###.#.###.##o#',
  '#.................#',
  '#.##.#.#####.#.##.#',
  '#....#...#...#....#',
  '####.###.#.###.####',
  '####.#.......#.####',
  '####.#.##-##.#.####',
  '    .#.#   #.#.    ',
  '####.#.#####.#.####',
  '####.#.......#.####',
  '####.#.#####.#.####',
  '#........#........#',
  '#.##.###.#.###.##.#',
  '#o.#.....P.....#.o#',
  '##.#.#.#####.#.#.##',
  '#....#...#...#....#',
  '#.######.#.######.#',
  '#.................#',
  '###################',
];

const TILE = 26, COLS = 19, ROWS = 21, T2 = TILE / 2;
const W = COLS * TILE, H = ROWS * TILE;
const DOOR = { c: 9, r: 7 };      // tile just outside the ghost-house door
const HOUSE = { c: 9, r: 9 };     // center of the ghost house
const FRIGHT_FRAMES = 7 * 60;
const SCATTER_FRAMES = 7 * 60;
const CHASE_FRAMES = 20 * 60;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const overlayEl = document.getElementById('overlay');
const msgEl = document.getElementById('msg');
const subEl = document.getElementById('sub');
const scoreEl = document.getElementById('score');
const highEl = document.getElementById('high');
const levelEl = document.getElementById('level');
const livesEl = document.getElementById('lives');

function charAt(c, r) {
  c = ((c % COLS) + COLS) % COLS;
  const row = MAP[r];
  return row ? row[c] : '#';
}

function walkable(c, r, doorOK) {
  const ch = charAt(c, r);
  if (ch === '#') return false;
  if (ch === '-') return !!doorOK;
  return true;
}

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------

let pellets, powers, pelletCount;
let player, ghosts, desired;
let score = 0, high = +(localStorage.getItem('burgerman-high') || 0);
let lives = 3, level = 1;
let state = 'waiting'; // waiting | ready | playing | dying | levelclear | gameover
let frameCount = 0, readyTimer = 0, deathTimer = 0, clearTimer = 0;
let mode = 'scatter', modeTimer = SCATTER_FRAMES;
let frightTimer = 0, combo = 0;
let fireworks = [], floatTexts = [];

function parsePellets() {
  pellets = new Set();
  powers = new Set();
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const ch = MAP[r][c];
      if (ch === '.' || ch === 'P') { if (ch === '.') pellets.add(c + ',' + r); }
      if (ch === 'o') powers.add(c + ',' + r);
    }
  }
  pelletCount = pellets.size + powers.size;
}

function makePlayer() {
  return {
    x: 9 * TILE + T2, y: 15 * TILE + T2,
    dir: { x: 0, y: 0 }, face: { x: -1, y: 0 }, doorOK: false,
  };
}

function makeGhosts(delayScale) {
  const s = delayScale == null ? 1 : delayScale;
  return [
    { name: 'sarge', color: '#ff3b4e', c: 9, r: 7, state: 'normal', scatter: { c: 17, r: 1 }, exitDelay: 0 },
    { name: 'bolt', color: '#4d7cff', c: 8, r: 9, state: 'house', scatter: { c: 1, r: 1 }, exitDelay: Math.round(150 * s) },
    { name: 'star', color: '#e8ecf5', c: 9, r: 9, state: 'house', scatter: { c: 1, r: 19 }, exitDelay: Math.round(330 * s) },
    { name: 'spark', color: '#ffd166', c: 10, r: 9, state: 'house', scatter: { c: 17, r: 19 }, exitDelay: Math.round(540 * s) },
  ].map(g => ({
    ...g,
    x: g.c * TILE + T2, y: g.r * TILE + T2, homeY: g.r * TILE + T2,
    dir: g.state === 'normal' ? { x: -1, y: 0 } : { x: 0, y: 0 },
    frightened: false, doorOK: false,
  }));
}

function ghostBaseSpeed() { return Math.min(1.8 + (level - 1) * 0.1, 2.3); }
function ghostSpeed(g) {
  if (g.state === 'eaten' || g.state === 'entering') return 3.4;
  if (g.frightened) return 1.15;
  if (g.state === 'exit') return 1.5;
  return ghostBaseSpeed();
}

function resetPositions(delayScale) {
  player = makePlayer();
  desired = null;
  ghosts = makeGhosts(delayScale);
  mode = 'scatter';
  modeTimer = SCATTER_FRAMES;
  frightTimer = 0;
  combo = 0;
}

function fullReset() {
  score = 0; lives = 3; level = 1;
  parsePellets();
  resetPositions(1);
  updateHud();
}

function setOverlay(msg, sub) {
  if (msg == null) { overlayEl.classList.add('hidden'); return; }
  overlayEl.classList.remove('hidden');
  msgEl.textContent = msg;
  subEl.textContent = sub || '';
}

function updateHud() {
  scoreEl.textContent = score;
  highEl.textContent = high;
  levelEl.textContent = level;
  livesEl.textContent = '🍔'.repeat(Math.max(0, lives));
}

function addScore(n) {
  score += n;
  if (score > high) { high = score; localStorage.setItem('burgerman-high', high); }
  updateHud();
}

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

function stepEntity(e, speed, decide) {
  let remaining = speed;
  while (remaining > 0) {
    const step = Math.min(1, remaining);
    remaining -= step;
    const col = Math.floor(e.x / TILE), row = Math.floor(e.y / TILE);
    const cx = col * TILE + T2, cy = row * TILE + T2;
    if (Math.abs(e.x - cx) <= 0.51 && Math.abs(e.y - cy) <= 0.51) {
      e.x = cx; e.y = cy;
      decide(e, col, row);
      if ((e.dir.x || e.dir.y) && !walkable(col + e.dir.x, row + e.dir.y, e.doorOK)) {
        e.dir = { x: 0, y: 0 };
      }
    }
    e.x += e.dir.x * step;
    e.y += e.dir.y * step;
    e.x = ((e.x % W) + W) % W;
  }
}

function playerDecide(p, c, r) {
  if (desired && walkable(c + desired.x, r + desired.y, false)) {
    p.dir = desired;
  }
  if (p.dir.x || p.dir.y) p.face = p.dir;
}

function chaseTarget(g) {
  const pc = Math.floor(player.x / TILE), pr = Math.floor(player.y / TILE);
  const pd = player.face;
  if (g.name === 'sarge') return { c: pc, r: pr };
  if (g.name === 'spark') return { c: pc + pd.x * 4, r: pr + pd.y * 4 };
  if (g.name === 'bolt') {
    const red = ghosts.find(x => x.name === 'sarge');
    const rc = Math.floor(red.x / TILE), rr = Math.floor(red.y / TILE);
    const tx = pc + pd.x * 2, ty = pr + pd.y * 2;
    return { c: 2 * tx - rc, r: 2 * ty - rr };
  }
  // star: shy — chases until close, then retreats to its corner
  const d = (Math.floor(g.x / TILE) - pc) ** 2 + (Math.floor(g.y / TILE) - pr) ** 2;
  return d > 64 ? { c: pc, r: pr } : g.scatter;
}

function ghostDecide(g, c, r) {
  if (g.state === 'exit' && c === DOOR.c && r === DOOR.r) { g.state = 'normal'; g.doorOK = false; }
  else if (g.state === 'eaten' && c === DOOR.c && r === DOOR.r) { g.state = 'entering'; }
  else if (g.state === 'entering' && c === HOUSE.c && r === HOUSE.r) { g.state = 'exit'; }

  let target = null;
  if (g.state === 'eaten') target = DOOR;
  else if (g.state === 'entering') target = HOUSE;
  else if (g.state === 'exit') target = DOOR;
  else if (g.frightened) target = null;
  else if (mode === 'scatter') target = g.scatter;
  else target = chaseTarget(g);

  const dirs = [{ x: 0, y: -1 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }];
  let opts = dirs.filter(d => {
    if ((g.dir.x || g.dir.y) && d.x === -g.dir.x && d.y === -g.dir.y) return false;
    return walkable(c + d.x, r + d.y, g.doorOK);
  });
  if (!opts.length) opts = dirs.filter(d => walkable(c + d.x, r + d.y, g.doorOK));
  if (!opts.length) return;

  if (!target) {
    g.dir = opts[(Math.random() * opts.length) | 0];
    return;
  }
  let best = opts[0], bd = Infinity;
  for (const d of opts) {
    const dc = c + d.x - target.c, dr = r + d.y - target.r;
    const dist = dc * dc + dr * dr;
    if (dist < bd) { bd = dist; best = d; }
  }
  g.dir = best;
}

function frighten() {
  frightTimer = FRIGHT_FRAMES;
  combo = 0;
  for (const g of ghosts) {
    if (g.state === 'normal') {
      g.frightened = true;
      if (g.dir.x || g.dir.y) g.dir = { x: -g.dir.x, y: -g.dir.y };
    }
  }
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

function update() {
  frameCount++;

  for (const f of fireworks) { f.x += f.vx; f.y += f.vy; f.vy += 0.03; f.life--; }
  fireworks = fireworks.filter(f => f.life > 0);
  for (const t of floatTexts) { t.y -= 0.4; t.t--; }
  floatTexts = floatTexts.filter(t => t.t > 0);

  if (state === 'ready') {
    if (--readyTimer <= 0) { state = 'playing'; setOverlay(null); }
    return;
  }

  if (state === 'dying') {
    if (--deathTimer <= 0) {
      lives--;
      updateHud();
      if (lives <= 0) {
        state = 'gameover';
        setOverlay('GAME OVER', 'Score ' + score + ' — Press ENTER or tap to retry');
      } else {
        resetPositions(0.6);
        state = 'ready';
        readyTimer = 80;
        setOverlay('READY!', '');
      }
    }
    return;
  }

  if (state === 'levelclear') {
    if (clearTimer % 22 === 0) {
      spawnBurst(40 + Math.random() * (W - 80), 40 + Math.random() * (H / 2));
    }
    if (--clearTimer <= 0) {
      level++;
      parsePellets();
      resetPositions(0.8);
      updateHud();
      state = 'ready';
      readyTimer = 80;
      setOverlay('LEVEL ' + level, 'Faster firecrackers!');
    }
    return;
  }

  if (state !== 'playing') return;

  // global mode + fright timers
  if (frightTimer > 0) {
    if (--frightTimer === 0) for (const g of ghosts) g.frightened = false;
  } else if (--modeTimer <= 0) {
    mode = mode === 'scatter' ? 'chase' : 'scatter';
    modeTimer = mode === 'scatter' ? SCATTER_FRAMES : CHASE_FRAMES;
  }

  // player: instant reverse allowed anywhere
  if (desired && (player.dir.x || player.dir.y) &&
      desired.x === -player.dir.x && desired.y === -player.dir.y) {
    player.dir = desired;
    player.face = desired;
  }
  stepEntity(player, 2.1, playerDecide);

  // eat pellets
  const pc = Math.floor(player.x / TILE), pr = Math.floor(player.y / TILE);
  const key = pc + ',' + pr;
  if (pellets.delete(key)) { pelletCount--; addScore(10); }
  if (powers.delete(key)) { pelletCount--; addScore(50); frighten(); }

  // ghosts
  for (const g of ghosts) {
    if (g.state === 'house') {
      g.y = g.homeY + Math.sin(frameCount * 0.08) * 2.5;
      if (--g.exitDelay <= 0) { g.state = 'exit'; g.doorOK = true; g.y = g.homeY; }
      continue;
    }
    stepEntity(g, ghostSpeed(g), ghostDecide);
  }

  // collisions
  for (const g of ghosts) {
    if (g.state !== 'normal' && g.state !== 'exit') continue;
    const dx = g.x - player.x, dy = g.y - player.y;
    if (dx * dx + dy * dy < 13 * 13) {
      if (g.frightened) {
        g.frightened = false;
        g.state = 'eaten';
        g.doorOK = true;
        combo++;
        const pts = 100 * Math.pow(2, combo);
        addScore(pts);
        floatTexts.push({ x: g.x, y: g.y, txt: '' + pts, t: 70 });
      } else {
        state = 'dying';
        deathTimer = 110;
        return;
      }
    }
  }

  if (pelletCount === 0) {
    state = 'levelclear';
    clearTimer = 340;
    setOverlay('YOU WIN!', 'Happy 4th of July! 🎆');
  }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function spawnBurst(x, y) {
  const colors = ['#ff4d5e', '#ffffff', '#4d7cff', '#ffd166'];
  const color = colors[(Math.random() * colors.length) | 0];
  const n = 34;
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n + Math.random() * 0.2;
    const sp = 1.2 + Math.random() * 2.4;
    fireworks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 55 + Math.random() * 30, color });
  }
}

function star(cx, cy, outer, inner, points, rot) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 === 0 ? outer : inner;
    const a = rot + (Math.PI * i) / points;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawMaze() {
  ctx.fillStyle = '#0a1030';
  ctx.fillRect(0, 0, W, H);

  const flash = state === 'levelclear' && Math.floor(clearTimer / 14) % 2 === 0;
  ctx.strokeStyle = flash ? '#ffffff' : '#ff5964';
  ctx.lineWidth = 2;
  ctx.fillStyle = '#111a4f';
  ctx.beginPath();
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (MAP[r][c] !== '#') continue;
      const x = c * TILE, y = r * TILE;
      ctx.fillRect(x, y, TILE, TILE);
      if (charAt(c, r - 1) !== '#') { ctx.moveTo(x, y + 1); ctx.lineTo(x + TILE, y + 1); }
      if (charAt(c, r + 1) !== '#') { ctx.moveTo(x, y + TILE - 1); ctx.lineTo(x + TILE, y + TILE - 1); }
      if (charAt(c - 1, r) !== '#') { ctx.moveTo(x + 1, y); ctx.lineTo(x + 1, y + TILE); }
      if (charAt(c + 1, r) !== '#') { ctx.moveTo(x + TILE - 1, y); ctx.lineTo(x + TILE - 1, y + TILE); }
    }
  }
  ctx.stroke();

  // ghost-house door
  ctx.fillStyle = '#ff9fb0';
  ctx.fillRect(9 * TILE + 3, 8 * TILE + T2 - 2, TILE - 6, 4);

  // star pellets
  ctx.fillStyle = '#f5f7ff';
  for (const key of pellets) {
    const [c, r] = key.split(',').map(Number);
    star(c * TILE + T2, r * TILE + T2, 3.2, 1.3, 4, frameCount * 0.01);
    ctx.fill();
  }

  // power fireworks
  const pulse = 1 + 0.22 * Math.sin(frameCount * 0.12);
  ctx.fillStyle = '#ffd166';
  for (const key of powers) {
    const [c, r] = key.split(',').map(Number);
    star(c * TILE + T2, r * TILE + T2, 7.5 * pulse, 3.2 * pulse, 5, frameCount * 0.04);
    ctx.fill();
  }
}

function drawBurger(x, y, face, mouth, scale) {
  const r = 11 * (scale == null ? 1 : scale);
  if (r <= 0.5) return;
  const ang = Math.atan2(face.y, face.x);
  ctx.save();
  ctx.translate(x, y);

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, r, ang + mouth, ang - mouth + Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  // stacked layers stay horizontal — it's a burger, after all
  ctx.fillStyle = '#f2a444'; ctx.fillRect(-r, -r, 2 * r, r * 0.9);            // top bun
  ctx.fillStyle = '#6cc24a'; ctx.fillRect(-r, -r * 0.1, 2 * r, r * 0.24);     // lettuce
  ctx.fillStyle = '#7c4a2d'; ctx.fillRect(-r, r * 0.14, 2 * r, r * 0.36);     // patty
  ctx.fillStyle = '#ffcf3f'; ctx.fillRect(-r, r * 0.5, 2 * r, r * 0.14);      // cheese
  ctx.fillStyle = '#f2a444'; ctx.fillRect(-r, r * 0.64, 2 * r, r * 0.4);      // bottom bun

  ctx.fillStyle = '#fff2cf';
  for (const [sx, sy] of [[-0.38, -0.55], [0.02, -0.72], [0.4, -0.5]]) {
    ctx.beginPath();
    ctx.ellipse(sx * r, sy * r, 1.8, 1.2, -0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawGhost(g) {
  const bob = g.state === 'house' ? 0 : 0; // house bob already baked into g.y
  ctx.save();
  ctx.translate(g.x, g.y + bob);

  const eaten = g.state === 'eaten' || g.state === 'entering';
  const blinking = g.frightened && frightTimer < 120 && Math.floor(frightTimer / 12) % 2 === 0;

  if (!eaten) {
    // firecracker fuse + spark
    if (!g.frightened) {
      ctx.strokeStyle = '#5a3d1f';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(0, -16); ctx.stroke();
      ctx.strokeStyle = frameCount % 8 < 4 ? '#ffb347' : '#ffe08a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = frameCount * 0.3 + (Math.PI / 2) * i;
        ctx.moveTo(0, -16);
        ctx.lineTo(Math.cos(a) * 4, -16 + Math.sin(a) * 4);
      }
      ctx.stroke();
    }

    // body
    ctx.beginPath();
    ctx.arc(0, -2, 10, Math.PI, 0);
    ctx.lineTo(10, 8);
    ctx.lineTo(6.7, 5); ctx.lineTo(3.3, 8); ctx.lineTo(0, 5);
    ctx.lineTo(-3.3, 8); ctx.lineTo(-6.7, 5); ctx.lineTo(-10, 8);
    ctx.closePath();
    ctx.fillStyle = g.frightened ? (blinking ? '#e8ecff' : '#3b5bdb') : g.color;
    ctx.fill();

    // patriotic stripes
    if (!g.frightened) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = g.name === 'star' ? '#ff3b4e' : 'rgba(255,255,255,0.85)';
      ctx.fillRect(-10, 0, 20, 2.6);
      ctx.fillRect(-10, 4.6, 20, 2.6);
      ctx.restore();
    }
  }

  // eyes
  if (g.frightened && !eaten) {
    ctx.fillStyle = blinking ? '#3b5bdb' : '#ffd7de';
    ctx.beginPath(); ctx.arc(-3.5, -4, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(3.5, -4, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = blinking ? '#3b5bdb' : '#ffd7de';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-5, 2);
    for (let i = 0; i < 5; i++) ctx.lineTo(-5 + (i + 1) * 2, i % 2 === 0 ? 4 : 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(-3.8, -4, 2.8, 3.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(3.8, -4, 2.8, 3.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1a2a6c';
    ctx.beginPath(); ctx.arc(-3.8 + g.dir.x * 1.6, -4 + g.dir.y * 1.6, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(3.8 + g.dir.x * 1.6, -4 + g.dir.y * 1.6, 1.5, 0, Math.PI * 2); ctx.fill();
  }

  ctx.restore();
}

function draw() {
  drawMaze();

  for (const t of floatTexts) {
    ctx.globalAlpha = Math.min(1, t.t / 50);
    ctx.fillStyle = '#ffd166';
    ctx.font = '10px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(t.txt, t.x, t.y);
    ctx.globalAlpha = 1;
  }

  if (state !== 'dying') {
    for (const g of ghosts) drawGhost(g);
  }

  if (state === 'dying') {
    const t = deathTimer / 110; // 1 -> 0
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate((1 - t) * Math.PI * 3);
    ctx.translate(-player.x, -player.y);
    drawBurger(player.x, player.y, player.face, 0.2 + (1 - t) * 1.1, t);
    ctx.restore();
  } else if (state !== 'levelclear') {
    const moving = player.dir.x || player.dir.y;
    const mouth = moving ? 0.12 + 0.42 * Math.abs(Math.sin(frameCount * 0.15)) : 0.25;
    drawBurger(player.x, player.y, player.face, mouth, 1);
  } else {
    drawBurger(player.x, player.y, player.face, 0.25, 1);
  }

  for (const f of fireworks) {
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life / 55));
    ctx.fillStyle = f.color;
    ctx.beginPath();
    ctx.arc(f.x, f.y, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

const KEYS = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  w: { x: 0, y: -1 }, s: { x: 0, y: 1 }, a: { x: -1, y: 0 }, d: { x: 1, y: 0 },
};

function startFromOverlay() {
  if (state === 'waiting') {
    state = 'ready';
    readyTimer = 80;
    setOverlay('READY!', '');
  } else if (state === 'gameover') {
    fullReset();
    state = 'ready';
    readyTimer = 80;
    setOverlay('READY!', '');
  }
}

document.addEventListener('keydown', (e) => {
  const d = KEYS[e.key] || KEYS[e.key.toLowerCase && e.key.toLowerCase()];
  if (d) {
    desired = d;
    e.preventDefault();
  }
  if (e.key === 'Enter' || e.key === ' ') {
    startFromOverlay();
    e.preventDefault();
  }
});

let touchStart = null;
canvas.addEventListener('touchstart', (e) => {
  touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
canvas.addEventListener('touchend', (e) => {
  if (!touchStart) return;
  const dx = e.changedTouches[0].clientX - touchStart.x;
  const dy = e.changedTouches[0].clientY - touchStart.y;
  touchStart = null;
  if (Math.abs(dx) < 20 && Math.abs(dy) < 20) {
    startFromOverlay();
    return;
  }
  desired = Math.abs(dx) > Math.abs(dy)
    ? { x: Math.sign(dx), y: 0 }
    : { x: 0, y: Math.sign(dy) };
  e.preventDefault();
}, { passive: false });
overlayEl.addEventListener('click', startFromOverlay);

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

fullReset();
setOverlay('BURGER-MAN', 'Press ENTER or tap to start');

function frame() {
  update();
  draw();
  requestAnimationFrame(frame);
}
frame();

// debug handle for playtesting
window.__bm = {
  get state() { return state; },
  get score() { return score; },
  get lives() { return lives; },
  get pellets() { return pelletCount; },
  set desired(d) { desired = d; },
  start: startFromOverlay,
};
