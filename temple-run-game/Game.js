// ═══════════════════════════════════════════════════════════
//  TEMPLE ESCAPE — GAME ENGINE
//  Full endless runner with procedural generation,
//  particle FX, dynamic lighting, power-ups, and more.
// ═══════════════════════════════════════════════════════════

'use strict';

// ── DOM refs ────────────────────────────────────────────────
const $ = id => document.getElementById(id);

const screens = {
  title:    $('titleScreen'),
  how:      $('howScreen'),
  game:     $('gameScreen'),
  pause:    $('pauseScreen'),
  gameOver: $('gameOverScreen'),
};

// Canvas setup
const bgCanvas    = $('bgCanvas');
const bgCtx       = bgCanvas.getContext('2d');
const gc          = $('gameCanvas');
const ctx         = gc.getContext('2d');
const pCanvas     = $('particleCanvas');
const pCtx        = pCanvas.getContext('2d');

// HUD
const scoreDisplay = $('scoreDisplay');
const coinCount    = $('coinCount');
const multDisplay  = $('multDisplay');
const pauseBtn     = $('pauseBtn');
const powerIndicators = $('powerIndicators');
const distanceBar  = $('distanceBar');
const distanceFill = $('distanceFill');
const distanceLabel= $('distanceLabel');
const comboBar     = $('comboBar') || (() => { const d=document.createElement('div'); d.id='comboBar'; document.body.appendChild(d); return d; })();
const hitFlash     = (() => { const d=document.createElement('div'); d.id='hitFlash'; document.body.appendChild(d); return d; })();

// ── Resize ──────────────────────────────────────────────────
let W = 0, H = 0;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  [bgCanvas, gc, pCanvas].forEach(c => { c.width = W; c.height = H; });
  if (G.running) buildLane();
}
window.addEventListener('resize', resize);
resize();

// ── Screen manager ──────────────────────────────────────────
let activeScreen = 'title';
function showScreen(name) {
  Object.entries(screens).forEach(([k, el]) => {
    el.classList.toggle('active', k === name);
  });
  activeScreen = name;
  pauseBtn.classList.toggle('visible', name === 'game');
  distanceBar.classList.toggle('visible', name === 'game');
}

// ── Persistent storage ──────────────────────────────────────
function getHiScore() { return parseInt(localStorage.getItem('te_hi') || '0'); }
function setHiScore(s) { localStorage.setItem('te_hi', s); }

$('titleHiScore').textContent = getHiScore().toLocaleString();

// ── Button bindings (title / how / pause / game over) ───────
$('playBtn').addEventListener('click', () => { SoundEngine.init(); startGame(); });
$('howBtn').addEventListener('click',  () => showScreen('how'));
$('backBtn').addEventListener('click', () => showScreen('title'));
$('pauseBtn').addEventListener('click', () => togglePause());
$('resumeBtn').addEventListener('click',  () => togglePause());
$('restartBtn').addEventListener('click', () => startGame());
$('menuBtn').addEventListener('click',    () => { G.running=false; SoundEngine.stopMusic(); showScreen('title'); });
$('goPlayBtn').addEventListener('click',  () => startGame());
$('goMenuBtn').addEventListener('click',  () => { SoundEngine.stopMusic(); showScreen('title'); });

// ══════════════════════════════════════════════════════════════
//   CONSTANTS
// ══════════════════════════════════════════════════════════════
const LANE_COUNT   = 3;
const GRAVITY      = 2200;    // px/s²
const JUMP_VEL     = -780;
const SLIDE_DUR    = 0.55;    // s
const BASE_SPEED   = 420;     // px/s
const SPEED_ACCEL  = 18;      // px/s per second
const MAX_SPEED    = 1400;
const SEGMENT_W    = 80;      // tile width
const VISIBLE_TILES= 20;
const COIN_SCORE   = 10;
const COLORS = {
  sky1: '#0a0503', sky2: '#1a0c06',
  floor:'#1a1208', floorLine:'#2e1f0e',
  wall: '#241508', wallDark:'#160d04',
  stone:'#3a2510', stoneMid:'#4a3520',
  gold: '#c8922a', goldL:'#f0c060',
  amber:'#ff8c00', crimson:'#8b1a1a',
  jade: '#2d7a4f', coin:'#d4a030',
  coinS:'#f0c060',
};

