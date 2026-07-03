# World Conqueror — 世界征服者

> A hex-grid turn-based strategy wargame built with vanilla HTML5 Canvas. No frameworks, no build step — just open `index.html` and play.

<p align="center">
  <img src="kursk.png" alt="Kursk Campaign" width="49%" />
  <img src="normandy.png" alt="Normandy Campaign" width="49%" />
</p>

---

## Quick Start

```
Open index.html in a browser  —or—  python -m http.server 8000
```

At the start screen, choose who controls each side:

| Option | Description |
|--------|-------------|
| **Player** | You command all units manually |
| **AI** | Rule-based tactical AI |
| **Advanced AI** | Beam search + influence maps + personality system |

When both sides are AI-controlled, **spectator mode** activates automatically — use keys `1`–`5` for speed and `Space` to pause.

---

## Features

### 14 Unit Types — Land, Air & Naval

Build a combined-arms force across infantry, armor, artillery, air power, special forces, and a full naval line.

| Unit | Cost | Atk | Def | Mov | HP | Rng | Special |
|------|------|-----|-----|-----|----|-----|---------|
| Infantry | $150 | 6 | 4 | 3 | 11 | 1 | Captures cities; +30% atk in forest |
| Commando | $400 | 8 | 4 | 4 | 9 | 1 | Stealth: 2× ambush dmg, 80% dmg reduction while hidden |
| Tank | $600 | 12 | 9 | 3 | 16 | 1 | +20% atk on plains |
| Heavy Tank | $900 | 15 | 11 | 2 | 20 | 1 | +1 move on kill |
| Artillery | $500 | 13 | 3 | 2 | 9 | 2 | +60% dmg vs armor; costs 2 MP to attack |
| Light Artillery| $600 | 11 | 2 | 3 | 8 | 2 | Shoot & scoot: +1 move after attacking |
| Howitzer | $800 | 15 | 2 | 2 | 8 | 3 | Min range 2; 40% splash to 6 neighbors |
| Fighter | $800 | 16 | 6 | 5 | 12 | 1 | Flying (crosses water & mountains) |
| Bomber | $1200 | 18 | 4 | 4 | 14 | 2 | Splash damage to adjacent enemies |
| Supply Truck | $750 | 4 | 13 | 3 | 25 | 1 | Highest HP/def; heals adjacent allies 6 HP/turn |
| Destroyer | $1000 | 18 | 12 | 2 | 22 | 1 | Naval — water only |
| Cruiser | $1400 | 22 | 15 | 2 | 28 | 1 | Naval — all-rounder |
| Battleship | $2000 | 28 | 18 | 2 | 36 | 2 | Naval — 2-tile range; costs 2 MP to attack |
| Carrier | $1700 | 20 | 13 | 2 | 30 | 3 | Naval — 3-tile range; cannot counter-attack |

- Max **3 units per tile**
- Range 2+ attacks are not counter-attacked
- Howitzer cannot target adjacent tiles (min range 2)

### 8 City Types + Strategic Facilities

| City | Income | Can Recruit |
|------|--------|-------------|
| **Base** 🏰 | $260 | All 10 land/air types |
| **Metropolis** ★ | $500 | Infantry, artillery, howitzer |
| **Industrial** 🏭 | $90 | + Tanks & howitzer |
| **Airport** ✈️ | $90 | + Fighters & bombers |
| **Port** ⚓ | $150 | Land units + all 4 naval types |
| **Normal City** | $200 | Basic land units |
| **Missile Base** 🚀 | $50 | Deals **2 damage/turn to all enemy units** |
| **Supply Depot** 🏥 | $50 | Heals **4 HP/turn to all friendly units** |

### 7 Talent Trees — Specialize Your Doctrine

| Tree | Lv1 | Lv2 | Lv3 |
|------|-----|-----|-----|
| 🛡️ Armor | Tank/heavy +15% atk | +20% def | +1 move, ignore terrain |
| 🎯 Artillery | Bonus vs armor 60%→100% | +1 move | +1 range |
| 🪖 Infantry | Territory def +30% | Forest/mountain atk +25% | Cost 150→100, capture ×2 |
| ✈️ Aviation | Fighter +20% atk | Bomber splash 35%→55% | -50% ground dmg taken, +1 move |
| 💰 Economy | -10% recruit cost | City income +10% | Kill refund: 20% of unit cost |
| 🎤 Speech | Kill morale +30% | Enemy morale loss +30% | Morale floor -60 |
| ⚓ Navy | Unlock transport, naval +15% atk | +20% def | Immune to supply penalties |

