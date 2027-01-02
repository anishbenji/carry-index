# Airline cabin-baggage data

`airlines.json` is generated. Edit the inputs, then run `python3 data/airlines/build_airlines.py`.

| File | What it is |
|---|---|
| `willmybagfit-seed.psv` | starting figures for every airline, read from willmybagfit.com/flightfit on 2 Nov 2026 (unverified) |
| `verified/verified-A/B/C.json` | 45 airlines checked on their own websites, 2 Nov 2026 (India/Gulf, Asia-Pacific, Europe/Americas) |
| `verified/zz-d-web-2026-11-15.json` | 38 airlines read on their own sites on 15 Nov 2026: the willmybagfit-only airlines, the checker's pending ones and the US/Mexico unit fixes. Built by `web-check-2026-11-15/make_verified_f.py` from the raw readings beside it. Sorts after zz-checker (so it wins over older checker readings) and before zz-manual (so the owner's approvals still win) |
| `verified/zz-d-web-2026-11-15b.json` | 13 more airlines read in Chrome on the Mac, 15 Nov 2026 (sites that block automated reading; some figures only in images, read from screenshots). Raw readings in `web-check-2026-11-15/chrome-readings.json` |
| `verified/zz-checker.json` | written by the monthly checker (`tools/airline-checker`) |
| `verified/zz-manual.json` | changes the owner approved, recorded with `apply.mjs` |
| `notes.json` | other criteria and limitations per airline: carry-on, personal item, fares & cabins |
| `build_airlines.py` | merges the above; also holds the multi-region list, the "no limit" list and the airlines that no longer fly (`DEFUNCT`, left out) |

Later files win over earlier ones; anything verified wins over the seed.

## Record

```json
{"n": "IndiGo", "r": ["Asia"],
 "co": {"d": [55, 35, 25], "l": 115, "kg": 7},
 "pi": {"d": null, "l": null, "kg": 3, "us": false, "no": false},
 "ckg": null,
 "notes": {"co": ["…"], "pi": ["…"], "gen": ["…"]},
 "src": "https://…", "v": "2026-11-02", "seed": "August 28, 2025", "quote": "…"}
```

- `d` sizes in cm, always largest first; `l` linear total (L+W+D); `kg` weight
- `null` = not published · `"inf"` = the airline says there is no limit
- `pi.us` = personal item only has to fit under the seat · `pi.no` = no personal item allowed
- `ckg` = one weight allowance shared by both pieces
- `r` = one or more regions
- `v` = date checked on the airline's own page; `null` = willmybagfit figure not yet checked
- Basis: Economy, standard fare, international flights unless a note says otherwise

### Units

Where a check has read the airline's page (or its stored wording), `co` and `pi` also carry `units`, and the record
carries `cku` for the shared weight `ckg`. Records without them have none: the page converts the metric figures.

```json
"co": {"d": [56, 36, 26], "l": 118, "kg": 10,
       "units": {"printed": {"d": ["metric", "imperial"], "l": ["metric", "imperial"], "kg": ["metric", "imperial"]},
                 "d_in": [22, 14, 10], "l_in": 46, "lb": 22, "converted": [], "read": "2026-11-13", "from": "page"}}
```

- `printed` per quantity: which systems the airline prints it in; `null` = could not tell
- `d_in` (largest first, like `d`), `l_in`, `lb`: the airline's own imperial figure, or ours to 1 decimal
- `converted`: which fields are ours; `d`, `l` or `kg` here means the metric figure is converted from the airline's imperial
- `read` date read; `from` is `page` or `quote`. `cku` has only `printed.kg`, `lb`, `converted`, `read`, `from`
- In `verified/*.json` the same object sits at `carryOn.units`, `personal.units` and `combinedUnits`. `build_airlines.py`
  takes the latest reading from any file that still fits the figures on file, and leaves it out (with a message) if
  the figures have changed since it was read
- Fill from stored quotes: `node tools/airline-checker/units.mjs` (see that folder's README)

## Rules

- **An update goes out without the owner unless a limit, fare or route changes.** Then the owner decides, and the airline keeps its last approved
  limits until they do. Who merges it: [deploying](../../docs/deploy.md#who-merges-what).
- **A check older than 60 days is marked as old** on the bag pages. It never blocks a deploy. An airline with no check date is judged like any other and marked
  "Undated".
- **The checker runs every day in the main checkout** and writes here. Who may write there: [AGENTS.md](../../AGENTS.md#leave-alone).

## Weekly updates

Weekly or after an announcement, fetch origin and start a clean worktree at origin/main.
Run `bun tools/airline-lane.mjs prepare <main checkout>` there after the daily check.
Repeat with `--write` to take routine rows after the local seed rebuild agrees. Add one change note.
The comparison keeps limits and reviewed comments fixed. The checker sees a short excerpt and can miss
fare or route changes elsewhere on the page.

Read each held and pending page. If a site refuses automated reads, stop, and ask for the page to be opened in a normal
browser ([the rule](../../AGENTS.md#privacy-safety-and-money)). Send the owner old and new limits or scope with the source link,
and group wording-only changes for one decision. Without approval keep the old rows and dates.
If an update drops or changes a printed figure, or labels it as a conversion, hold it while the director rereads the source and has the checker refresh its evidence.
A unit-display correction can go out without the owner when the limit, fare and route stay the same.

### Clearing a held or pending airline

1. Record the owner's yes. For a first verification, check both bags and the
   combined weight before asking. A first date makes the limits count towards fit.
2. In the **main checkout**, in `tools/airline-checker`, run
   `node apply.mjs accept "Airline name" src="https://example.com/bags" quote="Exact airline wording"`.
   Substitute the real name, airline URL and quote. For wording alone, leave the figures out.
   For changed limits append the approved overrides, for example `co=55x40x20 cokg=7`
   (see the [checker keys](../../tools/airline-checker/README.md)). This records a manual decision,
   clears any pending entry and rebuilds the local rows. It is the one command besides the checker that writes tracked
   files there, and only the software director runs it. A held airline needs no pending entry.
3. In a separate clean worktree at fresh origin/main, replace or add only that airline's entries from
   the main checkout in `verified/zz-manual.json` and, if changed, `verified/zz-checker.json` by
   `name`. Copy its rebuilt row into `airlines.json` by `n`. Never copy the whole batch.
4. Check the matching `airline` in `data/airline-comments.json` against the approved rules.
   Run `bun run build`. If it reports a stale digest, put the reported hash in that airline's
   `evidence` and rerun until the build passes.
5. Add one change note and open a separate approval PR with one line for each approved airline: the number of the
   owner's recorded decision, a colon and the airline's name. Check each number against that record. Once merged, rerun preparation
   from fresh origin/main to confirm the airline has cleared.