// ══════════════════════════════════════════════════════════════
//   GAME STATE
// ══════════════════════════════════════════════════════════════
const G = {
  running:    false,
  paused:     false,
  speed:      BASE_SPEED,
  distance:   0,
  score:      0,
  coins:      0,
  multiplier: 1,
  combo:      0,
  comboTimer: 0,
  time:       0,          // elapsed seconds
  lastTime:   0,
  animId:     null,
  // power-ups
  shield:     0,
  magnet:     0,
  slowmo:     0,
  double:     0,
  // footstep
  stepTimer:  0,
};

// ── Player ──────────────────────────────────────────────────
const P = {
  lane: 1,          // 0 left, 1 center, 2 right
  x: 0,             // screen x (computed from lane)
  y: 0,             // screen y (computed from laneY + offsetY)
  w: 0, h: 0,       // drawn size
  vy: 0,
  onGround: true,
  jumping: false,
  sliding: false,
  slideTimer: 0,
  dead: false,
  deathTimer: 0,
  laneX: 0,         // current x in lane-space
  targetX: 0,       // lerp target
  laneShift: 0,     // animation progress
  invincible: 0,    // flicker timer after hit
  hitFlash: false,
};

// ── Lane geometry ────────────────────────────────────────────
let laneXPositions = [];
let floorY = 0;
let runnerY = 0;     // foot level on screen

function buildLane() {
  const laneW   = W / LANE_COUNT;
  laneXPositions = [0,1,2].map(i => laneW * i + laneW * 0.5);
  floorY  = H * 0.72;
  runnerY = floorY;
  P.w = laneW * 0.38;
  P.h = P.w * 2.2;
}

// ── Obstacle / coin pool ─────────────────────────────────────
let tiles       = [];   // track tiles
let obstacles   = [];
let coins       = [];
let powerups    = [];
let particles   = [];
let bgParticles = [];

// ══════════════════════════════════════════════════════════════
//   PROCEDURAL GENERATION
// ══════════════════════════════════════════════════════════════
let genX = 0;  // how far ahead we've generated

const OBS_TYPES = ['low','mid','high','gap','wall','double','spike'];

function generateAhead(minX) {
  while (genX < minX + W * 1.8) {
    spawnTilePair();
    genX += SEGMENT_W;
  }
}

let gapCooldown = 0;
let lastObsX    = 0;

function spawnTilePair() {
  const x = genX;
  const difficulty = Math.min(1, G.time / 90);

  // Floor tile
  tiles.push({ x, w: SEGMENT_W, lane: -1 });

  // Coin row
  if (Math.random() < 0.45) {
    const coinLane = Math.floor(Math.random() * 3);
    const count    = Math.floor(Math.random() * 4) + 2;
    for (let i = 0; i < count; i++) {
      coins.push({
        x:    x + i * (SEGMENT_W / count),
        lane: coinLane,
        collected: false,
        animR: 0,
      });
    }
  }

  // Obstacle / power-up
  const minGap = 180 + (1 - difficulty) * 120;
  if (x - lastObsX > minGap && gapCooldown <= 0) {
    const roll = Math.random();
    if (roll < 0.04 + difficulty * 0.06) {
      // power-up
      const types = ['magnet','shield','double','slowmo'];
      powerups.push({
        x, lane: Math.floor(Math.random()*3),
        type: types[Math.floor(Math.random()*types.length)],
        collected: false, anim: 0,
      });
    } else if (roll < 0.6 + difficulty * 0.15) {
      // obstacle
      spawnObstacle(x, difficulty);
      lastObsX = x;
    }
  }
  if (gapCooldown > 0) gapCooldown--;
}