### Deep Morale & World Support System

- **Morale** (−200 to +200): 5 tiers (Broken → Inspired), affects atk/def/income. Driven by kills, city captures, general deaths, vengeance mechanics, and rubber-band balancing.
- **World Support** (−100 to +100): International legitimacy. High support grants gold aid and combat bonuses; low support triggers penalties. Random world events (disarmament conferences, oil embargoes, refugee crises) present bilateral dilemmas.

### Dynamic Environment

- **Weather**: Clear, rain, storm, fog — affects atk, def, movement, and visibility (fog caps range to 1).
- **Supply Lines**: Units far from friendly cities suffer combat penalties and HP decay.
- **Terrain**: Mountains (+80% def), forests (+30% def, infantry bonus), bases (+120% def), plains (tank bonus).

### Advanced AI — 10 Distinct Personalities

The advanced AI uses beam search over action trees, influence maps, and a task prioritization system. Each game randomly assigns one of **10 personalities** to each side:

| Personality | Strategy |
|-------------|----------|
| Armor Rush | Tank/heavy tank blitzkrieg |
| Air Blitz | Fighter + bomber dominance |
| Infantry Tide | Mass infantry + commando infiltration |
| Artillery Focus | Long-range firepower |
| Economy Empire | Invest early, overwhelm late |
| Commando Ops | Stealth infiltration & assassination |
| Diplomat | Soft power via world support |
| Guerrilla | Asymmetric mixed-unit warfare |
| Elite | Quality over quantity — talents first |
| Siege | Artillery + infantry methodical advance |

### Campaign Scenarios

Two historical battles come pre-built:
- **Kursk 1943** — The largest tank battle in history on the Eastern Front
- **Normandy 1944** — Allied invasion of occupied France

Each scenario features a hand-crafted map, fixed city placement, and pre-deployed forces.

### Victory Chronicle

After each game, a full war history is generated: phase tags, 5 switchable charts (power/economy/military/morale/world support), event timeline, statistical breakdown, and optional AI-generated narrative (via Zhipu GLM-4-Flash API).

---

## Controls

| Action | Input |
|--------|-------|
| Select tile/unit | Left click |
| Move unit | Click highlighted destination |
| Attack | Click enemy after moving, then confirm |
| Recruit / Upgrade talents | Right-side panel buttons |
| End turn | Top-right button |
| Spectator speed 1–5 | Keys `1` through `5` |
| Pause spectator | `Space` |

---

## Project Structure

```
├── index.html              # Entry point (loads all JS in dependency order)
├── styles/main.css         # Stylesheet
├── js/
│   ├── config.js           # All tuning constants (units, talents, AI, etc.)
│   ├── scenarios.js        # Campaign scenario definitions
│   ├── utils.js            # Hex-grid axial coordinates, BFS pathfinding
│   ├── sound.js            # Procedural audio via Web Audio API
│   ├── map.js              # Random map & naval map generation
│   ├── unit.js             # Unit class, combat, rendering
│   ├── player.js           # Player state, income, morale, talents
│   ├── combat.js           # Combat resolution
│   ├── ai.js               # Rule-based standard AI
│   ├── ai-advanced.js      # Advanced AI (~8200 lines)
│   ├── ui.js               # UI controller
│   ├── visual-effects.js   # Particle effects, weather VFX
│   ├── chronicle-ai.js     # Victory screen war history & AI narrative
│   ├── game.js             # Central Game orchestrator
│   └── main.js             # Bootstrap: player-select modal, entry point
├── assets/                 # Sprite images, city icons, terrain textures
├── audio/music/            # Background music (MP3)
├── kursk.png               # Screenshot
└── normandy.png            # Screenshot
```

---

## Tech

- **Pure ES6+ JavaScript** — no framework, no build step, no npm
- **HTML5 Canvas** — HiDPI rendering with `devicePixelRatio` scaling
- **Procedural audio** — all sound effects synthesized in real-time via Web Audio API
- **Axial hex coordinates** (q, r) — BFS shortest-path movement
- **DynamicsCompressor** — prevents audio clipping from overlapping effects
- Dark military-themed UI with parchment-style terrain textures

---

## License

MIT
