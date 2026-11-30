# ANIME TOWER — Technical Implementation Plan (Phase 2)

## 1. Objective
Refactor the single-file prototype (`prototype.html`) into a modular, maintainable vanilla ES6 web application powered by real anime data fetched from the AniList GraphQL API, fuzzy typo tolerance, and a deterministic daily challenge mode.

## 2. Target Directory Structure
```text
anime-tower/
├── index.html                  # Clean semantic HTML shell + Google Fonts
├── styles/
│   └── main.css                # Extracted 16-bit CSS theme (fix `*` universal reset)
├── src/
│   ├── main.js                 # Entry point & event bootstrapping
│   ├── audio/
│   │   └── synth.js            # Web Audio API 16-bit SFX synthesizer
│   ├── engine/
│   │   ├── matcher.js          # Normalization + Levenshtein fuzzy matching
│   │   └── dailySeed.js        # Deterministic UTC YYYY-MM-DD PRNG for daily 7 prompts
│   ├── renderer/
│   │   └── towerCanvas.js      # 16-bit low-res pixel grid tower & adventurer renderer
│   └── game/
│       └── stateMachine.js     # Round lifecycle (READ_BUFFER -> COUNTDOWN -> CLIMB -> SUMMARY)
├── data/
│   └── prompts.json            # Generated dataset from AniList GraphQL scraper
├── scripts/
│   └── fetch_anilist.py        # Offline Python pipeline to build data/prompts.json
└── PLAN.md