function spawnObstacle(x, diff) {
  const type = pickObstacleType(diff);
  switch(type) {
    case 'low': {
      // stumble block in 1 or 2 lanes
      const lane = Math.floor(Math.random()*3);
      obstacles.push({ x, lane, w: SEGMENT_W*0.5, h: 30, type:'low', jump:true });
      if (diff > 0.4 && Math.random()<0.4) {
        const l2 = (lane+1)%3;
        obstacles.push({ x:x+SEGMENT_W*0.3, lane:l2, w:SEGMENT_W*0.5, h:30, type:'low', jump:true });
      }
      break;
    }
    case 'mid': {
      const lane = Math.floor(Math.random()*3);
      obstacles.push({ x, lane, w:SEGMENT_W*0.55, h:80, type:'mid', jump:true, slide:false });
      break;
    }
    case 'high': {
      const lane = Math.floor(Math.random()*3);
      obstacles.push({ x, lane, w:SEGMENT_W*0.55, h:P.h*0.6, type:'high', jump:false, slide:true });
      break;
    }
    case 'wall': {
      // two lanes blocked, must go to third
      const open = Math.floor(Math.random()*3);
      [0,1,2].filter(l=>l!==open).forEach(l=>{
        obstacles.push({ x, lane:l, w:SEGMENT_W*0.55, h:P.h*1.1, type:'wall', jump:false, slide:false });
      });
      gapCooldown = 4;
      break;
    }
    case 'double': {
      // stacked: high bar + low stumble in same lane
      const lane = Math.floor(Math.random()*3);
      obstacles.push({ x, lane, w:SEGMENT_W*0.45, h:20, type:'low', jump:true });
      obstacles.push({ x:x+SEGMENT_W*0.5, lane, w:SEGMENT_W*0.45, h:P.h*0.55, type:'high', jump:false, slide:true });
      break;
    }
    case 'spike': {
      const lane = Math.floor(Math.random()*3);
      obstacles.push({ x, lane, w:SEGMENT_W*0.5, h:50, type:'spike', jump:true, slide:false });
      break;
    }
    case 'gap': {
      // visual gap only (wider spacing)
      gapCooldown = 5;
      break;
    }
  }
}

function pickObstacleType(diff) {
  const pool = ['low','low','mid','mid','high','high','wall','double','spike','gap'];
  const max  = Math.min(pool.length, Math.ceil(4 + diff * pool.length));
  return pool[Math.floor(Math.random() * max)];
}

// ══════════════════════════════════════════════════════════════
//   GAME INIT / START
// ══════════════════════════════════════════════════════════════
function startGame() {
  SoundEngine.init(); SoundEngine.resume();

  // Reset state
  Object.assign(G, {
    running:true, paused:false,
    speed:BASE_SPEED, distance:0, score:0, coins:0,
    multiplier:1, combo:0, comboTimer:0, time:0, lastTime:0,
    shield:0, magnet:0, slowmo:0, double:0, stepTimer:0,
  });

  Object.assign(P, {
    lane:1, vy:0, onGround:true, jumping:false,
    sliding:false, slideTimer:0, dead:false, deathTimer:0,
    laneX:0, targetX:0, laneShift:0, invincible:0,
  });

  tiles=[]; obstacles=[]; coins=[]; powerups=[]; particles=[]; bgParticles=[];
  genX=0; lastObsX=0; gapCooldown=0;

  buildLane();
  P.targetX = laneXPositions[1];
  P.laneX   = laneXPositions[1];

  generateAhead(0);
  spawnBgParticles();

  showScreen('game');
  SoundEngine.startMusic();

  if (G.animId) cancelAnimationFrame(G.animId);
  G.lastTime = performance.now();
  G.animId = requestAnimationFrame(loop);
}

function togglePause() {
  if (!G.running || P.dead) return;
  G.paused = !G.paused;
  if (G.paused) {
    showScreen('pause');
    SoundEngine.stopMusic();
  } else {
    showScreen('game');
    SoundEngine.startMusic();
    G.lastTime = performance.now();
    G.animId = requestAnimationFrame(loop);
  }
}

