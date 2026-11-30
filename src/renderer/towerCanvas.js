/* =========================================================================
   TOWER CANVAS RENDERER (16-Bit Pixel Art Vertical Tower & Adventurer)
   ========================================================================= */
import { AUDIO_SYNTH } from '../audio/synth.js';

export const ZONES = [
  {
    minFloor: 0,
    name: 'STARTER VILLAGE',
    skyTop: '#3b82f6',
    skyBottom: '#93c5fd',
    towerMain: '#8d7b68',
    towerDark: '#5e5042',
    towerLight: '#b5a38e',
    windowGlow: '#fde68a',
    accent: '#4ade80'
  },
  {
    minFloor: 100,
    name: 'DUSK FOREST',
    skyTop: '#311b52',
    skyBottom: '#e07a5f',
    towerMain: '#5a4e6b',
    towerDark: '#382f45',
    towerLight: '#7f7194',
    windowGlow: '#ffb703',
    accent: '#f4a261'
  },
  {
    minFloor: 200,
    name: 'SKY ISLAND',
    skyTop: '#0284c7',
    skyBottom: '#e0f2fe',
    towerMain: '#d6d3d1',
    towerDark: '#9ca3af',
    towerLight: '#fafaf9',
    windowGlow: '#38bdf8',
    accent: '#fde047'
  },
  {
    minFloor: 300,
    name: 'COSMIC PLANE',
    skyTop: '#070718',
    skyBottom: '#31104d',
    towerMain: '#2b244d',
    towerDark: '#16112b',
    towerLight: '#4c3e85',
    windowGlow: '#f43f5e',
    accent: '#c084fc'
  }
];

export function getZoneForFloor(floor) {
  let current = ZONES[0];
  for (const z of ZONES) {
    if (floor >= z.minFloor) current = z;
  }
  return current;
}

const PIXEL_SCALE = 3;
const FLOOR_HEIGHT_PX = 16; // 16 virtual pixels per floor

let canvas = null;
let ctx = null;
let floorEl = null;
let zoneEl = null;

let vWidth = 180;
let vHeight = 240;

// Altitude & camera state (in floors)
let currentFloor = 0;
let targetFloor = 0;
let cameraFloor = 0;
let isClimbing = false;
let climbSpeed = 0;
let lastSteppedIntFloor = 0;
let onClimbComplete = null;

// Animation timers & particles
let animTime = 0;
let particles = [];
let stars = [];
let clouds = [];
let loopStarted = false;

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.substring(0, 2), 16),
    g: parseInt(clean.substring(2, 4), 16),
    b: parseInt(clean.substring(4, 6), 16)
  };
}

function lerpColor(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const r = Math.round(a.r + (b.r - a.r) * t);
  const g = Math.round(a.g + (b.g - a.g) * t);
  const bl = Math.round(a.b + (b.b - a.b) * t);
  return `rgb(${r},${g},${bl})`;
}

function blendRgbStrings(rgbA, rgbB, t) {
  const parse = (s) => {
    if (s.startsWith('#')) {
      const c = hexToRgb(s);
      return [c.r, c.g, c.b];
    }
    return s.match(/\d+/g).map(Number);
  };
  const a = parse(rgbA);
  const b = parse(rgbB);
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
}

function getBlendedPalette(floor) {
  let idx = 0;
  for (let i = 0; i < ZONES.length; i++) {
    if (floor >= ZONES[i].minFloor) idx = i;
  }
  const curr = ZONES[idx];
  const next = ZONES[Math.min(idx + 1, ZONES.length - 1)];
  if (curr === next) {
    return { ...curr };
  }
  const span = next.minFloor - curr.minFloor;
  const t = Math.max(0, Math.min(1, (floor - curr.minFloor) / span));
  const smoothT = t * t * (3 - 2 * t);
  return {
    name: curr.name,
    skyTop: lerpColor(curr.skyTop, next.skyTop, smoothT),
    skyBottom: lerpColor(curr.skyBottom, next.skyBottom, smoothT),
    towerMain: lerpColor(curr.towerMain, next.towerMain, smoothT),
    towerDark: lerpColor(curr.towerDark, next.towerDark, smoothT),
    towerLight: lerpColor(curr.towerLight, next.towerLight, smoothT),
    windowGlow: lerpColor(curr.windowGlow, next.windowGlow, smoothT),
    accent: lerpColor(curr.accent, next.accent, smoothT)
  };
}

