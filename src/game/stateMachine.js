/* =========================================================================
   STATE MACHINE: Round Flow, Daily/Free Modes, Timers, UI & Share Card
   ========================================================================= */
import { AUDIO_SYNTH } from '../audio/synth.js';
import {
  getUtcDateKey,
  loadDailyRun,
  pickDailyPrompts,
  pickRandomPrompts,
  saveDailyRun
} from '../engine/dailySeed.js';
import { findMatch, normalize } from '../engine/matcher.js';
import { CANVAS_RENDERER } from '../renderer/towerCanvas.js';

export const RANKS = {
  E: { label: 'E-RANK', points: 10, color: '#94a3b8' },
  D: { label: 'D-RANK', points: 20, color: '#4ade80' },
  C: { label: 'C-RANK', points: 40, color: '#38bdf8' },
  B: { label: 'B-RANK', points: 60, color: '#c084fc' },
  A: { label: 'A-RANK', points: 85, color: '#fbbf24' },
  S: { label: 'S-RANK', points: 100, color: '#ff3b7f' }
};

const RANK_SHARE_BADGE = {
  S: '🟥 S',
  A: '🟨 A',
  B: '🟪 B',
  C: '🟦 C',
  D: '🟩 D',
  E: '⬜ E'
};

const READ_BUFFER_SEC = 3.0;
const COUNTDOWN_SEC = 25.0;
const DAILY_ROUNDS = 7;
const FREE_ROUNDS = 5;
const MISSED_GUESSES_KEY = 'anime_tower_missed_guesses';

let views = null;
let el = null;

// Mode, prompt pools & run state
let promptPool = [];
let selectedMode = 'daily'; // 'daily' | 'free'
let runMode = 'daily';
let runDateKey = '';
let runPrompts = [];
let state = 'TITLE'; // TITLE | READ_BUFFER | COUNTDOWN | CONFIRM_FUZZY | CLIMB_ANIMATION | NEXT_PROMPT | GAME_OVER
let pendingFuzzyMatch = null;
let roundIndex = 0;
let totalFloor = 0;
let runResults = [];
let currentSummary = null;
let copyResetTimer = null;
let timerId = null;
let phaseStartTime = 0;
let phaseDuration = 0;
let lastWholeSecond = -1;
let eventsBound = false;

function cacheDom() {
  if (el) return;
  views = {
    TITLE: document.getElementById('viewTitle'),
    PLAY: document.getElementById('viewPlay'),
    SUMMARY: document.getElementById('viewSummary')
  };
  el = {
    hudCenter: document.getElementById('hudCenter'),
    hudRound: document.getElementById('hudRound'),
    hudScore: document.getElementById('hudScore'),
    roundPips: document.getElementById('roundPips'),
    modeDailyBtn: document.getElementById('modeDailyBtn'),
    modeFreeBtn: document.getElementById('modeFreeBtn'),
    ruleRoundsLine: document.getElementById('ruleRoundsLine'),
    dailyStatusBox: document.getElementById('dailyStatusBox'),
    dailyStatusText: document.getElementById('dailyStatusText'),
    viewDailySummaryBtn: document.getElementById('viewDailySummaryBtn'),
    switchToFreeBtn: document.getElementById('switchToFreeBtn'),
    consoleFooter: document.getElementById('consoleFooter'),
    phaseBanner: document.getElementById('phaseBanner'),
    promptText: document.getElementById('promptText'),
    timerLabel: document.getElementById('timerLabel'),
    timerSeconds: document.getElementById('timerSeconds'),
    timerFill: document.getElementById('timerFill'),
    answerForm: document.getElementById('answerForm'),
    answerInput: document.getElementById('answerInput'),
    submitBtn: document.getElementById('submitBtn'),
    fuzzyConfirmBar: document.getElementById('fuzzyConfirmBar'),
    fuzzyConfirmText: document.getElementById('fuzzyConfirmText'),
    fuzzyYesBtn: document.getElementById('fuzzyYesBtn'),
    fuzzyNoBtn: document.getElementById('fuzzyNoBtn'),
    feedbackLine: document.getElementById('feedbackLine'),
    historyChips: document.getElementById('historyChips'),
    rankPopup: document.getElementById('rankPopup'),
    rankPopupTier: document.getElementById('rankPopupTier'),
    rankPopupName: document.getElementById('rankPopupName'),
    rankPopupPts: document.getElementById('rankPopupPts'),
    summaryModeMeta: document.getElementById('summaryModeMeta'),
    summaryTotalFloor: document.getElementById('summaryTotalFloor'),
    summaryZone: document.getElementById('summaryZone'),
    summaryRows: document.getElementById('summaryRows'),
    copyShareBtn: document.getElementById('copyShareBtn'),
    playAgainBtn: document.getElementById('playAgainBtn'),
    backToTitleBtn: document.getElementById('backToTitleBtn'),
    startBtn: document.getElementById('startBtn'),
    audioToggleBtn: document.getElementById('audioToggleBtn')
  };
}