// ══════════════════════════════════════════════════════════════
//   MAIN LOOP
// ══════════════════════════════════════════════════════════════
function loop(now) {
  if (!G.running || G.paused) return;
  const rawDt = Math.min((now - G.lastTime) / 1000, 0.05);
  G.lastTime  = now;
  const dt    = G.slowmo > 0 ? rawDt * 0.45 : rawDt;

  G.time     += dt;
  G.speed     = Math.min(MAX_SPEED, BASE_SPEED + G.time * SPEED_ACCEL);
  G.distance += (G.speed * dt) / 10;

  if (!P.dead) {
    updatePlayer(dt);
    updateObstacles(dt);
    updateCoins(dt);
    updatePowerups(dt);
    updateCombo(dt);
    updatePowerTimers(dt);
    updateScore(dt);
    generateAhead(G.distance * 10 + W);
  } else {
    P.deathTimer += dt;
    if (P.deathTimer > 2.0) triggerGameOver();
  }

  updateParticles(dt);
  render(dt);
  updateHUD();

  G.animId = requestAnimationFrame(loop);
}

// ══════════════════════════════════════════════════════════════
//   PLAYER UPDATE
// ══════════════════════════════════════════════════════════════
function updatePlayer(dt) {
  // Lane lerp
  P.laneX += (P.targetX - P.laneX) * (1 - Math.pow(0.005, dt));

  // Gravity
  if (!P.onGround) {
    P.vy += GRAVITY * dt;
  }
  const footY = runnerY + P.vy * dt;
  if (footY >= runnerY) {
    P.vy = 0;
    P.onGround = true;
    P.jumping  = false;
    if (P.vy > 100) SoundEngine.sounds.land();
  } else {
    P.onGround = false;
  }

  // Slide timer
  if (P.sliding) {
    P.slideTimer -= dt;
    if (P.slideTimer <= 0) P.sliding = false;
  }

  // Footstep sound
  if (P.onGround && !P.sliding) {
    G.stepTimer -= dt;
    if (G.stepTimer <= 0) {
      G.stepTimer = 0.22 * (BASE_SPEED / G.speed);
      SoundEngine.sounds.footstep();
    }
  }

  // Compute screen position
  P.x = P.laneX;
  const slideOff = P.sliding ? P.h * 0.35 : 0;
  P.y = runnerY - (P.sliding ? P.h * 0.5 : P.h) + slideOff;

  if (P.onGround && P.vy === 0) {
    // running dust
    if (Math.random() < 0.35) spawnDust(P.x, runnerY);
  }

  // Invincible flicker
  if (P.invincible > 0) P.invincible -= dt;
}

// ══════════════════════════════════════════════════════════════
//   COLLISION  (world-space: objects have .x in world coords)
//   Player screen X = P.laneX, screen Y = P.y..runnerY
// ══════════════════════════════════════════════════════════════
const SCROLL_OFFSET = W * 0.28;  // player sits at 28% from left

function worldToScreen(wx) {
  return wx - G.distance * 10 + SCROLL_OFFSET;
}

function updateObstacles(dt) {
  for (let i = obstacles.length-1; i >= 0; i--) {
    const o = obstacles[i];
    const sx = worldToScreen(o.x);
    if (sx + o.w < 0) { obstacles.splice(i,1); continue; }

    // AABB collision
    if (!P.dead && P.invincible <= 0) {
      const pLeft  = P.laneX - P.w * 0.4;
      const pRight = P.laneX + P.w * 0.4;
      const pTop   = P.y + P.h * 0.05;
      const pBot   = runnerY;
      const oLeft  = sx + o.w * 0.1;
      const oRight = sx + o.w * 0.9;
      const oTop   = runnerY - o.h;
      const oBot   = runnerY;

      const sameLane = o.lane === P.lane;
      if (sameLane &&
          pRight > oLeft && pLeft < oRight &&
          pBot   > oTop  && pTop  < oBot) {
        onHit(o);
      }
    }
  }
}