function initScenery() {
  stars = [];
  for (let i = 0; i < 65; i++) {
    stars.push({
      x: Math.random(),
      y: Math.random(),
      size: Math.random() > 0.8 ? 2 : 1,
      phase: Math.random() * Math.PI * 2
    });
  }
  clouds = [];
  for (let i = 0; i < 12; i++) {
    clouds.push({
      x: Math.random() * 240,
      floorY: 15 + Math.random() * 290,
      w: 22 + Math.floor(Math.random() * 24),
      speed: 3 + Math.random() * 6
    });
  }
}

function resize() {
  if (!canvas || !canvas.parentElement) return;
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  vWidth = Math.max(120, Math.floor(rect.width / PIXEL_SCALE));
  vHeight = Math.max(120, Math.floor(rect.height / PIXEL_SCALE));
}

function spawnDust(x, y, color = '#e2e8f0', count = 4) {
  for (let i = 0; i < count; i++) {
    particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 28,
      vy: -10 - Math.random() * 24,
      life: 0.35 + Math.random() * 0.3,
      maxLife: 0.65,
      size: Math.random() > 0.5 ? 2 : 1,
      color
    });
  }
}

function spawnSparkles(x, y, color, count = 14) {
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.3;
    const spd = 18 + Math.random() * 38;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      life: 0.5 + Math.random() * 0.4,
      maxLife: 0.9,
      size: 2,
      color
    });
  }
}

function floorToScreenY(floor) {
  const baseAnchorY = Math.floor(vHeight * 0.72);
  return Math.floor(baseAnchorY - (floor - cameraFloor) * FLOOR_HEIGHT_PX);
}

function drawCottage(x, y) {
  ctx.fillStyle = '#e9d8a6';
  ctx.fillRect(x, y, 16, 12);
  ctx.fillStyle = '#bc4749';
  ctx.fillRect(x - 2, y - 5, 20, 5);
  ctx.fillRect(x + 1, y - 8, 14, 3);
  ctx.fillStyle = '#5c3d2e';
  ctx.fillRect(x + 6, y + 6, 4, 6);
  ctx.fillStyle = '#fde68a';
  ctx.fillRect(x + 2, y + 3, 3, 3);
}