function switchView(viewKey) {
  Object.keys(views).forEach((k) => {
    views[k].classList.toggle('active', k === viewKey);
  });
  if (el && el.hudCenter) {
    el.hudCenter.classList.toggle('hud-hidden', viewKey === 'TITLE');
  }
}

function clearPhaseTimer() {
  if (timerId !== null) {
    cancelAnimationFrame(timerId);
    timerId = null;
  }
}

function refreshTitleUi() {
  if (!el) return;

  const isDaily = selectedMode === 'daily';
  el.modeDailyBtn.classList.toggle('active', isDaily);
  el.modeFreeBtn.classList.toggle('active', !isDaily);

  el.ruleRoundsLine.textContent = isDaily
    ? '7 prompts today • Rarer answers climb higher • 3s read, 25s to answer'
    : '5 random prompts • Rarer answers climb higher • 3s read, 25s to answer';
  el.consoleFooter.textContent = isDaily
    ? 'English, Romaji & short names accepted • Max 700F'
    : 'English, Romaji & short names accepted • Max 500F';

  const savedDaily = isDaily ? loadDailyRun(getUtcDateKey()) : null;
  if (isDaily && savedDaily) {
    const padded = String(savedDaily.totalFloor || 0).padStart(3, '0');
    el.dailyStatusText.textContent = `TODAY'S DAILY COMPLETED • FL ${padded}`;
    el.dailyStatusBox.hidden = false;
    el.startBtn.hidden = true;
  } else {
    el.dailyStatusBox.hidden = true;
    el.startBtn.hidden = false;
    if (promptPool.length > 0) {
      el.startBtn.disabled = false;
      el.startBtn.textContent = isDaily ? 'START DAILY CLIMB' : 'START FREE CLIMB';
    }
  }
}

function selectMode(mode) {
  selectedMode = mode === 'free' ? 'free' : 'daily';
  AUDIO_SYNTH.click();
  refreshTitleUi();
}

function showRankPopup(tierKey, titleText, pointsText, borderColor) {
  const rankInfo = RANKS[tierKey];
  el.rankPopupTier.textContent = rankInfo ? rankInfo.label : 'TIME UP';
  el.rankPopupTier.style.background = borderColor;
  el.rankPopupName.textContent = titleText;
  el.rankPopupPts.textContent = pointsText;
  el.rankPopup.style.borderColor = borderColor;
  el.rankPopup.classList.add('visible');
}

function hideRankPopup() {
  el.rankPopup.classList.remove('visible');
}

function renderRunLog() {
  el.historyChips.textContent = '';
  if (runResults.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'history-empty';
    empty.textContent = 'No floors climbed yet...';
    el.historyChips.appendChild(empty);
    return;
  }

  runResults.forEach((res, idx) => {
    const chip = document.createElement('div');
    chip.className = 'history-chip';

    const dot = document.createElement('span');
    dot.className = 'rank-dot';
    dot.style.background = res.rank ? RANKS[res.rank].color : '#64748b';
    dot.textContent = res.rank || 'X';

    const label = document.createElement('span');
    label.textContent = `R${idx + 1}: ${res.answer || 'MISSED'} (+${res.points}F)`;

    chip.appendChild(dot);
    chip.appendChild(label);
    el.historyChips.appendChild(chip);
  });
}

function renderRoundPips(totalRounds, currentIdx, results) {
  if (!el || !el.roundPips) return;
  el.roundPips.textContent = '';
  for (let i = 0; i < totalRounds; i++) {
    const pip = document.createElement('span');
    pip.className = 'round-pip';
    const res = results[i];
    if (res) {
      const color = res.rank ? RANKS[res.rank].color : '#ff4d6d';
      pip.style.backgroundColor = color;
      pip.style.borderColor = color;
    } else if (i === currentIdx) {
      pip.classList.add('current');
    }
    el.roundPips.appendChild(pip);
  }
}

