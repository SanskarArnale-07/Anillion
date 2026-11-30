/* =========================================================================
   DAILY SEED & STORAGE: Deterministic UTC Daily Prompts + LocalStorage
   ========================================================================= */

const DAILY_STORAGE_PREFIX = 'anime_tower_daily_';

export function getUtcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function hashStringToSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  }
  return h >>> 0;
}

export function createSeededRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng(pool, rng) {
  if (!Array.isArray(pool) || pool.length === 0) return [];
  const copy = pool.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function pickDailyPrompts(promptsPool, count = 7, dateKey = getUtcDateKey()) {
  const rng = createSeededRng(hashStringToSeed(String(dateKey)));
  return shuffleWithRng(promptsPool, rng).slice(0, Math.min(count, promptsPool.length));
}

export function pickRandomPrompts(promptsPool, count = 5) {
  return shuffleWithRng(promptsPool, Math.random).slice(0, Math.min(count, promptsPool.length));
}

export function loadDailyRun(dateKey = getUtcDateKey()) {
  try {
    const raw = window.localStorage.getItem(`${DAILY_STORAGE_PREFIX}${dateKey}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveDailyRun(dateKey, runPayload) {
  try {
    window.localStorage.setItem(
      `${DAILY_STORAGE_PREFIX}${dateKey}`,
      JSON.stringify(runPayload)
    );
    return true;
  } catch {
    return false;
  }
}
