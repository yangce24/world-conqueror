# World Conqueror — Agent Guide

## Project type
Pure vanilla JS (ES6+) HTML5 Canvas turn-based strategy game. No npm, no build step, no package.json, no TypeScript.

**IMPORTANT**: `README.md` is stale — references 7 units (actual: 10), 5 AI personalities (actual: 10), wrong city income & morale tier ranges. Trust `js/config.js` and this file over README.

## Run the game
- Open `index.html` directly in a browser, or serve with `python -m http.server 8000`
- Starts with a player-select modal (player / standard AI / advanced AI for red & blue sides)

## Critical: script load order
`index.html` `<head>`-end declares (and **must not be reordered**):
1. config.js  2. scenarios.js  3. utils.js  4. sound.js  5. map.js
6. unit.js  7. player.js  8. combat.js  9. ai.js  10. ai-advanced.js
11. ui.js  12. visual-effects.js  13. chronicle-ai.js  14. game.js  15. main.js

**WARNING**: Entry paths use **three different load orders** — adding inter-module dependencies or top-level side effects that assume a specific init order may break one of them:
- `index.html`: config → scenarios → utils → sound → map → unit → player → combat → ai → ai-advanced → ui → visual-effects → chronicle-ai → game → main
- `benchmark.html`: config → utils → sound → unit → combat → map → player → ai → ai-advanced → chronicle-ai → game → ui → bench (visual-effects.js & scenarios.js **omitted**)
- `test.js` / `run_test.js`: config → utils → sound → unit → map → player → combat → visual-effects → chronicle-ai → ui → game → ai → ai-advanced

## Entry points
- `main.js` → `new Game(playerConfig)` → `requestAnimationFrame` game loop
- `window.game` exposed globally for console debugging
- `js/bench.js` + `benchmark.html`: headless 200-turn benchmark with dual advanced AI
- `node test.js`: smoke-tests by evaling concatenated source in Node with DOM mocks
- `node run_test.js`: generates `test_run3.js` with DOM mocks (run `node test_run3.js` to execute)

## Architecturally notable
- `Game` class (`js/game.js`) — central orchestrator, owns map, players, AI, combat, UI, VFX
- `Game` constructor accepts `{ red, blue }` where each value is `'player'`, `'ai'`, or `'advanced-ai'`
- Spectator mode auto-enabled when both sides are AI; speed keys 1–5, Space to pause
- Two AI systems: `AIPlayer` (`js/ai.js`) and `AdvancedAI` (`js/ai-advanced.js`, ~8200 lines)
- AdvancedAI personality system (`CONFIG.AI_PERSONALITIES`): **10** distinct build strategies randomly assigned per game, governing talent upgrade paths, timing, recruitment biases, world-event stance, and commando usage weight
- Hex grid: axial coordinates (q, r) via `Utils` in `js/utils.js`; `GameMap` in `js/map.js`
- All tuning constants in `js/config.js` (unit stats, costs, income, capture, AI params)
- Chinese-language design docs: `AI观战模式说明.md`, `AI系统设计文档.md`

## Campaign / scenario mode
- `js/scenarios.js` — defines `SCENARIOS[]` array with pre-configured battles
- Scenario format: `{ id, name, map: { cols, rows, fixedTiles }, players: { red, blue } }`
- Fixed tiles use grid coordinates `{ col, row, terrain, cityType, owner, baseOwner }` — auto-converted to axial (q, r) in `GameMap.generateFromScenario()`
- Starting units use `{ type, col, row, veteran }` — placed via `Game.placeUnits()`
- Scenario selection UI in the player-select modal (dropdown populated in `main.js`)
- `Game` constructor takes optional second param `scenarioConfig` — when set, calls `generateFromScenario` instead of random generation
- `doRestart(playerConfig, scenarioConfig)` supports restarting into scenarios
- Benchmarks/tests do NOT load scenarios.js — only `index.html`

## Victory condition
Base occupation only — two trigger paths:
1. **Infantry/Commando capture progress** completes on enemy base (`CAPTURE.BASE_DURABILITY=20`, `CAPTURE.INFANTRY_CAPTURE_RATE=5` per infantry or commando per turn, so 4 actions to capture) — handled inside `processCaptureProgress()` during `endTurn()`
2. **Any unit** of the opposing player standing on an enemy base tile after combat — checked via `checkVictory()` called after combat resolves
Capturing cities (non-base) does NOT end the game.