function updateScoreHud(score) {
  if (el && el.hudScore) {
    el.hudScore.textContent = `${String(score).padStart(3, '0')}F`;
  }
}

function startNewRun(modeOverride) {
  if (promptPool.length === 0) return;
  if (typeof modeOverride === 'string') {
    selectedMode = modeOverride === 'free' ? 'free' : 'daily';
    refreshTitleUi();
  }

  const todayKey = getUtcDateKey();
  if (selectedMode === 'daily' && loadDailyRun(todayKey)) {
    refreshTitleUi();
    return;
  }

  AUDIO_SYNTH.click();
  clearPhaseTimer();
  hideRankPopup();
  CANVAS_RENDERER.resetTower();

  runMode = selectedMode;
  runDateKey = todayKey;
  runPrompts =
    runMode === 'daily'
      ? pickDailyPrompts(promptPool, DAILY_ROUNDS, runDateKey)
      : pickRandomPrompts(promptPool, FREE_ROUNDS);

  roundIndex = 0;
  totalFloor = 0;
  runResults = [];
  updateScoreHud(0);
  renderRunLog();
  switchView('PLAY');

  enterReadBuffer();
}

function hideFuzzyConfirm() {
  pendingFuzzyMatch = null;
  if (el && el.fuzzyConfirmBar) {
    el.fuzzyConfirmBar.hidden = true;
  }
}

function enterReadBuffer() {
  state = 'READ_BUFFER';
  clearPhaseTimer();
  hideRankPopup();
  hideFuzzyConfirm();

  const currentPrompt = runPrompts[roundIndex];
  el.hudRound.textContent = `ROUND ${roundIndex + 1} OF ${runPrompts.length}`;
  renderRoundPips(runPrompts.length, roundIndex, runResults);
  el.phaseBanner.textContent = 'READ PROMPT...';
  el.phaseBanner.className = 'font-pixel phase-banner buffer';
  el.promptText.textContent = currentPrompt.prompt;

  el.answerInput.value = '';
  el.answerInput.disabled = true;
  el.answerInput.placeholder = 'Get ready to type...';
  el.submitBtn.disabled = true;
  el.feedbackLine.textContent = 'Think of an obscure, valid pick!';
  el.feedbackLine.className = 'feedback-line';

  el.timerLabel.textContent = 'READ BUFFER';
  el.timerFill.className = 'timer-fill buffer';
  el.timerSeconds.className = 'timer-seconds';

  phaseStartTime = performance.now();
  phaseDuration = READ_BUFFER_SEC;
  lastWholeSecond = Math.ceil(READ_BUFFER_SEC);

  function tickBuffer(now) {
    if (state !== 'READ_BUFFER') return;
    const elapsed = (now - phaseStartTime) / 1000;
    const remaining = Math.max(0, phaseDuration - elapsed);
    const pct = (remaining / phaseDuration) * 100;

    el.timerFill.style.width = `${pct}%`;
    el.timerSeconds.textContent = `${remaining.toFixed(1)}s`;

    const whole = Math.ceil(remaining);
    if (whole < lastWholeSecond && whole > 0) {
      lastWholeSecond = whole;
      AUDIO_SYNTH.tick(false);
    }

    if (remaining <= 0) {
      enterCountdown();
    } else {
      timerId = requestAnimationFrame(tickBuffer);
    }
  }
  timerId = requestAnimationFrame(tickBuffer);
}

function enterCountdown() {
  state = 'COUNTDOWN';
  clearPhaseTimer();
  AUDIO_SYNTH.go();

  el.phaseBanner.textContent = 'GO! TYPE YOUR ANSWER';
  el.phaseBanner.className = 'font-pixel phase-banner';

  el.answerInput.disabled = false;
  el.answerInput.placeholder = 'Type English, Romaji, or short name...';
  el.submitBtn.disabled = false;
  el.answerInput.focus();

  el.timerLabel.textContent = 'TIME REMAINING';
  el.timerFill.className = 'timer-fill';
  el.timerSeconds.className = 'timer-seconds';

  phaseStartTime = performance.now();
  phaseDuration = COUNTDOWN_SEC;
  lastWholeSecond = Math.ceil(COUNTDOWN_SEC);

  function tickCountdown(now) {
    if (state !== 'COUNTDOWN' && state !== 'CONFIRM_FUZZY') return;
    const elapsed = (now - phaseStartTime) / 1000;
    const remaining = Math.max(0, phaseDuration - elapsed);
    const pct = (remaining / phaseDuration) * 100;

    el.timerFill.style.width = `${pct}%`;
    el.timerSeconds.textContent = `${remaining.toFixed(1)}s`;

    if (remaining <= 5.0) {
      el.timerFill.classList.add('danger');
      el.timerSeconds.classList.add('danger');
    }

    const whole = Math.ceil(remaining);
    if (whole < lastWholeSecond && whole > 0 && whole <= 5) {
      lastWholeSecond = whole;
      AUDIO_SYNTH.tick(true);
    }

    if (remaining <= 0) {
      handleRoundTimeout();
    } else {
      timerId = requestAnimationFrame(tickCountdown);
    }
  }
  timerId = requestAnimationFrame(tickCountdown);
}

