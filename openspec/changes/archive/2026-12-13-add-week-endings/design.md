# Design

## Context

See proposal.md for motivation. The relevant current state:

- **Battles come from YAML.** `tools/gen_enemies.py` compiles `enemies.yaml`
  into `BattleScript` (the turn loop) plus one `battle_<slug>` script per enemy.
  Each enemy script dispatches on a phase parameter
  (`setup / act / look / flee / move / defeat`). The tool can play the generated
  event tree back itself (`--simulate`), and it fails on any event it doesn't
  recognise.
- **Outcomes happen in different places.** A win runs the enemy's `defeat`
  phase (where `win_flag` is set today). A successful flee is a branch inside
  the enemy's `flee` phase that sets `battle_result = FLED`. A loss is handled
  generically in `BattleScript`: lose text, then the `player_fainted` hook
  (`Faint`), which switches scene and kills every running script, including
  everything after it.
- **Variables are read-only to the tool today.** `load_variables()` reads
  `project/variables.gbsres` by name, and the code comment says the tool "never
  edits the variable list". Variable ids are numeric strings (`"0"`–`"29"`).
  GB Studio scripts reference variables **by id**, and a script can use an id
  that has no named entry in `variables.gbsres`.
- **The week reaches the ending already.** `home` On Init sends
  `dayOfWeek >= 5` to the `ending` scene, which currently only binds START.
  Nothing anywhere resets variables, and there is no save data.

## Goals / Non-Goals

**Goals:**
- Counting stays automatic: adding an enemy remains a YAML-only change.
- The ending is authored the same way battles are: text and branching in YAML,
  checked at generation time, wrapped to the real font.
- Generation stays deterministic: the same inputs give the same ids and the
  same scripts.

**Non-Goals:**
- Making the out-of-scope enemies reachable, or fixing the encounter-roll bugs
  listed in the proposal.
- Writing the final verdict text and thresholds. A placeholder set ships here.
- A general-purpose expression language. Conditions are only comparisons
  combined with AND.

## Decisions

### D1. Increment in the enemy script, with a new `lost` phase

Win and flee increments go where the outcome already happens: the `defeat`
phase and the flee-success branch. A loss gets a new `PHASE_LOST` (value 7) in
every enemy script, called from `BattleScript` *after* the lose text and
*before* the `player_fainted` hook:

```
BattleScript resolution
  battle_result == WIN  -> enemy_phase(DEFEAT)   ... <slug>_won++,  total_won++
  battle_result == LOST -> say(lose)
                           enemy_phase(LOST)     ... <slug>_lost++, total_lost++
                           hook(player_fainted)  (may switch scene; nothing after runs)
enemy flee phase, success branch                 ... <slug>_fled++, total_fled++
```

*Alternative:* increment the loss in `BattleScript` with a dispatch on
`enemy_id`. Rejected: that adds a 29-way branch to the module that is already
the most bank-constrained, and it puts per-enemy knowledge back into the shared
loop, which is exactly what splitting into per-enemy modules was meant to avoid.

The total increments sit next to the per-enemy ones rather than being computed
later. Summing about 29 variables in a GB Studio expression would be unreadable
and slow, and the ending would need it in several places.

### D2. Counter naming

Counters are named `<slug>_won`, `<slug>_fled` (fleeable enemies only),
`<slug>_lost` and `total_won`, `total_fled`, `total_lost`. `<slug>` is the
existing `slugify(name)` already used for `battle_<slug>` file names, so a
counter and its enemy's script always line up. The generator fails if a slug
plus a suffix collides with a non-counter variable name, or if two enemies
share a slug.

### D3. The generator owns counter variables, and only those

The tool now *writes* `project/variables.gbsres`. Safety rule: a variable is
**owned** only when its `symbol` carries the reserved `var_cnt_` prefix. Only
owned variables are added or removed. Nothing else is touched, reordered or
renumbered. A hand-made variable that already has a counter's name is not
adopted; generation fails and asks for a rename.

- **Stamping.** The symbol prefix plays the role that the stamp comment plays
  for generated scripts: stale counters from a renamed enemy can be removed
  without risking a hand-made variable that happens to end in `_won`.
- **Id allocation.** New counters take the lowest ids that are neither named in
  `variables.gbsres` **nor referenced by id anywhere under `project/`**. The
  second check matters because GB Studio lets a script use an unnamed id, and
  silently handing that id to a counter would corrupt it. Allocation is stable:
  an existing counter keeps its id across runs.
- **Removal guard.** Before removing a stale counter, the tool scans non-generated
  `project/` files for references to its id. If any exist, it fails and names
  the files, rather than leaving a dangling reference that a later allocation
  could reuse for a different counter.
- **Legacy variables.** `story_flag_*` and `loss_count` are not owned (they
  were GUI-made). They are removed once, by hand, as a migration step (see the
  Migration Plan), after confirming that only `.bak` files reference them.

