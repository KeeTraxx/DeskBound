# encounter-counters Specification

## Purpose

Records how every battle of the week ended, per enemy and in total, so later
content such as the Friday ending can react to what the player actually did.

## Requirements

### Requirement: Per-enemy outcome counters
Every enemy defined in `enemies.yaml` SHALL have a global counter of battles won (`<slug>_won`) and lost (`<slug>_lost`), and every enemy that can be fled from SHALL also have a counter of successful flees (`<slug>_fled`). `<slug>` is the enemy's name slug, as already used for its battle script.

#### Scenario: Fleeable enemy gets three counters
- **WHEN** `enemies.yaml` defines an enemy named "The Printer" without `can_flee: false`
- **THEN** the variables `the_printer_won`, `the_printer_fled` and `the_printer_lost` exist in the project

#### Scenario: Unfleeable enemy has no fled counter
- **WHEN** an enemy is defined with `can_flee: false`
- **THEN** its `_won` and `_lost` variables exist and no `_fled` variable exists for it

### Requirement: Total outcome counters
The project SHALL have global counters `total_won`, `total_fled` and `total_lost`, each equal to the sum of the matching per-enemy counters.

#### Scenario: Totals follow per-enemy counts
- **WHEN** the player beats the Dog twice and flees from the Printer once
- **THEN** `dog_won` is 2, `the_printer_fled` is 1, `total_won` is 2 and `total_fled` is 1

### Requirement: Win increments the won counters
When the player defeats an enemy, its `_won` counter and `total_won` SHALL each increase by exactly 1.

#### Scenario: Defeating an enemy
- **WHEN** the enemy's Energy reaches 0 in battle
- **THEN** that enemy's `_won` counter and `total_won` each increase by 1, and no other counter changes

### Requirement: Successful flee increments the fled counters
When the player successfully flees a battle, the enemy's `_fled` counter and `total_fled` SHALL each increase by exactly 1. A failed or blocked flee attempt SHALL NOT change any counter.

#### Scenario: Flee succeeds
- **WHEN** the player chooses FLEE and the flee roll succeeds
- **THEN** that enemy's `_fled` counter and `total_fled` each increase by 1

#### Scenario: Flee fails
- **WHEN** the player chooses FLEE and the flee roll fails
- **THEN** no counter changes and the battle continues

#### Scenario: Flee blocked
- **WHEN** the player chooses FLEE against an enemy with `can_flee: false`
- **THEN** no counter changes

### Requirement: Loss increments the lost counters before fainting
When the player's Energy reaches 0 in battle, the enemy's `_lost` counter and `total_lost` SHALL each increase by exactly 1, and this SHALL happen before the `player_fainted` hook runs.

#### Scenario: Losing a battle that ends in a scene change
- **WHEN** the player's Energy reaches 0 and the `player_fainted` hook switches scene
- **THEN** that enemy's `_lost` counter and `total_lost` have already increased by 1

### Requirement: Counters persist for the whole week
Counters SHALL NOT be reset by starting a battle, sleeping, fainting, or advancing `dayOfWeek`; they only change through the outcome events above.

#### Scenario: Counts survive sleeping
- **WHEN** the player beats the Coffee Machine on Monday and sleeps
- **THEN** `coffee_machine_won` is still 1 on Tuesday

### Requirement: Generator manages counter variables
`tools/gen_enemies.py` SHALL add any missing counter variable to `project/variables.gbsres` and remove counter variables that no longer match an enemy. It SHALL NOT add, remove or renumber any variable whose name does not match the counter naming pattern.

#### Scenario: New enemy added
- **WHEN** an enemy named "Fax Machine" is added to `enemies.yaml` and the generator runs
- **THEN** `fax_machine_won`, `fax_machine_fled` and `fax_machine_lost` are added to `project/variables.gbsres`, and every pre-existing variable keeps its id

#### Scenario: Enemy renamed
- **WHEN** "The Printer" is renamed to "The Plotter" and the generator runs
- **THEN** the `the_printer_*` counter variables are removed and `the_plotter_*` counter variables are added

#### Scenario: Hand-made variable left alone
- **WHEN** `project/variables.gbsres` contains a GUI-created variable `transport`
- **THEN** the generator leaves it unchanged

#### Scenario: Dry run
- **WHEN** the generator runs with `--dry-run`
- **THEN** it reports the variables it would add or remove and writes nothing
