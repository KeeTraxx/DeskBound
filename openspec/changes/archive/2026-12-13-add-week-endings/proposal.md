# Proposal

## Why

The week already funnels every run into the `ending` scene on Friday night, but
that scene is empty and nothing records what the player did along the way. The
design promise — "no failure state, only a Friday with more or fewer things
crossed off" (DESIGN.md §4) — needs the game to actually remember the week and
read it back.

## What Changes

- Track, per enemy, how often the player **won** against it, **fled** from it,
  and **lost** to it, plus week totals for each outcome. Counters are global
  variables named `<slug>_won`, `<slug>_fled`, `<slug>_lost` and
  `total_won`, `total_fled`, `total_lost`. Enemies with `can_flee: false` get no
  `_fled` counter.
- `tools/gen_enemies.py` takes ownership of those counter variables in
  `project/variables.gbsres`: it adds missing ones and removes stale ones when an
  enemy is renamed or deleted, touching only variables matching the counter
  naming pattern. This reverses the tool's current rule that it never edits the
  variable list.
- Losses are attributed to the enemy via a new per-enemy `lost` phase, run
  before the `player_fainted` hook.
- **BREAKING** (data format): the `win_flag` enemy key is removed, as are the
  `story_flag_coffee`, `story_flag_printer`, `story_flag_boss` and the unused
  `loss_count` variables. A "unique battle" check becomes `<slug>_won >= 1`.
- New `endings.yaml` describes a report-card ending: always-shown **recap**
  lines, optional per-enemy **remarks**, and one **verdict** chosen by first
  match with a mandatory fallback. Conditions are `<var> <op> <number|var>`,
  a list meaning AND, validated against real variable names at generation time.
- The generator compiles `endings.yaml` into an `EndingScript` custom script,
  bound by hand in the `ending` scene's On Init (same pattern as `BattleScript`).
- The ending ends in a terminal state, so a finished week cannot loop back into
  itself via the title screen.

### Out of scope

Found during exploration, they affect how meaningful the counts are but are
tracked separately:

- Office random encounter rolls `enemy_id = 10 + rnd(4)` — id 13 does not exist.
- Street encounter rolls `rnd(4)`, so Construction (id 4) never appears.
- Enemies with ids 20–53 have no way to be encountered.
- Final verdict wording and thresholds — a writing pass once a typical week's
  fight count is known. This change ships a placeholder set.

## Capabilities

### New Capabilities

- `encounter-counters`: per-enemy and total counts of battle outcomes (won,
  fled, lost), how they are incremented, and how their variables are managed.
- `week-ending`: the Friday-night report card — recap, remarks, verdict
  selection, its authoring format, and the terminal state after it.

### Modified Capabilities

_None — no specs exist yet._

## Impact

- `tools/gen_enemies.py` — counter increments in generated enemy scripts, new
  `lost` phase, variable-list management, `endings.yaml` compilation, simulator
  support for any new events.
- `enemies.yaml` — drop `win_flag` from Coffee Machine, The Printer, The Meeting.
- `project/variables.gbsres` — ~85 counter variables added; four legacy
  variables removed.
- `project/scripts/` — regenerated `battle_*` / `battlescript`; new
  `endingscript.gbsres`.
- `project/scenes/ending/scene.gbsres` — bind `EndingScript` (GUI).
- New `endings.yaml`; README and DESIGN.md updates (§5.2 variables, §4 ending).
- Risk: global variable count rises from 30 to ~115; the GB Studio limit must
  be verified with a real ROM build.
