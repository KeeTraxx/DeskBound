# Tasks

## 1. Spike: variable headroom

- [x] 1.1 Determine GB Studio's global-variable limit from the 4.3.2 source in the build image (`VM_HEAP_SIZE`, `MAX_GLOBAL_VARS` validation) and record it in design.md Risks. Verified: the limit is 768 used variables. The real ROM build in 6.2 exercises it end to end.

## 2. Counter variables in the generator

- [x] 2.1 Compute the owned counter set from the enemy list (`<slug>_won`, `<slug>_fled` for fleeable enemies, `<slug>_lost`, `total_*`). Fail on duplicate slugs or a collision with a non-counter variable name. Verify with `uv run tools/gen_enemies.py --dry-run` listing the expected counters, including no `_fled` for The Meeting.
- [x] 2.2 Implement the `variables.gbsres` sync (D3): stamped `var_cnt_` symbols, lowest-free id allocation that skips ids referenced anywhere under `project/`, stable ids across runs, stale-counter removal with the reference guard. Verify that a second run produces no diff, and that renaming an enemy in a scratch copy of `enemies.yaml` removes and adds exactly that enemy's counters.
- [x] 2.3 Make `--dry-run` print the variable adds and removes without writing, and make all validation happen before any file is written. Verify that `git status` is clean after a dry run.
- [x] 2.4 Update the tool's module docstring, the `REQUIRED_VARS` comment ("never edits the variable list") and the `enemies.yaml` header comment to describe counter ownership. Verify by reading the diff.

## 3. Counting outcomes in battle

- [x] 3.1 Emit `<slug>_won++` and `total_won++` in each enemy's `defeat` phase. Verify with `--simulate`: after simulated wins, the won counters equal the win count.
- [x] 3.2 Emit `<slug>_fled++` and `total_fled++` in the flee-success branch only. Verify with `--simulate` that the fled counters match successful flees, and that failed or blocked flees leave every counter unchanged.
- [x] 3.3 Add `PHASE_LOST` to every enemy script (increments `<slug>_lost`, `total_lost`) and call it from `BattleScript` after the lose text and before `player_fainted`. Verify in the generated `battlescript.gbsres` that the call order is lose text, then lost phase, then hook, and with `--simulate` that losses are counted.
- [x] 3.4 Extend the simulator for any new event or condition types, check the counters on every simulated run (exactly the outcome's enemy and total counters move, by 1) and report per-enemy totals; a `(flee)` strategy covers fled and blocked-flee paths. Verify that `uv run tools/gen_enemies.py --simulate` runs clean for every enemy.

## 4. Remove win flags (migration)

- [x] 4.1 Remove `win_flag` from the three enemies in `enemies.yaml` and from the tool's accepted keys (it becomes an unknown-key error). Verify that a scratch enemy with `win_flag:` fails generation with a clear message.
- [x] 4.2 Confirm that only `.bak` files reference `story_flag_coffee`, `story_flag_printer`, `story_flag_boss` and `loss_count` (grep by name and by id 20–23), then delete them from `variables.gbsres`. Verify with grep and a clean generator run.
- [x] 4.3 Update DESIGN.md §5.2 (variables) and the README hooks/enemies section to describe the counters in place of the story flags. Verify by reading the diff.

## 5. endings.yaml and EndingScript

- [x] 5.1 Write the `endings.yaml` loader: recap / remarks / verdicts shape, plain-string or `{when, text}` entries, variant lists, and a fallback-last check. Verify that a file with no fallback, or a fallback that isn't last, fails with a clear error.
- [x] 5.2 Implement the condition parser and compiler (D5): the strict regex, the six operators, variable or number operands, lists folded into `and`, and every name checked against the synced variable set. Verify that `the_meetng_won >= 1`, `total_won >>= 3` and `total_won >= -1` each fail, naming the entry.
- [x] 5.3 Support `{variable}` placeholders in ending text via global interpolation, and fail on unknown names. Verify that a recap using `{total_won}` generates the `$<id>$` token and that `{total_wins}` fails.
- [x] 5.4 Generate `EndingScript` (D6): matching recap lines, matching remarks, the first matching verdict, "THE END", await input, Reset Variables (`EVENT_RESET_VARIABLES`), switch to title. Text goes through `dialogue()` for wrapping and pagination. Verify with `--simulate` on crafted counter states: the right lines, exactly one verdict, and every global at 0 afterwards.
- [x] 5.5 Write a placeholder `endings.yaml`: a recap using all three totals, remarks for Coffee Machine, Printer and Meeting, and four or five verdicts ending in a fallback. Verify that the generator reports the line wraps and that a manual read finds no awkward breaks.
- [x] 5.6 Document `endings.yaml` (format, condition syntax, placeholders, binding `EndingScript`) in the README next to the enemies section, and update DESIGN.md §4 and §5.1 for the report-card ending. Verify that the README example generates as written.

## 6. Wiring and end-to-end check

- [x] 6.1 Bind `EndingScript` in the `ending` scene's On Init after `AttachStatsButton` (GUI), then regenerate. Verify that the scene JSON references the script.
- [x] 6.2 Build with `just rom`, then play a week in the web player, using `testbattle` or day skipping if helpful: win, flee and lose at least once each, reach Friday night, and check the recap numbers, the remarks and the verdict. Then press a button and verify the new game starts on Monday with the stats screen showing a fresh state.
