# Overseer ☢️

Overseer provides machine-readable Fallout 76 data as static JSON.

No authentication, API key or backend is required.

## Base URL

```text
https://dme86.github.io/overseer/
```

The root URL also hosts the interactive **Overseer Field Intelligence** dashboard. It reads the same public JSON feeds, with a schematic location map, Daily Ops, Minerva inventory and schedule, Nuke Codes, a browser-local challenge checklist, events and Atomic Shop filters. The map uses approximate location aliases, not an extracted game map; new unrecognized locations are shown by name rather than assigned invented coordinates.

Dashboard assets live in `data/assets/`; no frontend build or backend is required. Preview with `python3 -m http.server 8000 -d data` and run the frontend model tests with `node --test tests/*.test.mjs` (Node.js 22+). GitHub Pages publishes the dashboard together with the existing JSON endpoints.

The optional Wiki resolver runs after the main sync (`node scripts/sync-wiki.mjs data`).
It queries the MediaWiki Action API in bounded batches (up to 35 titles, 9
requests per run), follows redirects, rejects missing/disambiguation pages and
requires Fallout 76 context or an explicit reviewed alias. It does not use
the unreliable Fandom search endpoint or guess URLs. Identical titles share
the persistent `data/wiki-cache.json`: confirmed pages are rechecked every
30 days, misses every 3 days; entries older than 180 days are pruned. Provider
errors pause requests for six hours without poisoning the negative cache.
Only fresh confirmed links are published in `data/wiki-links.json`; the
dashboard reads this optional static index and never contacts the Wiki itself.
Unknown shop items link to the already-synced official Bethesda announcement
(not an item-specific Wiki page); other unresolved entries remain plain text.
The core feeds and Pages deployment continue even if Wiki enrichment fails.


Currently supported locales:

- `de-DE`
- `en-US`

## History model

Overseer separates domain history from technical state history:

- `archive/` contains semantic records with stable keys derived from the domain
  period or ID. Re-syncing changed data for the same period updates that file.
- `snapshots/` contains technical states and may use `generated_at` timestamps
  as filenames.
- Live aliases such as `current.json`, `next.json`, `schedule.json`, and
  `upcoming.json` keep their existing paths.

## Endpoints

### Minerva

Current Minerva sale:

```text
https://dme86.github.io/overseer/de-DE/minerva/current.json
https://dme86.github.io/overseer/en-US/minerva/current.json
```

Next known Minerva sale:

```text
https://dme86.github.io/overseer/de-DE/minerva/next.json
https://dme86.github.io/overseer/en-US/minerva/next.json
```

Known Minerva schedule:

```text
https://dme86.github.io/overseer/de-DE/minerva/schedule.json
https://dme86.github.io/overseer/en-US/minerva/schedule.json
```

Historical Minerva snapshots are stored by year and month:

```text
/de-DE/minerva/snapshots/YYYY/MM/<timestamp>.json
/en-US/minerva/snapshots/YYYY/MM/<timestamp>.json
```

### Atomic Shop

Currently available offers:

```text
https://dme86.github.io/overseer/de-DE/atomic-shop/current.json
https://dme86.github.io/overseer/en-US/atomic-shop/current.json
```

Upcoming known offers:

```text
https://dme86.github.io/overseer/de-DE/atomic-shop/upcoming.json
https://dme86.github.io/overseer/en-US/atomic-shop/upcoming.json
```

Monthly archives:

```text
https://dme86.github.io/overseer/de-DE/atomic-shop/archive/YYYY/MM.json
https://dme86.github.io/overseer/en-US/atomic-shop/archive/YYYY/MM.json
```

Example:

```text
https://dme86.github.io/overseer/de-DE/atomic-shop/archive/2026/09.json
```

Atomic Shop archives contain the published monthly schedule and do not contain dynamic `active` state.

### Events

Current event data:

```text
https://dme86.github.io/overseer/de-DE/events/current.json
https://dme86.github.io/overseer/en-US/events/current.json
```

Historical event snapshots are stored by year and month:

```text
/de-DE/events/snapshots/YYYY/MM/<timestamp>.json
/en-US/events/snapshots/YYYY/MM/<timestamp>.json
```

Each event includes a machine-readable `tags` array. Known values include
`treasure_hunter`, `double_score`, `double_xp`, `mutated_events`,
`double_mutations`, `spooky_scorched`, `fasnacht`, `minerva`,
`seasonal_event`, and `maintenance`.

### Challenges

Global/default daily and weekly challenges (personal rerolls are not included):

```text
https://dme86.github.io/overseer/de-DE/challenges/daily.json
https://dme86.github.io/overseer/en-US/challenges/daily.json
https://dme86.github.io/overseer/de-DE/challenges/weekly.json
https://dme86.github.io/overseer/en-US/challenges/weekly.json
```

Each challenge may include an optional `tips` array of `{title, url}` objects,
extracted from its own Nuka Knights guide modal during the existing sync. Older
feeds without this field remain compatible. The dashboard adds deterministic,
bilingual quick tips for known challenge names (including the craftable bulk
material rules, junk examples and farming locations), links to the source guides,
and an explicit Challenge Navigator fallback for unknown challenges. Hover over
the independent **?** button to preview a tip, or click/tap to keep it open.
No AI, additional browser requests or frontend build is involved.

Challenge archives use the daily or weekly reset period start, not the sync time:

```text
/{locale}/challenges/daily/archive/YYYY/MM/DD.json
/{locale}/challenges/weekly/archive/YYYY/MM/DD.json
```

### Daily Ops

```text
https://dme86.github.io/overseer/de-DE/daily-ops/current.json
https://dme86.github.io/overseer/en-US/daily-ops/current.json
/{locale}/daily-ops/archive/YYYY/MM/DD.json
```

### Nuke codes

```text
https://dme86.github.io/overseer/de-DE/nuke-codes/current.json
https://dme86.github.io/overseer/en-US/nuke-codes/current.json
/{locale}/nuke-codes/archive/YYYY/MM/DD.json
```

The archive date is the beginning of the codes' validity period.

### Season

```text
https://dme86.github.io/overseer/de-DE/season/current.json
https://dme86.github.io/overseer/en-US/season/current.json
/{locale}/season/archive/<season-number>.json
```

All `archive/` files above use stable semantic keys. A later sync updates the
same archive when its source data changes rather than creating a run snapshot.

## Discovery

Root index:

```text
https://dme86.github.io/overseer/index.json
```

Locale indexes:

```text
https://dme86.github.io/overseer/de-DE/index.json
https://dme86.github.io/overseer/en-US/index.json
```
