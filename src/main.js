/* =========================================================================
   MAIN ENTRY POINT: Load Dataset & Bootstrap Game Modules
   ========================================================================= */
import { CANVAS_RENDERER } from './renderer/towerCanvas.js';
import { STATE_MACHINE } from './game/stateMachine.js';

const PROMPTS_URL = './data/prompts.json';

async function loadPrompts() {
  const response = await fetch(PROMPTS_URL);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while loading ${PROMPTS_URL}`);
  }
  const payload = await response.json();
  if (!payload || !Array.isArray(payload.prompts) || payload.prompts.length === 0) {
    throw new Error('Dataset contains no valid prompts.');
  }
  return payload.prompts;
}

async function bootstrap() {
  const startBtn = document.getElementById('startBtn');
  const hudRound = document.getElementById('hudRound');
  const loadError = document.getElementById('loadError');

  STATE_MACHINE.bindEvents();
  CANVAS_RENDERER.startLoop();

  try {
    const prompts = await loadPrompts();
    STATE_MACHINE.setPrompts(prompts);
    if (hudRound) hudRound.textContent = 'READY';
  } catch (err) {
    console.error('Failed to initialize Anime Tower dataset:', err);
    if (hudRound) hudRound.textContent = 'ERROR';
    if (startBtn) {
      startBtn.disabled = true;
      startBtn.textContent = 'UNAVAILABLE';
    }
    if (loadError) {
      loadError.hidden = false;
      const hint =
        window.location.protocol === 'file:'
          ? ' Serve this folder via a local HTTP server (e.g. "python -m http.server").'
          : '';
      loadError.textContent = `Failed to load anime prompts (${err.message}).${hint}`;
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