function confirmFuzzyMatch() {
  if (state !== 'CONFIRM_FUZZY' || !pendingFuzzyMatch) return;
  const entry = pendingFuzzyMatch;
  hideFuzzyConfirm();
  clearPhaseTimer();
  const rankMeta = RANKS[entry.rank] || RANKS.E;
  enterClimbAnimation(entry.canonical, entry.rank, rankMeta.points, rankMeta.color);
}

function cancelFuzzyConfirm(refocusInput = true) {
  if (state !== 'CONFIRM_FUZZY') return;
  hideFuzzyConfirm();
  state = 'COUNTDOWN';
  el.feedbackLine.textContent = 'Keep typing your answer!';
  el.feedbackLine.className = 'feedback-line';
  if (refocusInput) {
    el.answerInput.focus();
    el.answerInput.select();
  }
}

function getMissedGuesses() {
  try {
    const raw = window.localStorage.getItem(MISSED_GUESSES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function logMissedGuess(promptId, rawInput) {
  const norm = normalize(rawInput);
  if (!promptId || norm.length < 2) return;
  try {
    const store = getMissedGuesses();
    if (!store[promptId] || typeof store[promptId] !== 'object') {
      store[promptId] = {};
    }
    store[promptId][norm] = (store[promptId][norm] || 0) + 1;
    window.localStorage.setItem(MISSED_GUESSES_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage errors when localStorage is unavailable
  }
}

function handleGuessSubmit(e) {
  e.preventDefault();
  if (state === 'CONFIRM_FUZZY') {
    confirmFuzzyMatch();
    return;
  }
  if (state !== 'COUNTDOWN') return;

  const raw = el.answerInput.value;
  if (!raw.trim()) return;

  const currentPrompt = runPrompts[roundIndex];
  const matched = findMatch(currentPrompt, raw);

  if (matched && matched.matchType === 'exact') {
    clearPhaseTimer();
    const rankMeta = RANKS[matched.entry.rank] || RANKS.E;
    enterClimbAnimation(
      matched.entry.canonical,
      matched.entry.rank,
      rankMeta.points,
      rankMeta.color
    );
  } else if (matched && matched.matchType === 'fuzzy') {
    AUDIO_SYNTH.click();
    state = 'CONFIRM_FUZZY';
    pendingFuzzyMatch = matched.entry;
    el.fuzzyConfirmText.textContent = `Did you mean "${matched.entry.canonical}"?`;
    el.fuzzyConfirmBar.hidden = false;
    el.feedbackLine.textContent = 'Confirm suggestion or keep typing!';
    el.feedbackLine.className = 'feedback-line';
    el.fuzzyYesBtn.focus();
  } else {
    logMissedGuess(currentPrompt.id, raw);
    AUDIO_SYNTH.invalid();
    el.answerInput.classList.remove('shake', 'error-flash');
    void el.answerInput.offsetWidth;
    el.answerInput.classList.add('shake', 'error-flash');
    el.feedbackLine.textContent = `"${raw.trim()}" not recognized — keep trying!`;
    el.feedbackLine.className = 'feedback-line error';
    el.answerInput.select();

    setTimeout(() => {
      el.answerInput.classList.remove('error-flash');
    }, 380);
  }
}

function handleRoundTimeout() {
  clearPhaseTimer();
  hideFuzzyConfirm();
  AUDIO_SYNTH.timeUp();
  enterClimbAnimation(null, null, 0, '#ff4d6d');
}

function enterClimbAnimation(canonicalName, rankKey, points, color) {
  state = 'CLIMB_ANIMATION';
  el.answerInput.disabled = true;
  el.submitBtn.disabled = true;

  const currentPrompt = runPrompts[roundIndex];
  runResults.push({
    prompt: currentPrompt.prompt,
    answer: canonicalName,
    rank: rankKey,
    points
  });
  totalFloor += points;
  updateScoreHud(totalFloor);
  renderRoundPips(runPrompts.length, roundIndex, runResults);
  renderRunLog();

  if (canonicalName && rankKey) {
    AUDIO_SYNTH.rankUp(rankKey);
    el.phaseBanner.textContent = `CLIMBING +${points} FLOORS!`;
    el.phaseBanner.className = 'font-pixel phase-banner climbing';
    el.feedbackLine.textContent = `Matched: ${canonicalName} (${RANKS[rankKey].label})`;
    el.feedbackLine.className = 'feedback-line success';
    showRankPopup(rankKey, canonicalName.toUpperCase(), `+${points} FLOORS!`, color);
  } else {
    el.phaseBanner.textContent = 'TIME UP!';
    el.phaseBanner.className = 'font-pixel phase-banner buffer';
    el.feedbackLine.textContent = 'No valid answer in time. +0 floors.';
    el.feedbackLine.className = 'feedback-line error';
    showRankPopup(null, 'OUT OF TIME', '+0 FLOORS', '#ff4d6d');
  }

  CANVAS_RENDERER.startClimb(points, color, () => {
    setTimeout(() => {
      enterNextPrompt();
    }, 650);
  });
}

function enterNextPrompt() {
  state = 'NEXT_PROMPT';
  hideRankPopup();
  roundIndex += 1;

  if (roundIndex >= runPrompts.length) {
    enterGameOver();
  } else {
    enterReadBuffer();
  }
}

export function formatShareCard({ mode, dateKey, totalFloor: floorScore, zoneName, results }) {
  const header =
    mode === 'daily'
      ? `ANILLION • DAILY ${dateKey}`
      : 'ANILLION • FREE CLIMB';
  const paddedFloor = String(floorScore).padStart(3, '0');
  const rows = results.map((res, idx) => {
    const badge = (res.rank && RANK_SHARE_BADGE[res.rank]) || '⬛ —';
    return `${idx + 1}. ${badge} +${res.points}F`;
  });
  return [header, `FL ${paddedFloor} • ${zoneName}`, '', ...rows].join('\n');
}

function renderSummary(summary) {
  currentSummary = summary;
  state = 'GAME_OVER';
  updateScoreHud(summary.totalFloor);
  renderRoundPips(summary.results.length, -1, summary.results);
  el.hudRound.textContent = summary.mode === 'daily' ? 'DAILY DONE' : 'FINISH';
  el.summaryModeMeta.textContent =
    summary.mode === 'daily'
      ? `DAILY • ${summary.dateKey}`
      : 'FREE CLIMB';

  el.summaryTotalFloor.textContent = `FL ${String(summary.totalFloor).padStart(3, '0')}`;
  el.summaryZone.textContent = summary.zoneName;
  el.copyShareBtn.textContent = 'COPY SHARE CARD';
  el.playAgainBtn.textContent = summary.mode === 'daily' ? 'PLAY FREE CLIMB' : 'PLAY AGAIN';

  el.summaryRows.textContent = '';
  summary.results.forEach((res, idx) => {
    const row = document.createElement('div');
    row.className = 'summary-row';

    const left = document.createElement('div');
    left.className = 'summary-row-left';

    const promptEl = document.createElement('div');
    promptEl.className = 'summary-row-prompt';
    promptEl.textContent = `${idx + 1}. ${res.prompt}`;

    const answerEl = document.createElement('div');
    answerEl.className = 'summary-row-answer';
    if (res.answer) {
      answerEl.textContent = res.answer;
    } else {
      const missedSpan = document.createElement('span');
      missedSpan.className = 'summary-row-missed';
      missedSpan.textContent = 'MISSED';
      answerEl.appendChild(missedSpan);
    }

    left.appendChild(promptEl);
    left.appendChild(answerEl);

    const right = document.createElement('div');
    right.className = 'summary-row-right';

    const dot = document.createElement('span');
    dot.className = 'rank-dot';
    dot.style.background = res.rank ? RANKS[res.rank].color : '#64748b';
    dot.textContent = res.rank || '—';

    const pts = document.createElement('span');
    pts.className = 'summary-pts';
    pts.textContent = `+${res.points}F`;

    right.appendChild(dot);
    right.appendChild(pts);

    row.appendChild(left);
    row.appendChild(right);
    el.summaryRows.appendChild(row);
  });

  switchView('SUMMARY');
}

function enterGameOver() {
  AUDIO_SYNTH.fanfare();
  const finalZone = CANVAS_RENDERER.getZoneForFloor(totalFloor);
  const summary = {
    mode: runMode,
    dateKey: runDateKey,
    totalFloor,
    zoneName: finalZone.name,
    results: runResults.slice()
  };

  if (runMode === 'daily') {
    saveDailyRun(runDateKey, summary);
    refreshTitleUi();
  }

  renderSummary(summary);
}

function openSavedDailySummary() {
  const dateKey = getUtcDateKey();
  const saved = loadDailyRun(dateKey);
  if (!saved) {
    refreshTitleUi();
    return;
  }
  AUDIO_SYNTH.click();
  renderSummary({
    mode: 'daily',
    dateKey: saved.dateKey || dateKey,
    totalFloor: saved.totalFloor || 0,
    zoneName: saved.zoneName || CANVAS_RENDERER.getZoneForFloor(saved.totalFloor || 0).name,
    results: Array.isArray(saved.results) ? saved.results : []
  });
}

async function handleCopyShareCard() {
  if (!currentSummary) return;
  const text = formatShareCard(currentSummary);

  let copied = false;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = false;
    }
  }

  if (!copied) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    document.body.removeChild(textarea);
  }

  AUDIO_SYNTH.click();
  el.copyShareBtn.textContent = copied ? 'COPIED TO CLIPBOARD!' : 'COPY FAILED';
  if (copyResetTimer) clearTimeout(copyResetTimer);
  copyResetTimer = setTimeout(() => {
    el.copyShareBtn.textContent = 'COPY SHARE CARD';
  }, 2000);
}

function returnToTitle() {
  AUDIO_SYNTH.click();
  clearPhaseTimer();
  hideRankPopup();
  hideFuzzyConfirm();
  state = 'TITLE';
  updateScoreHud(0);
  if (el.roundPips) el.roundPips.textContent = '';
  el.hudRound.textContent = promptPool.length > 0 ? 'READY' : 'LOADING';
  refreshTitleUi();
  switchView('TITLE');
}

export function setPrompts(prompts) {
  promptPool = Array.isArray(prompts) ? prompts : [];
  refreshTitleUi();
}

export function bindEvents() {
  cacheDom();
  if (eventsBound) return;
  eventsBound = true;

  el.modeDailyBtn.addEventListener('click', () => selectMode('daily'));
  el.modeFreeBtn.addEventListener('click', () => selectMode('free'));
  el.startBtn.addEventListener('click', () => startNewRun());
  el.viewDailySummaryBtn.addEventListener('click', openSavedDailySummary);
  el.switchToFreeBtn.addEventListener('click', () => startNewRun('free'));
  el.playAgainBtn.addEventListener('click', () => startNewRun('free'));
  el.backToTitleBtn.addEventListener('click', returnToTitle);
  el.copyShareBtn.addEventListener('click', handleCopyShareCard);
  el.fuzzyYesBtn.addEventListener('click', confirmFuzzyMatch);
  el.fuzzyNoBtn.addEventListener('click', () => cancelFuzzyConfirm(true));
  el.answerInput.addEventListener('input', () => {
    if (state === 'CONFIRM_FUZZY') cancelFuzzyConfirm(false);
  });
  document.addEventListener('keydown', (e) => {
    if (state !== 'CONFIRM_FUZZY') return;
    if (e.key === 'Enter') {
      e.preventDefault();
      confirmFuzzyMatch();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelFuzzyConfirm(true);
    }
  });
  el.answerForm.addEventListener('submit', handleGuessSubmit);
  el.audioToggleBtn.addEventListener('click', () => {
    const on = AUDIO_SYNTH.toggle();
    el.audioToggleBtn.textContent = on ? 'SFX: ON' : 'SFX: OFF';
  });

  refreshTitleUi();
}

if (typeof window !== 'undefined') {
  window.ANIME_TOWER_DEBUG = {
    ...(window.ANIME_TOWER_DEBUG || {}),
    getMissedGuesses
  };
}

export const STATE_MACHINE = {
  setPrompts,
  bindEvents
};
