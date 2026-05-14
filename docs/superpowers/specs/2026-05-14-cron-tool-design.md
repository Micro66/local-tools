# Cron Tool Design

Date: 2026-05-14
Project: local-tools
Target file(s): `cron-tool.html`, `index.html`

## Goal

Add a new static HTML tool that can both generate and parse cron expressions.

The tool must support:

- Standard 5-field cron: minute, hour, day-of-month, month, day-of-week
- Extended 6-field cron with seconds
- Extended 7-field cron with seconds and year
- Quartz-style tokens and semantics where applicable, including `?`, `L`, `W`, and `#`

The tool must make expression editing and visual generation equally first-class. Users should be able to type a cron expression directly or build it through controls, with both sides staying synchronized.

## Non-Goals

- No backend or server-side parsing
- No external dependency loading at runtime
- No timezone database selection in the first version
- No support for vendor-specific macros such as `@daily` unless added later as presets
- No attempt to preserve every original formatting choice from invalid input

## UX Summary

Create a new page `cron-tool.html` using the same visual language as the other tools in the repository: inline CSS, inline JavaScript, dark terminal-like aesthetic, and localStorage persistence.

The page is divided into four sections:

1. Expression panel
2. Visual generator panel
3. Parse and validation panel
4. Upcoming runs panel

The page should feel like a cron workbench rather than a single-purpose converter.

## Page Structure

### 1. Header

- Back link to `index.html`
- Title: `CRON WORKBENCH`
- Meta line: `Generate / Parse / Validate / Preview`

### 2. Expression Panel

Primary entry area for direct text editing.

Contains:

- Main cron input
- Format mode badge: `Auto`, `Cron`, `Quartz`
- Buttons: `示例`, `复制`, `清空`
- Optional compact presets row with examples such as:
  - every minute
  - every 5 minutes
  - every weekday at 09:30
  - first Monday of each month at 10:00
  - last day of month at 23:59

Behavior:

- User can paste 5, 6, or 7 segments
- Tool auto-detects format family and segment count
- Expression edits immediately trigger parse, validation, generator synchronization, description rendering, and next-run recomputation

### 3. Visual Generator Panel

The generator is field-based and bidirectional.

Fields shown:

- Seconds
- Minutes
- Hours
- Day of month
- Month
- Day of week
- Year

The UI should not always expose all fields equally. Instead:

- If input is 5-field standard cron, seconds and year are visually present but disabled or collapsed behind an "extended fields" affordance
- If input is 6/7-field or Quartz mode, all relevant fields are active

Each field includes:

- Raw field preview
- Rule type selector
- Parameters for the selected rule

Baseline rule types:

- Any: `*`
- Unspecified: `?` where valid
- Single value
- List
- Range
- Step

Quartz-specific rule types where valid:

- Last day: `L`
- Nearest weekday: `W`
- Nth weekday: `#`
- Last weekday in month: e.g. `6L`
- Offset from last day where practical to support: e.g. `L-3`

The generator should only expose rule types legal for the current field. For example:

- `?` only in day-of-month or day-of-week, and only in Quartz mode
- `W` only in day-of-month
- `#` only in day-of-week
- `L` handling differs between day-of-month and day-of-week

### 4. Parse and Validation Panel

Shows:

- Human-readable description in Chinese
- Normalized expression
- Format family and segment count
- Validation result
- Field-level notes or warnings

Validation output tiers:

- Valid
- Valid with warnings
- Invalid

Examples of warnings:

- Day-of-month and day-of-week both constrained in standard cron; semantics may differ by scheduler
- Quartz-only syntax used while mode is forced to standard cron
- Year field omitted; interpretation depends on scheduler family

Examples of invalid cases:

- Wrong token in field
- Value outside allowed range
- Illegal use of `?`, `L`, `W`, or `#`
- Malformed ranges, steps, or lists
- Unsupported mixed token combinations

### 5. Upcoming Runs Panel

Shows the next 10 scheduled trigger times based on the current local timezone.

