/* =========================================================================
   MATCHER: Input Normalization & Levenshtein Fuzzy Matching
   ========================================================================= */

/**
 * Normalizes user input or answer titles:
 * - Decomposes and strips diacritics (e.g. Nausicaä -> nausicaa)
 * - Converts to lowercase
 * - Replaces '&' with 'and'
 * - Strips apostrophes/backticks and punctuation, collapsing whitespace
 */
export function normalize(str) {
  if (!str) return '';
  return str
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’‘`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Removes standalone "the" articles from an already-normalized string
 * so titles match with or without optional "the".
 */
export function stripOptionalArticles(normalizedStr) {
  if (!normalizedStr) return '';
  return normalizedStr
    .replace(/\bthe\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes the Levenshtein edit distance between two strings using O(min(m, n)) space.
 */
export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  // Ensure `short` is the shorter string for minimal row allocation
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const m = short.length;
  const n = long.length;

  let prev = new Array(m + 1);
  let curr = new Array(m + 1);

  for (let i = 0; i <= m; i++) {
    prev[i] = i;
  }

  for (let j = 1; j <= n; j++) {
    curr[0] = j;
    const chLong = long.charCodeAt(j - 1);

    for (let i = 1; i <= m; i++) {
      const cost = short.charCodeAt(i - 1) === chLong ? 0 : 1;
      const deletion = prev[i] + 1;
      const insertion = curr[i - 1] + 1;
      const substitution = prev[i - 1] + cost;
      curr[i] = Math.min(deletion, insertion, substitution);
    }

    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[m];
}

/**
 * Returns the maximum allowed Levenshtein edit distance for a candidate pair.
 * Very short tokens (<= 3 chars) require an exact match to prevent false positives.
 */
function getMaxEditDistance(maxLen) {
  if (maxLen <= 3) return 0;
  if (maxLen <= 5) return 1;
  if (maxLen <= 10) return 2;
  return Math.min(3, Math.floor(maxLen / 5));
}

function getNormalizedCandidates(entry) {
  const candidates = [];
  const canon = normalize(entry.canonical);
  if (canon) candidates.push(canon);
  if (Array.isArray(entry.aliases)) {
    for (const alias of entry.aliases) {
      const norm = normalize(alias);
      if (norm) candidates.push(norm);
    }
  }
  return candidates;
}

/**
 * Checks a raw guess against a prompt's canonical names & aliases.
 * Prioritizes exact normalized matches (including optional-"the" equivalence),
 * then falls back to Levenshtein fuzzy matching.
 * Returns `{ entry, matchType: 'exact' | 'fuzzy' }` or `null`.
 */
export function findMatch(promptObj, rawInput) {
  const cleaned = normalize(rawInput);
  if (!cleaned || !promptObj || !Array.isArray(promptObj.answers)) return null;

  const cleanedNoThe = stripOptionalArticles(cleaned);
  const entryCandidates = promptObj.answers.map((entry) => ({
    entry,
    candidates: getNormalizedCandidates(entry)
  }));

  // Pass 1: Exact normalized match (with optional "the" stripped)
  for (const { entry, candidates } of entryCandidates) {
    for (const candidate of candidates) {
      if (
        candidate === cleaned ||
        (cleanedNoThe && stripOptionalArticles(candidate) === cleanedNoThe)
      ) {
        return { entry, matchType: 'exact' };
      }
    }
  }

  // Pass 2: Fuzzy Levenshtein match (gated to >= 4 characters)
  if (cleaned.length < 4) return null;

  let bestEntry = null;
  let bestDist = Infinity;
  let bestLenDiff = Infinity;

  for (const { entry, candidates } of entryCandidates) {
    for (const candidate of candidates) {
      if (candidate.length < 4) continue;

      const lenDiff = Math.abs(cleaned.length - candidate.length);
      const maxDist = getMaxEditDistance(Math.max(cleaned.length, candidate.length));
      if (lenDiff > maxDist) continue;

      const dist = levenshtein(cleaned, candidate);
      if (dist <= maxDist) {
        if (dist < bestDist || (dist === bestDist && lenDiff < bestLenDiff)) {
          bestEntry = entry;
          bestDist = dist;
          bestLenDiff = lenDiff;
          if (bestDist === 1 && bestLenDiff === 0) {
            return { entry: bestEntry, matchType: 'fuzzy' };
          }
        }
      }
    }
  }

  return bestEntry ? { entry: bestEntry, matchType: 'fuzzy' } : null;
}

export const MATCHER = {
  normalize,
  stripOptionalArticles,
  levenshtein,
  findMatch
};