function drawBackground(palette) {
  const bands = 10;
  const bandH = Math.ceil(vHeight / bands);
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    ctx.fillStyle =
      t === 0
        ? palette.skyTop
        : t === 1
          ? palette.skyBottom
          : blendRgbStrings(palette.skyTop, palette.skyBottom, t);
    ctx.fillRect(0, i * bandH, vWidth, bandH + 1);
  }

  // Stars & Cosmic features fade in above floor 95
  if (cameraFloor > 95) {
    const starAlpha = Math.min(1, (cameraFloor - 95) / 140);
    stars.forEach((s) => {
      const twinkle = 0.5 + 0.5 * Math.sin(animTime * 3.5 + s.phase);
      ctx.fillStyle = `rgba(255, 255, 255, ${(starAlpha * twinkle).toFixed(2)})`;
      const sx = Math.floor(s.x * vWidth);
      const sy = Math.floor(((s.y * vHeight + cameraFloor * 1.4) % vHeight + vHeight) % vHeight);
      ctx.fillRect(sx, sy, s.size, s.size);
    });
  }

  // Cosmic Ringed Planet in Cosmic Plane (250F+)
  if (cameraFloor > 250) {
    const planetY = Math.floor(vHeight * 0.25 + (320 - cameraFloor) * 0.35);
    const planetX = Math.floor(vWidth * 0.78);
    ctx.fillStyle = '#7c3aed';
    ctx.fillRect(planetX - 10, planetY - 10, 20, 20);
    ctx.fillStyle = '#a78bfa';
    ctx.fillRect(planetX - 8, planetY - 8, 12, 6);
    ctx.fillStyle = '#f472b6';
    ctx.fillRect(planetX - 16, planetY, 32, 3);
  }

  // Drifting Pixel Clouds (Visible below 310F)
  if (cameraFloor < 310) {
    const cloudAlpha = cameraFloor > 260 ? Math.max(0, 1 - (cameraFloor - 260) / 50) : 0.85;
    ctx.fillStyle =
      cameraFloor > 100 && cameraFloor < 185
        ? `rgba(255, 198, 155, ${cloudAlpha})`
        : `rgba(255, 255, 255, ${cloudAlpha})`;

    clouds.forEach((c) => {
      const cy = floorToScreenY(c.floorY);
      if (cy > -20 && cy < vHeight + 20) {
        const cx = Math.floor(((c.x + animTime * c.speed) % (vWidth + 60)) - 30);
        ctx.fillRect(cx, cy, c.w, 6);
        ctx.fillRect(cx + 4, cy - 4, c.w - 8, 4);
        ctx.fillRect(cx + 2, cy + 6, c.w - 4, 2);
      }
    });
  }

  // Starter Village Ground & Hills at Floor 0
  const groundY = floorToScreenY(0) + 12;
  if (groundY < vHeight + 40) {
    ctx.fillStyle = '#2d6a4f';
    ctx.fillRect(0, groundY - 14, vWidth, 16);
    ctx.fillStyle = '#40916c';
    ctx.fillRect(0, groundY, vWidth, vHeight - groundY + 40);
    ctx.fillStyle = '#52b788';
    ctx.fillRect(0, groundY, vWidth, 4);

    drawCottage(Math.floor(vWidth * 0.12), groundY - 12);
    drawCottage(Math.floor(vWidth * 0.78), groundY - 12);
  }
}

function drawTower(palette) {
  const towerW = Math.min(76, Math.floor(vWidth * 0.44));
  const towerX = Math.floor((vWidth - towerW) / 2);

  const minVisibleFloor = Math.max(0, Math.floor(cameraFloor - 10));
  const maxVisibleFloor = Math.ceil(cameraFloor + Math.ceil(vHeight / FLOOR_HEIGHT_PX) + 4);

  const topY = floorToScreenY(maxVisibleFloor);
  const bottomY = floorToScreenY(0) + 12;
  ctx.fillStyle = palette.towerMain;
  ctx.fillRect(towerX, topY, towerW, Math.max(0, bottomY - topY));

  ctx.fillStyle = palette.towerLight;
  ctx.fillRect(towerX, topY, 4, Math.max(0, bottomY - topY));
  ctx.fillStyle = palette.towerDark;
  ctx.fillRect(towerX + towerW - 6, topY, 6, Math.max(0, bottomY - topY));

  for (let f = minVisibleFloor; f <= maxVisibleFloor; f++) {
    const fy = floorToScreenY(f);

    ctx.fillStyle = palette.towerDark;
    ctx.fillRect(towerX - 2, fy + 10, towerW + 4, 3);
    ctx.fillStyle = palette.towerLight;
    ctx.fillRect(towerX - 2, fy + 9, towerW + 4, 1);

    ctx.fillStyle = palette.towerDark;
    const brickOffset = (f % 2) * 10;
    ctx.fillRect(towerX + 10 + brickOffset, fy + 3, 6, 1);
    ctx.fillRect(towerX + towerW - 20 - brickOffset, fy + 6, 5, 1);

    if (f > 0 && f % 2 === 0) {
      const wx = towerX + Math.floor(towerW / 2) - 4;
      const wy = fy - 1;
      ctx.fillStyle = palette.towerDark;
      ctx.fillRect(wx - 1, wy - 1, 10, 9);
      ctx.fillStyle = palette.windowGlow;
      ctx.fillRect(wx, wy, 8, 7);
      ctx.fillStyle = palette.towerDark;
      ctx.fillRect(wx + 3, wy, 2, 7);
      ctx.fillRect(wx, wy + 3, 8, 1);
    }

    if (f > 0 && f % 25 === 0) {
      ctx.fillStyle = palette.accent;
      ctx.fillRect(towerX - 8, fy + 1, 6, 9);
      ctx.fillRect(towerX + towerW + 2, fy + 1, 6, 9);
    }
  }

  const ladderX = towerX + 10;
  ctx.fillStyle = '#3d2c1e';
  ctx.fillRect(ladderX, topY, 2, Math.max(0, bottomY - topY));
  ctx.fillRect(ladderX + 8, topY, 2, Math.max(0, bottomY - topY));
  for (let f = minVisibleFloor; f <= maxVisibleFloor; f++) {
    const fy = floorToScreenY(f);
    ctx.fillStyle = '#6f4e37';
    ctx.fillRect(ladderX + 2, fy + 2, 6, 2);
    ctx.fillRect(ladderX + 2, fy + 10, 6, 2);
  }

  return { towerX, towerW, ladderX };
}