*Alternative:* opt-in tracking per enemy, or variables created by hand in the
GUI. Both were rejected in exploration: opt-in silently hides forgotten enemies
from the ending, and hand-made variables drift away from the enemy list.

### D4. `endings.yaml`, compiled by the same tool

The ending lives in a separate `endings.yaml` so `enemies.yaml` stays about
combat. It's handled by the same `gen_enemies.py` run, because the ending
depends on the synced variable list and reuses `dialogue()` (wrapping,
pagination, variants) and the existing event emitters. Order of work in one run:

```
load enemies.yaml -> compute counter set -> sync variables.gbsres (in memory)
  -> generate battle scripts -> load + validate endings.yaml against the synced set
  -> generate EndingScript -> write everything (or print the plan, with --dry-run)
```

Everything is validated before anything is written, so a typo in
`endings.yaml` never leaves battle scripts and variables half-updated.

Shape (the specs define the behaviour):

```yaml
recap:    [ "text" | {when, text} ... ]     # shown in order if matched
remarks:  [ {when, text} ... ]              # shown in order if matched
verdicts: [ {when, title, text} ..., {title, text} ]  # first match; last has no `when`
```

`text` accepts the same variant-list form as enemy text, so recap lines can
vary between runs too.

### D5. Condition compilation

A condition string is parsed with one strict regex:
`^\s*([a-z_][a-z0-9_]*)\s*(==|!=|<=|>=|<|>)\s*([a-z_][a-z0-9_]*|\d+)\s*$`.
Each side becomes a `variable`/`number` value node, and the operator maps to
GB Studio's `eq / ne / lt / lte / gt / gte` condition types, as the tool's
existing `eq`/`gt`/`lt` helpers already do. A list folds into nested `and`
nodes. The `{name}` placeholder in text maps to the existing global
interpolation token (`$<id>$`), now allowed for any project variable in ending
text. Battle text keeps its fixed placeholder set.

*Alternative:* a richer expression language (OR, arithmetic). Deferred.
Verdict priority order already covers "either of", and nothing in the planned
content needs arithmetic.

### D6. `EndingScript` and the terminal state

`EndingScript` is a generated custom script, bound by hand in the `ending`
scene's On Init after `AttachStatsButton`, like `BattleScript`. Its sequence:

```
recap lines -> remarks -> verdict (title, then text)
  -> "THE END" -> await input
  -> Reset Variables (EVENT_RESET_VARIABLES)
  -> switch to title
```

`EVENT_RESET_VARIABLES` compiles to a memset of every global to 0
(`scriptBuilder.variablesReset`, GB Studio 4.3.2). That covers the counters and
`dayOfWeek`, and also any other week state such as `player_brains` raised by
rewards, so a new game really starts fresh. The simulator models it as "every
global becomes 0".

*Alternative:* have the generator zero only the counters it owns plus
`dayOfWeek`. Rejected once the engine event was confirmed: it would leave
non-counter week state behind.

The `ending` scene type (currently ADVENTURE/top-down) stays as it is. The
script holds the VM lock for its whole run, the same way the battle does.

## Risks / Trade-offs

- [Global-variable limit] → Resolved by the spike (task 1.1): the limit is
  `VM_HEAP_SIZE = 768` (`gbvm/include/vm.h`), and the compiler only allocates
  variables that some script actually uses, warning when `MAX_GLOBAL_VARS`
  exceeds the heap. About 115 globals leaves plenty of headroom.
- [The tool now writes a file the GUI also writes] → It only touches stamped
  counter entries, never renumbers anything, and supports `--dry-run`. Run the
  generator with GB Studio closed, the same rule that already applies to
  generated scripts.
- [Id reuse after removal confuses hand-written references] → The removal guard
  in D3 fails loudly instead.
- [Bank size] → Each enemy module gains a few events (4 increments and one
  phase). That's well under the current ~3KB per module, so I don't expect a
  problem, but the build check will show it. `EndingScript` is its own module.
- [Counts can be farmed through random encounters] → Accepted; verdict
  thresholds are a writing concern. Per-enemy `>= 1` checks are unaffected.

## Migration Plan

1. Remove `win_flag:` from the three enemies in `enemies.yaml`, and drop
   `win_flag` support from the tool (it becomes an unknown key and fails
   loudly).
2. Delete `story_flag_coffee`, `story_flag_printer`, `story_flag_boss` and
   `loss_count` from `variables.gbsres`, after confirming that only `.bak` files
   reference them.
3. Run the generator: counters are added and battle scripts regenerated.
4. Add `endings.yaml`, regenerate, and bind `EndingScript` in the ending scene
   (GUI).

Rollback: `git revert`. All changes are file-based, and there's no save data to
migrate.

## Open Questions

- Final verdict list, wording and thresholds: a writing pass after the
  encounter-pool fixes, once a typical week's fight count is known.
