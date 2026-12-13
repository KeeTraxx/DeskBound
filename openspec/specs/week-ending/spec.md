# week-ending Specification

## Purpose

The Friday-night report card: reads the week's outcome counters back to the
player as a recap, optional remarks and a single headline verdict, then ends
the run.

## Requirements

### Requirement: Ending shows recap, remarks, then verdict
When the `ending` scene starts, the game SHALL show, in this order: every matching recap line, every matching remark, then exactly one verdict (its title and text).

#### Scenario: Full report card
- **WHEN** the week ends with recap lines and remarks whose conditions match
- **THEN** the player sees the matching recap lines in file order, then the matching remarks in file order, then one verdict

### Requirement: Unconditional lines always show
A recap line or remark without a `when` condition SHALL always be shown.

#### Scenario: Plain recap line
- **WHEN** a recap entry is a plain string with no `when`
- **THEN** it is shown in every ending

### Requirement: Conditional lines show only when matched
A recap line or remark with a `when` condition SHALL be shown only if that condition is true at the time the ending runs.

#### Scenario: Remark about an enemy never beaten
- **WHEN** a remark has `when: coffee_machine_won >= 1` and the player never beat the Coffee Machine
- **THEN** that remark is not shown

### Requirement: First matching verdict wins
The verdict SHALL be the first entry in the `verdicts` list whose condition is true. Exactly one verdict is shown per ending.

#### Scenario: Two verdicts match
- **WHEN** both the first and the third verdict conditions are true
- **THEN** only the first verdict is shown

### Requirement: Verdict list has a fallback
The last verdict SHALL have no `when` condition, and no other verdict may omit it; otherwise generation SHALL fail.

#### Scenario: Missing fallback
- **WHEN** every verdict in `endings.yaml` has a `when` condition
- **THEN** the generator fails with an error naming the problem and writes nothing

#### Scenario: Fallback reached
- **WHEN** no conditional verdict matches
- **THEN** the fallback verdict is shown

### Requirement: Condition syntax
A condition SHALL be `<variable> <op> <operand>`, where `<op>` is one of `==`, `!=`, `<`, `<=`, `>`, `>=` and `<operand>` is a non-negative integer or a variable name. A list of conditions SHALL mean all of them must hold.

#### Scenario: Variable compared to variable
- **WHEN** a verdict has `when: total_fled > total_won` and the player fled 5 times and won 3
- **THEN** the condition is true

#### Scenario: List of conditions
- **WHEN** a verdict has `when: [the_meeting_won >= 1, total_won >= 12]` and the player beat the Meeting but won only 8 battles
- **THEN** the condition is false

### Requirement: Conditions are validated at generation time
The generator SHALL fail with an error that names the offending entry if a condition is malformed or refers to a variable that does not exist in the project after counter variables are synced.

#### Scenario: Typo in a variable name
- **WHEN** a remark has `when: the_meetng_won >= 1`
- **THEN** generation fails, naming `the_meetng_won` and the entry it appears in, and writes nothing

### Requirement: Ending text may show counter values
Ending text SHALL support `{<variable>}` placeholders, which show the variable's current value.

#### Scenario: Recap with a count
- **WHEN** a recap line is "This week you dealt with {total_won} things." and `total_won` is 14
- **THEN** the player sees "This week you dealt with 14 things."

#### Scenario: Unknown placeholder
- **WHEN** ending text contains `{total_wins}` and no such variable exists
- **THEN** generation fails, naming the placeholder

### Requirement: Ending text fits the text box
Ending text SHALL be wrapped and paginated to the dialogue box using the same font-measured rules as battle text.

#### Scenario: Long recap line
- **WHEN** a recap line is longer than one dialogue box can hold
- **THEN** it is wrapped to the box width and split across as many boxes as needed

### Requirement: Ending is terminal
After the verdict, the run SHALL NOT continue into a new week with leftover state. A new game started after the ending SHALL begin on Monday with all outcome counters at 0.

#### Scenario: Pressing a button after the verdict
- **WHEN** the verdict has been shown and the player presses a button
- **THEN** the game does not re-enter the ending or resume the finished week

#### Scenario: Starting over
- **WHEN** a new game begins after an ending
- **THEN** `dayOfWeek` is 0 and every `_won`, `_fled`, `_lost` and `total_*` counter is 0