function onHit(o) {
  if (G.shield > 0) {
    G.shield = 0;
    P.invincible = 1.2;
    SoundEngine.sounds.shield();
    spawnExplosion(P.x, runnerY - P.h * 0.5, '#4444ff', 30);
    updatePowerUI();
    return;
  }
  // Kill
  P.dead = true;
  P.deathTimer = 0;
  SoundEngine.sounds.gameOver();
  SoundEngine.stopMusic();
  spawnExplosion(P.x, runnerY - P.h * 0.5, COLORS.crimson, 60);
  triggerHitFlash();
  G.combo = 0; G.multiplier = 1;
}

function updateCoins(dt) {
  for (let i = coins.length-1; i >= 0; i--) {
    const c = coins[i];
    if (c.collected) { coins.splice(i,1); continue; }
    const sx = worldToScreen(c.x);
    if (sx < -30) { coins.splice(i,1); continue; }

    c.animR += dt * 3;

    const magnetRange = G.magnet > 0 ? W * 0.35 : P.w * 0.7;
    const cScreenX = sx;
    const cScreenY = runnerY - 28;

    const dx = P.laneX - cScreenX;
    const dy = (runnerY - P.h*0.5) - cScreenY;
    const dist = Math.hypot(dx, dy);

    // Magnet pull: check same horizontal zone
    if (G.magnet > 0 && Math.abs(worldToScreen(c.x) - P.laneX) < W * 0.4) {
      // attract
      c.x += dx * dt * 4;
    }

    if (dist < (P.w * 0.7) && c.lane === P.lane) {
      c.collected = true;
      G.coins++;
      G.combo++;
      G.comboTimer = 2.5;
      G.multiplier = Math.min(8, 1 + Math.floor(G.combo / 5));
      G.score += COIN_SCORE * G.multiplier * (G.double > 0 ? 2 : 1);
      SoundEngine.sounds.coin();
      spawnCoinPop(cScreenX, cScreenY);
    }
  }
}

function updatePowerups(dt) {
  for (let i = powerups.length-1; i >= 0; i--) {
    const p = powerups[i];
    if (p.collected) { powerups.splice(i,1); continue; }
    const sx = worldToScreen(p.x);
    if (sx < -30) { powerups.splice(i,1); continue; }
    p.anim += dt * 2;

    if (p.lane === P.lane && Math.abs(sx - P.laneX) < P.w * 0.7) {
      p.collected = true;
      activatePower(p.type);
      SoundEngine.sounds.relic();
      spawnExplosion(sx, runnerY - P.h * 0.5, powerColor(p.type), 40);
    }
  }
}

function activatePower(type) {
  switch(type) {
    case 'shield': G.shield = 15; break;
    case 'magnet': G.magnet = 12; break;
    case 'double': G.double = 15; break;
    case 'slowmo': G.slowmo = 8;  break;
  }
  updatePowerUI();
  showScorePop(P.laneX, runnerY - P.h - 20, powerLabel(type), powerColor(type));
}

function powerColor(t) { return {shield:'#4488ff',magnet:'#ff44ff',double:'#ffdd00',slowmo:'#44ffdd'}[t]||'#fff'; }
function powerLabel(t) { return {shield:'SHIELD!',magnet:'MAGNET!',double:'2× SCORE!',slowmo:'SLOW TIME!'}[t]||t; }

function updatePowerTimers(dt) {
  if (G.shield > 0) G.shield -= dt;
  if (G.magnet > 0) G.magnet -= dt;
  if (G.double > 0) G.double -= dt;
  if (G.slowmo > 0) G.slowmo -= dt;
}

function updateCombo(dt) {
  if (G.comboTimer > 0) {
    G.comboTimer -= dt;
    if (G.comboTimer <= 0) { G.combo = 0; G.multiplier = 1; }
  }
}