## Unit types (14 total: 10 land/air + 4 naval)
| Unit | Cost | Atk | Def | Mov | HP | Range | Special |
|------|------|-----|-----|-----|----|-------|---------|
| INFANTRY | 150 | 6 | 4 | 3 | 11 | 1 | Captures cities; forest +30% atk |
| TANK | 600 | 12 | 9 | 3 | 16 | 1 | Plains +20% atk |
| HEAVY_TANK | 900 | 15 | 11 | 2 | 20 | 1 | killRefund: +1 move on kill |
| ARTILLERY | 500 | 13 | 3 | 2 | 9 | 2 | bonusVs TANK/HEAVY_TANK +60%; attack costs 2 move |
| LIGHT_ARTILLERY | 600 | 11 | 2 | 3 | 8 | 2 | shootAndScoot: +1 move after attacking; attack costs 2 move |
| HOWITZER | 800 | 15 | 2 | 2 | 8 | 3 | minRange 2 (can't attack adjacent); howitzerSplash: 40% dmg to 6 neighbors on hit; attack costs 2 move |
| FIGHTER | 800 | 16 | 6 | 5 | 12 | 1 | Flying (crosses water/mountains) |
| BOMBER | 1200 | 18 | 4 | 4 | 14 | 2 | areaAttack (splash to adjacent); flying; attack costs 2 move |
| COMMANDO | 400 | 8 | 4 | 4 | 9 | 1 | Stealth: hides when idle, 2× damage from stealth, 80% dmg reduction while hidden; can capture cities; forest +30% atk |
| SUPPLY_TRUCK | 750 | 4 | 13 | 3 | 25 | 1 | Pure support unit; highest def/HP, lowest atk; no combat specials |
| **DESTROYER** | **1000** | **18** | **12** | **2** | **22** | **1** | Naval (water only); stronger than heavy tank; no specials |
| **CRUISER** | **1400** | **22** | **15** | **2** | **28** | **1** | Naval; all-rounder; no specials |
| **BATTLESHIP** | **2000** | **28** | **18** | **2** | **36** | **2** | Naval; most powerful; attack costs 2 MP |
| **CARRIER** | **1700** | **20** | **13** | **2** | **30** | **3** | Naval; longest range; cannot counter-attack |

- Unit stacking limited to 3 per tile (enforced in `player.js`, `map.js`, and AI code)

## Commando stealth system
- Each turn start: `processCommandoStealth()` toggles stealth per unit
- Hidden if unit didn't attack or occupy last turn; exposed if it attacked or helped capture
- AI code treats hidden commandos as invisible for threat assessment

## Terrain defense
Base +120%, mountain +80%, forest +30%, city (non-base) +40%. Terrain income is randomized per tile at map init (ranges in `CONFIG.INCOME.TERRAIN`).

## Special city types & income
From `CONFIG.CITY_CONFIG`: normal (200), industrial (90, can recruit tanks + howitzer), airport (90, can recruit aircraft), base (260, can recruit all 10 types), missile (50, damages all enemies 2 HP/turn), supply (50, heals all friendlies 4 HP/turn), metropolis (500), port (150, can recruit land + all 4 naval types).

## Veterans, generals & talents
- Veterans: +20% attack/defense per level (max 3), XP thresholds [0, 30, 70, 120]
- Generals: cost 1200 gold (increases 1.35x each death), 1.5x stats, aura (+15% atk/def to allies within 2 tiles), 18% max-HP regen per turn
- Talents: per-player upgrade tree (armor, artillery, infantry, aviation, economy, speech) — 3 levels each, costs in `CONFIG.TALENTS`; effects applied to owned units in `player.js:recruitUnit()` and `player.js:applyTalentToUnit()`. Aviation Lv3: air units take -50% damage from ground attacks + 1MP. Infantry Lv1: territory defense +30% (applied in `combat.js`, NOT via unit props). Artillery Lv3: range bonus modifies `unit.stats.range` directly. Artillery talents apply to ARTILLERY, LIGHT_ARTILLERY, **and** HOWITZER.

## Talent implementation notes
- Armor Lv3 `_talentIgnoreTerrain` allows tanks through any non-water tile (`map.js:isPassable()`)
- Infantry Lv1 territory defense checked dynamically in `combat.js:executeCombat()`, not stored on unit
- Economy Lv3 kill refund applied in `game.js:applyKillRefund()` at both attacker-kill and counter-kill paths
- Splash kills don't get kill refund (by design — splash is bonus damage)
- **When adding talents**: effects that modify `stats` properties should be applied directly to `unit.stats` (like artillery range) so all consumers (AI, combat, UI) pick it up automatically. Effects scoped to combat-only should be applied in `unit.js:attack()`, then mirrored in `ai-advanced.js:CombatCalculator.predictCombat()`.

## Morale system
- Each player has a `morale` value (-200 to 200) that gives tiered atk/def/income modifiers (`CONFIG.MORALE.TIERS`)
- Morale changes from kills, losses, territory captures, passive events, momentum (`game.js` + `player.js`)
- Vengeance mechanic: losing a general gives +25% attack bonus for 3 turns (`CONFIG.MORALE.VENGEANCE_*`)
- Speech Lv1: kill morale bonus +30% (`CONFIG.TALENTS.speech.levels[0].moraleKillBonus`). Speech Lv2: enemy negative morale changes amplified +30% (`enemyMoraleAmp`). Speech Lv3: morale floor -60, negative morale change halved.
- **Rubber-band mechanic**: When a player's power ratio vs enemy crosses thresholds (`CONFIG.MORALE.RUBBER_BAND`), morale gain/loss multipliers change (`_rubberGainMult`/`_rubberLossMult` in `player.js`)

## World Support / International system
- Each player has a `worldSupport` value (-100 to 100) tracked in `player.js`, displayed in the command bar
- High support (≥60): +5% atk/def bonus to all units. Low support (≤-60): -8% atk/def penalty. Applied as `_worldSupportAtkMod` / `_worldSupportDefMod` in `player.js:receiveInternationalAid()`
- International aid: positive support grants gold each turn (baseline + difference over enemy), capped at 2500/turn. Negative support grants nothing.
- Support naturally decays toward 0 by 1/turn when |support| > 50 (`INTERNATIONAL_SUPPORT.DECAY_RATE`)
- **Random world events** (`checkAndProcessWorldEvents()` in `game.js`): 25% chance/turn with 3-turn cooldown (starts turn 3). Bilateral events with 2-option choices that affect support, morale, gold, income blocking/multiplying, and sometimes unit costs. AI chooses via personality's `worldEventBias` (how much they value international legitimacy)
- World events can temporarily block income (`_incomeBlocked`) or multiply it (`_incomeMult`)
- **When adding combat-affecting systems**: mirror world support attack/defense modifiers in `ai-advanced.js:CombatCalculator.predictCombat()` so AI predictions match actual combat

## Weather system
- Random weather (`CONFIG.WEATHER`) switches every 1–3 turns (25% chance/turn) with weighted selection
- 4 types: clear (60), rain (18), storm (9), fog (9)
- Effects applied to **all** units on both sides via `_weatherAtkMod`, `_weatherDefMod`, `_weatherMoveMod`, `_weatherRangeCap` props
  - Rain: -10% atk, ground units -1 move
  - Storm: -20% atk, +10% def, ground -1 move, air units grounded (-99 move)
  - Fog: -15% atk, +5% def, air -1 move, **all units capped at range 1** (HOWITZER cannot attack at all since minRange=2 > rangeCap=1)
- Weather props set in `game.js:applyWeatherEffects()` → applied on recruit in `player.js:recruitUnit()`, checked in `combat.js`, `unit.js`, `game.js`, and mirrored in `ai-advanced.js:CombatCalculator`
- Has visual particle effects (`WeatherVFXManager` in `game.js`) and procedural ambient sound (`sound.js:setWeatherAmbience()`)
- **When adding combat-affecting systems**: mirror weather/supply modifiers in `ai-advanced.js:CombatCalculator.predictCombat()` so AI predictions match actual combat

## Supply line system
- Units far from friendly cities suffer combat penalties (`CONFIG.SUPPLY`)
- 3 tiers based on distance to nearest friendly city: SUPPLIED (≤3 tiles, no penalty), STRETCHED (4-5 tiles, -15% atk/-10% def), CUT_OFF (≥6 tiles, -30% atk/-25% def, 2 HP decay)
- Computed per-unit in `player.js` via BFS from friendly cities; `_supplyAtkMod` / `_supplyDefMod` stored on unit; HP decay (2 HP/turn for CUT_OFF) kills units that reach 0 HP
- Mirrored in `ai-advanced.js:CombatCalculator` for accurate predictions

## Strategic facility effects
- Missile bases (`cityType === 'missile'`): each turn, damages all enemy units by `STRATEGIC_CENTER.MISSILE_DAMAGE` (2 HP)
- Supply centers (`cityType === 'supply'`): each turn, heals all friendly units by `STRATEGIC_CENTER.SUPPLY_HEAL` (4 HP)
- Applied via `processStrategicFacilities()` in `game.js` during `endTurn()`

## Map balance
On map init, `CONFIG.BALANCE` auto-adjusts city types and terrain income to prevent excessive starting resource disparity between red/blue half-fields.

## Key conventions & quirks
- **Globals everywhere** — all classes (`CONFIG`, `Utils`, `Unit`, `Player`, `CombatSystem`, `GameMap`, `Game`, etc.) are global scope
- `Unit.vfxLockedUntil` — timestamp (ms) that prevents AI from dispatching a unit during animations; cleared after AI actions complete
- No CI, no lint/format config; single git commit history
- Ad-hoc patching scripts (`fix3.js`, `add_fx.js`, `replace.js`) read and rewrite source files in-place via `fs.readFileSync` / `fs.writeFileSync`
- Stray root files (`const cities = []`, `fs.readFileSync`, `code.replace`, `utf-8`) are patching-script leftovers — ignore them
- `styles/main.css` is the only CSS file
- All sound effects are procedurally generated via Web Audio API (in `js/sound.js`); there are no audio files for sound effects. Background music files exist in `audio/music/`.
- AdvancedAI difficulty is hardcoded to `'hard'` in `setupAI()` (`js/game.js`)
- Canvas uses HiDPI scaling (`devicePixelRatio`); set `ctx.scale(dpr, dpr)` before any draw calls
- `window.game.loadScenario('scenarioId')` — console helper to hot-reload a scenario mid-game (`game.js:4480`)

## Loan / war bond system
- `CONFIG.LOAN`: once-per-game loan with 5-turn repayment, interest scaled by income gap (22% advantage → 3% collapse)
- Economy Lv3 makes loans interest-free; talent discounts are additive (`CONFIG.LOAN.TALENT_INTEREST_DISCOUNT`)
- Loan sets morale to 60 then decays 12/turn during repayment; auto-repaid in `player.repayLoan()` called during `endTurn()` before income collection
- AI uses loans via `AdvancedAI.shouldTakeLoan()` / `takeLoan()`

## Naval / sea combat mode
- `Game` constructor 3rd param `gameMode`: `null` (standard continent) or `'naval'` (sea/islands)
- Naval map: 36×24 (`CONFIG.NAVAL_MAP_COLS`/`NAVAL_MAP_ROWS`), algorithmically generated with procedurally-placed islands by `GameMap.generateNavalMap()` (`map.js`)
- **Port city** (`cityType: 'port'`): income 150, spawns on coastal tiles; naval units recruited from port are placed on adjacent water
- **Transport ability** (not a unit): Navy talent Lv1 unlocks `unit._canEnterWater = true` for all land units. Land→water move consumes ALL remaining MP (1 tile/turn); same for water→water
- **Water stacking**: max 1 naval unit per water tile; air & land (with transport) stack freely (3-unit limit). Combat-wise: land unit on water attacks per normal stats, no terrain defense bonus
- Navy talent: Lv1 = unlock transport + naval atk +15%; Lv2 = naval def +20%; Lv3 = naval immune to supply penalties
- Naval weather: rain/storm affect atk/def only (no move penalty for water units). Fog: range cap 1 applies to all including naval. Land units on water follow naval weather rules
- CARRIER cannot counter-attack (mirrored in `unit.js:attack()` and `ai-advanced.js:CombatCalculator.predictCombat()`)
- BATTLESHIP attacks cost 2 MP (like artillery/bomber)
- Naval morale events: KILL_DESTROYER +4, LOSE_CRUISER -6, etc. (see `CONFIG.MORALE.EVENTS`)
- Naval sprites: `assets/cropped_units/destroyer.png`, `cruiser.png`, `battle ship.png`, `aircraft carrier.png`; port icon: `assets/city_icons/port.png`
- AI water pathfinding: three `terrain === 'water'` guards in `ai-advanced.js` updated to whitelist naval types + `_canEnterWater`

## Victory chronicle
- Post-game screen renders war history: phase tags, timeline events, 5 switchable charts (power/economy/military/morale/worldSupport), AI narrative, AI post-war analysis, stats table
- Chronicle data collected throughout game via `game.chronicle`; rendered in `renderVictoryScreen()` / `drawChroniclePhaseChart()`
- AI narrative: `chronicle-ai.js` calls Zhipu GLM-4-Flash API (`CONFIG.ZHIPU_API_KEY`) to generate vivid war narrative and analysis; falls back to template if key not configured or API fails
- If modifying victory conditions or end-turn flow, ensure chronicle data collection is preserved

## Testing / benchmarking
- `node test.js` — basic smoke test (creates Game, calls endTurn, waits 1s)
- `node run_test.js` — generates `test_run3.js` with DOM mocks (run `node test_run3.js` to execute)
- `test_run3.js` is auto-generated — do not edit manually
- Browser benchmark: open `benchmark.html`, click "开始基准" — 200 headless turns with dual advanced AI
- No test framework, no assertions — tests succeed if they don't throw