For each run show:

- Full local datetime
- Weekday
- Relative distance from now

If the expression is invalid, the list is replaced by the validation error state.

If the expression is valid but the next runs cannot be derived within a bounded search window, show a warning instead of hanging the UI.

## Parsing and Data Model

Separate logic into four internal layers within the page script:

1. Tokenizer/parser
2. Validator
3. Descriptor
4. Next-run calculator

There should also be a UI state layer that maps visual controls to field expressions.

### Parsed Expression Shape

Use a normalized in-memory object:

```js
{
  family: 'cron' | 'quartz',
  fieldCount: 5 | 6 | 7,
  fields: {
    second: { raw: '*', kind: 'any', ... },
    minute: { raw: '*/5', kind: 'step', start: '*', step: 5, ... },
    hour: { raw: '*', kind: 'any', ... },
    dayOfMonth: { raw: '?', kind: 'unspecified', ... },
    month: { raw: '*', kind: 'any', ... },
    dayOfWeek: { raw: 'MON-FRI', kind: 'range', values: [...], ... },
    year: { raw: '*', kind: 'any', ... }
  },
  source: 'user-input' | 'generator'
}
```

The tool does not need to preserve raw whitespace or cosmetic formatting. It should preserve semantic structure and emit a normalized expression string.

## Format Detection Rules

Auto mode follows these rules:

- 5 fields: standard cron
- 6 fields:
  - if Quartz-only tokens appear, treat as Quartz with seconds
  - otherwise treat as extended cron with seconds
- 7 fields: Quartz-style extended expression unless clearly invalid

Forced mode behavior:

- If the user forces `Cron`, reject Quartz-only tokens
- If the user forces `Quartz`, require Quartz legality for day fields and extended tokens

## Field Semantics

### Standard Cron

Allowed field counts:

- 5 fields
- 6 fields with seconds for this tool's extended mode

Supported tokens:

- `*`
- `,`
- `-`
- `/`
- numeric values
- month/day names such as `JAN`, `MON` for readability

Standard cron does not support:

- `?`
- `L`
- `W`
- `#`

Day-of-month and day-of-week semantics are scheduler-sensitive in the wider ecosystem. The tool should document that many standard cron implementations treat them as OR when both are restricted.

### Quartz

Allowed field counts:

- 6 fields without year
- 7 fields with year

Supported tokens:

- `*`
- `?`
- `,`
- `-`
- `/`
- `L`
- `W`
- `#`
- numeric values
- month/day names

Quartz rule handling:

- Day-of-month and day-of-week cannot both be concrete at the same time; one side normally uses `?`
- `L` in day-of-month means last day of month
- `L-3` means third-to-last day of month
- `15W` means nearest weekday to the 15th
- `6L` means last Friday of month if day-of-week numbering maps accordingly
- `2#1` means first Monday-like nth weekday according to the chosen numbering and names normalization

## Day-of-Week Numbering

To avoid silent ambiguity, the tool should normalize and display day-of-week using names in descriptions.

Internal strategy:

- Accept both numeric and named weekday values
- Normalize named forms to canonical uppercase names
- Preserve numeric input where possible in the output field string if the user typed numeric values
- In descriptions and warnings, prefer weekday names

The tool should explicitly note that numeric weekday interpretation can vary between schedulers.

## Generator Synchronization Strategy

### Expression to Generator

When parsing succeeds:

- Each field is mapped into the nearest supported generator rule type
- If the exact raw field cannot be represented by the current compact control set, switch that field into a fallback `raw` mode so the user sees the original field unchanged

This avoids destructive round-tripping.

### Generator to Expression

When the user edits generator controls:

- Rebuild only the affected field string
- Recompose the full normalized expression based on current family and field count
- Re-parse the recomposed expression as a guardrail

If recomposition unexpectedly becomes invalid, keep the previous valid expression and surface a warning instead of overwriting the input blindly.

## Raw Mode Fallback