function updateScore(dt) {
  const basePerSec = Math.floor(G.speed / 40);
  G.score += basePerSec * G.multiplier * (G.double > 0 ? 2 : 1) * dt;
}

// ══════════════════════════════════════════════════════════════
//   PARTICLES
// ══════════════════════════════════════════════════════════════
function spawnDust(x, y) {
  for (let i = 0; i < 2; i++) {
    particles.push({
      x: x + (Math.random()-0.5)*20, y,
      vx: (Math.random()-0.5)*60, vy: -Math.random()*30,
      life: 0.4+Math.random()*0.3, maxLife: 0.5,
      r: 3+Math.random()*4, color:'rgba(120,80,40,',
      type:'dust',
    });
  }
}

function spawnExplosion(x, y, color, count=30) {
  for (let i = 0; i < count; i++) {
    const ang = (i/count)*Math.PI*2 + Math.random()*0.3;
    const spd = 80 + Math.random()*220;
    particles.push({
      x, y,
      vx: Math.cos(ang)*spd, vy: Math.sin(ang)*spd - 60,
      life: 0.5+Math.random()*0.6, maxLife: 1.1,
      r: 3+Math.random()*6, color,
      type:'spark',
    });
  }
}

function spawnCoinPop(x, y) {
  for (let i = 0; i < 6; i++) {
    const ang = -Math.PI*0.5 + (Math.random()-0.5)*Math.PI;
    const spd = 60 + Math.random()*100;
    particles.push({
      x, y,
      vx: Math.cos(ang)*spd, vy: Math.sin(ang)*spd,
      life: 0.6, maxLife: 0.6,
      r: 3+Math.random()*3, color: COLORS.coin,
      type:'coin',
    });
  }
}

function spawnBgParticles() {
  for (let i = 0; i < 80; i++) {
    bgParticles.push({
      x: Math.random()*W, y: Math.random()*H*0.7,
      vx: -(0.5+Math.random()*1.5),
      r: Math.random()*2,
      alpha: 0.05+Math.random()*0.18,
    });
  }
}

function updateParticles(dt) {
  for (let i = particles.length-1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i,1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.type==='spark') p.vy += 200*dt;
    p.vx *= (1 - dt*2);
  }
  for (const p of bgParticles) {
    p.x += p.vx * (G.speed / BASE_SPEED);
    if (p.x < 0) p.x = W + 4;
  }
}

// ══════════════════════════════════════════════════════════════
//   RENDERER
// ══════════════════════════════════════════════════════════════
function render(dt) {
  ctx.clearRect(0, 0, W, H);
  drawSky();
  drawBackground();
  drawFloor();
  drawObstacles();
  drawCoins(dt);
  drawPowerups(dt);
  drawPlayer(dt);
  drawParticles();
}

// ── Sky gradient ─────────────────────────────────────────────
const skyGrad = () => {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.75);
  g.addColorStop(0,   '#020100');
  g.addColorStop(0.4, '#0d0602');
  g.addColorStop(0.7, '#1a0c05');
  g.addColorStop(1,   COLORS.floor);
  return g;
};

function drawSky() {
  ctx.fillStyle = skyGrad();
  ctx.fillRect(0, 0, W, H);
  // moon glow
  const mx = W*0.8, my = H*0.12;
  const gm = ctx.createRadialGradient(mx, my, 0, mx, my, 120);
  gm.addColorStop(0,   'rgba(200,180,100,.15)');
  gm.addColorStop(0.4, 'rgba(200,160,60,.07)');
  gm.addColorStop(1,   'transparent');
  ctx.fillStyle = gm;
  ctx.fillRect(0, 0, W, H);
}

// ── Distant temple silhouettes ───────────────────────────────
let bgOffset = 0;
function drawBackground() {
  bgOffset = (G.distance * 10 * 0.06) % (W * 2);

  const horizon = floorY - 10;
  // Draw repeating temple shapes
  for (let rep = -1; rep <= 2; rep++) {
    drawTempleRow(rep * W - bgOffse