function drawAdventurer(ladderX) {
  const baseY = floorToScreenY(currentFloor);
  const hopOffset = isClimbing
    ? -Math.abs(Math.sin(animTime * 20)) * 4
    : Math.round(Math.sin(animTime * 3.5));
  const x = ladderX - 1;
  const y = Math.floor(baseY - 4 + hopOffset);

  const climbFrame = isClimbing ? Math.floor(animTime * 14) % 2 : 0;
  const scarfWave = Math.round(Math.sin(animTime * (isClimbing ? 16 : 6)) * 2);

  // Shadow on tower wall
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x + 2, y + 13, 10, 2);

  // Fluttering Red Anime Scarf
  ctx.fillStyle = '#e63946';
  ctx.fillRect(x - 5, y + 6 + scarfWave, 6, 2);
  ctx.fillRect(x - 8, y + 7 + scarfWave, 4, 2);

  // Boots / Legs
  ctx.fillStyle = '#1d3557';
  if (isClimbing) {
    ctx.fillRect(x + 3, y + 10 + (climbFrame ? -2 : 0), 3, 4);
    ctx.fillRect(x + 7, y + 10 + (climbFrame ? 0 : -2), 3, 4);
  } else {
    ctx.fillRect(x + 3, y + 10, 3, 4);
    ctx.fillRect(x + 7, y + 10, 3, 4);
  }

  // Tunic / Torso & Gold Belt
  ctx.fillStyle = '#3a86ff';
  ctx.fillRect(x + 2, y + 5, 9, 6);
  ctx.fillStyle = '#ffbe0b';
  ctx.fillRect(x + 2, y + 9, 9, 1);

  // Scarf collar
  ctx.fillStyle = '#ff4d6d';
  ctx.fillRect(x + 2, y + 5, 9, 2);

  // Arms
  ctx.fillStyle = '#ffcdb2';
  if (isClimbing) {
    ctx.fillRect(x, y + (climbFrame ? 2 : 5), 2, 4);
    ctx.fillRect(x + 11, y + (climbFrame ? 5 : 2), 2, 4);
  } else {
    ctx.fillRect(x + 1, y + 6, 2, 4);
    ctx.fillRect(x + 10, y + 6, 2, 4);
  }

  // Head / Face & Eyes
  ctx.fillStyle = '#ffcdb2';
  ctx.fillRect(x + 3, y, 7, 5);
  ctx.fillStyle = '#111827';
  ctx.fillRect(x + 4, y + 2, 1, 2);
  ctx.fillRect(x + 8, y + 2, 1, 2);

  // Spiky Anime Hair
  ctx.fillStyle = '#1e1b4b';
  ctx.fillRect(x + 2, y - 3, 9, 4);
  ctx.fillRect(x + 1, y - 2, 2, 3);
  ctx.fillRect(x + 10, y - 2, 2, 3);
  ctx.fillRect(x + 3, y - 5, 2, 2);
  ctx.fillRect(x + 6, y - 5, 2, 2);
  ctx.fillRect(x + 9, y - 4, 2, 2);

  // Hero Headband
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(x + 2, y - 1, 9, 1);
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function drawParticles() {
  for (const p of particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.floor(p.x), Math.floor(p.y), p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function updateHudReadout(floorInt) {
  if (!floorEl) floorEl = document.getElementById('hudFloor');
  if (!zoneEl) zoneEl = document.getElementById('hudZone');
  if (!floorEl || !zoneEl) return;
  const padded = String(floorInt).padStart(3, '0');
  floorEl.textContent = `FL ${padded}`;
  zoneEl.textContent = getZoneForFloor(floorInt).name;
}

function tick(dt) {
  animTime += dt;

  if (isClimbing) {
    const remaining = targetFloor - currentFloor;
    if (remaining > 0.05) {
      const step = Math.min(remaining, climbSpeed * dt);
      currentFloor += step;

      const intFloor = Math.floor(currentFloor);
      if (intFloor > lastSteppedIntFloor) {
        lastSteppedIntFloor = intFloor;
        updateHudReadout(intFloor);
        if (intFloor % 3 === 0) {
          AUDIO_SYNTH.step(Math.min(1, intFloor / 350));
        }
        if (Math.random() > 0.45) {
          const towerW = Math.min(76, Math.floor(vWidth * 0.44));
          const ladderX = Math.floor((vWidth - towerW) / 2) + 10;
          spawnDust(ladderX + 4, floorToScreenY(currentFloor) + 8, '#f8fafc', 2);
        }
      }
    } else {
      currentFloor = targetFloor;
      isClimbing = false;
      updateHudReadout(Math.round(currentFloor));
      const towerW = Math.min(76, Math.floor(vWidth * 0.44));
      const ladderX = Math.floor((vWidth - towerW) / 2) + 10;
      spawnSparkles(ladderX + 5, floorToScreenY(currentFloor), '#ffd166', 14);

      if (typeof onClimbComplete === 'function') {
        const cb = onClimbComplete;
        onClimbComplete = null;
        cb();
      }
    }
  }

  const cameraTarget = Math.max(0, currentFloor - 1);
  cameraFloor += (cameraTarget - cameraFloor) * Math.min(1, dt * 6.5);

  updateParticles(dt);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.scale(canvas.width / vWidth, canvas.height / vHeight);

  const palette = getBlendedPalette(cameraFloor);
  drawBackground(palette);
  const { ladderX } = drawTower(palette);
  drawAdventurer(ladderX);
  drawParticles();

  ctx.restore();
}

export function resetTower() {
  currentFloor = 0;
  targetFloor = 0;
  cameraFloor = 0;
  lastSteppedIntFloor = 0;
  isClimbing = false;
  onClimbComplete = null;
  particles = [];
  updateHudReadout(0);
}

export function startClimb(pointsEarned, rankColor, callback) {
  if (pointsEarned <= 0) {
    if (callback) setTimeout(callback, 1100);
    return;
  }
  targetFloor = currentFloor + pointsEarned;
  const duration = Math.min(2.8, Math.max(1.0, 0.8 + pointsEarned * 0.02));
  climbSpeed = pointsEarned / duration;
  isClimbing = true;
  onClimbComplete = callback;

  const towerW = Math.min(76, Math.floor(vWidth * 0.44));
  const ladderX = Math.floor((vWidth - towerW) / 2) + 10;
  spawnSparkles(ladderX + 5, floorToScreenY(currentFloor), rankColor || '#ffd166', 12);
}

export function startLoop() {
  canvas = document.getElementById('towerCanvas');
  if (!canvas) return;
  ctx = canvas.getContext('2d');
  floorEl = document.getElementById('hudFloor');
  zoneEl = document.getElementById('hudZone');

  initScenery();
  resize();

  if (!loopStarted) {
    loopStarted = true;
    window.addEventListener('resize', resize);

    let lastTime = performance.now();
    function frame(now) {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      tick(dt);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
}

export const CANVAS_RENDERER = {
  startLoop,
  resetTower,
  startClimb,
  getZoneForFloor
};