Each field in the generator should have a `raw` mode for complex or unsupported combinations.

This is required because cron syntax can express patterns that do not fit neatly into a few dropdowns. Raw mode keeps the tool honest and prevents data loss.

## Description Rules

The human-readable description should be concise and deterministic.

Examples:

- `*/5 * * * *` -> `每 5 分钟执行一次`
- `0 30 9 ? * MON-FRI` -> `每周一至周五 09:30:00 执行`
- `0 0 0 L * ?` -> `每月最后一天 00:00:00 执行`
- `0 0 10 ? * 2#1` -> `每月第 1 个周一 10:00:00 执行`

If full natural phrasing is not possible for an edge expression, the descriptor should fall back to a structured explanation by field rather than inventing misleading prose.

## Next-Run Calculation

Implement a bounded iterative search in JavaScript using local time.

Requirements:

- Compute next 10 occurrences
- Respect seconds when present
- Respect year when present
- Avoid infinite loops
- Abort with a warning after a bounded number of iterations or date span

Suggested bounds:

- Maximum search iterations: 200000
- Maximum date horizon: 8 years

Performance expectations:

- Normal expressions should resolve essentially instantly in-browser
- Pathological expressions should fail fast with an explanatory warning

## Validation Rules

Validation should happen in stages:

1. Segment count validation
2. Token-level validation
3. Field-range validation
4. Field-specific special-token validation
5. Cross-field semantic validation

Cross-field checks include:

- Quartz day-of-month/day-of-week exclusivity
- Year only allowed in 7-field expressions
- Unsupported special token placements
- Empty list items or malformed steps

## Persistence

Persist the following in localStorage:

- expression text
- forced mode or auto mode selection
- last successful field-count mode
- maybe selected preset only if useful for restore, but not required

On load:

- restore state
- re-parse expression
- rerender generator, validation, and next runs

## Index Integration

Add a new tool card to `index.html`.

Recommended metadata:

- Name: `Cron Workbench`
- Tag/category aligned with existing index structure
- Description: `生成、解析、校验 cron 与 Quartz 表达式，并预览未来触发时间`

The card should link to `cron-tool.html`.

## Implementation Constraints

- Stay consistent with the repository's existing pattern: single standalone HTML file with inline CSS and JS
- No bundler
- No framework
- No runtime network dependency
- JavaScript should remain readable and modular even inside one file

## Testing and Verification Plan

Manual verification scenarios:

1. Standard 5-field parse: `*/5 * * * *`
2. Standard named weekday parse: `30 9 * * MON-FRI`
3. Quartz weekday schedule: `0 30 9 ? * MON-FRI`
4. Quartz last day: `0 0 0 L * ?`
5. Quartz nearest weekday: `0 0 9 15W * ?`
6. Quartz nth weekday: `0 0 10 ? * 2#1`
7. Invalid mixed Quartz day fields: `0 0 10 15 * MON`
8. Generator round-trip from simple step expression
9. Raw mode fallback for a complex but valid field
10. localStorage restore after reload

Success criteria:

- Users can type a valid expression and immediately understand it
- Users can build a valid expression visually without losing syntax fidelity
- Invalid expressions fail clearly at the field level
- The next-run preview is trustworthy for supported cases

## Risks and Mitigations

### Risk: cron dialect ambiguity

Mitigation:

- expose family/mode explicitly
- attach warnings for ambiguous semantics
- describe weekday results with names instead of relying on numeric assumptions

### Risk: destructive generator round-trip

Mitigation:

- per-field raw fallback mode
- reparsing guardrail before overwriting expression

### Risk: next-run preview performance

Mitigation:

- bounded search
- early validation
- explicit warning state when search bounds are exceeded

## Recommended Implementation Order

1. Add design-approved page shell and index entry
2. Implement parser and validator
3. Render parse result and validation messages
4. Add next-run calculator
5. Build generator controls for common modes
6. Add raw fallback and synchronization guardrails
7. Add localStorage persistence
8. Run manual verification scenarios
