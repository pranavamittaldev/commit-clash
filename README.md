# Commit Clash

Put two GitHub repos in the ring. Every code file in each repo is read and scored on eight parameters. Seven of the scores become fighter stats, and the two repos fight. (The fighters are placeholder stick figures for now; original anime characters come later.)

## Preview

| The fight | The knockout |
|---|---|
| ![Flask's special lands; a Messy code tag pops over Express and both fighters trade insults](docs/screenshots/fight.jpg) | ![Express knocks Flask out in round 12](docs/screenshots/ko.jpg) |
| **Two players on one keyboard** | **The scores, with evidence** |
| ![Player one has locked in a move; player two is still choosing](docs/screenshots/two-players.jpg) | ![Mirrored score bars with the evidence for code quality opened](docs/screenshots/tape.png) |

The share card you can save as an image:

![A 1200 by 630 result card: express 9.05 against flask 8.76, express wins by KO in round 12](docs/screenshots/card.png)

## Run it

```
npm install
npm start          # http://localhost:3000
npm test
```

Or double-click `run.cmd`. GitHub access uses `GITHUB_TOKEN` if it's set, otherwise your `gh auth` login, otherwise anonymous access (60 requests an hour, about 3 comparisons).

## How a repo is scored

**Every code file is read.** Each repo is downloaded once as a tarball (the snapshot GitHub serves for the default branch) and every source file in it is analysed: Express 7 of 7, Flask 25 of 25, Django 1,062 of 1,062, React 1,859 of 1,860, each in 3 to 18 seconds. A repo too big for the budget (80 MB of code, 75 seconds) is read as far as it fits, and a failed download falls back to 60 sampled files; either way the result says how much was read. About 9 GitHub API calls per repo add the history: commits, contributors, releases, issues, CI runs. No code is run. Results are cached in `.cache/` for 6 hours; add `&fresh=1` to an API call to skip the cache.

What counts as the product's code: source in JavaScript/TypeScript, Python, Go, Rust, Ruby, Java, C/C++, C#, PHP, Kotlin, Swift, Scala, Dart, Lua, shell, assembly (`.agc` `.s` `.asm`), HTML and CSS. Tests are counted separately. Docs snippets, tutorials, examples, fixtures, demos and benchmarks are **not** the product (a repo that is nothing else is judged on them). Assembly and HTML have no functions, so complexity is skipped for them rather than guessed.

| Parameter | Weight (balanced) | Fighter stat | Measured by |
|---|---|---|---|
| Code quality | 20% | Attack | branches per function, copy-pasted 5-line blocks (a file kept in two versions, like Apollo's two programs, is not copy-paste), function length, lines over 120 chars, TODO/FIXME/HACK markers per 1,000 lines, files mixing tabs and spaces (not for Go). Held near 5 until about 1,500 lines have been read |
| Testing | 20% | Defense | test files ÷ source files, GitHub Actions workflows, pass rate of the last 20 CI runs, unit, integration and end-to-end tests |
| Architecture | 10% | Speed | share of files loose in the root (not counted for Go), files over 1,000 lines, most files in one folder. Held near 5 below 10 source files |
| Security | 15% | Guard | secret scan of every code file plus up to 400 small text files (docs and fixtures skipped), committed `.env` and key files, lockfile, Dependabot or Renovate, SECURITY.md. A known-format key (AWS, GitHub, Slack, Google, Stripe, private key) costs 3 points; a generic `apiKey = "..."` match costs 1 |
| Documentation | 10% | Special | README words, setup section or install command, code examples, LICENSE, CONTRIBUTING, CHANGELOG, docs folder, comment share |
| Maintainability | 20% | HP | days since last push, commits in 90 days, contributors, releases, share of issues closed |
| Dependencies | 5% | Stamina | dependency count from the manifest, lockfile, license, share of up to 40 dependencies a major version behind on npm or PyPI |
| Community | 0% (5% for "Picking a library") | none | stars and forks, on a log scale |

**Judges** (weight presets): Balanced (the default, and what fight power uses), Picking a library, Hackathon judge, and Code first (the original table: code quality 25%, maintainability 10%). Balanced weighs maintenance as much as code quality, because a small tidy repo can match a big one line for line, while keeping quality up for years with many hands is what well-built projects do. All thresholds are fixed bands in `server/scoring.js`.

**Checked against reality.** On 12 well-known projects against 7 individual projects, 11 of the 12 outscore every individual one and win 66 to 100% of fights against the strongest of them. The exception is Apollo-11, which beats the individual repos without tests but not those with them, because a 1969 program transcribed into a museum repo has no tests and its CI fails 19 runs in 20. Every file-and-line finding sampled was re-checked against the real files.

**Dropped as too heavy for this project:** SonarCloud and CodeQL, real test coverage and benchmarks. All of them need the code built or run. Dependency coupling is dropped too.

## API

- `GET /api/compare?a=owner/repo&b=owner/repo&preset=balanced`
- `GET /api/analyze?repo=owner/repo`
- `GET /api/config`: parameters and presets

## The fight

`public/game/` holds these modules:

- `battle.js`: a pure, seeded simulator. The same matchup always replays the same fight; Rematch changes the seed. **Power** (the overall Balanced score) scales HP and damage by about 30% per point, so the better-built repo usually wins and close repos have close fights. Within that, HP comes from maintainability, Attack sets damage and crit chance, Defense soaks part of every hit, Speed decides who strikes first, dodges and extra attacks, Guard is the block chance, Special fills the meter for an unblockable double hit, and Stamina is how slowly the fighter tires. After 30 rounds the fight goes to points.
- **Breakable armour** (`server/armor.js`): a repo's most severe real weaknesses become armour, at most three pieces: a **shield** for giant files (1,000+ lines holding a big share of the code, or one 2,000+ line monster), a **helmet** for no tests or CI failing most runs, **gauntlets** for many packages a major version behind, a **mask** for a likely-real secret. A piece cracks when hit (each hit on it does 15% extra damage), and when it runs out of durability it shatters, costing the wearer defense, guard or punch for the rest of the bout. Each piece names its file: "Edupixelfeeproject's helmet cracks. No test cover: There is not a single test file in the repo."
- `commentary.js`: one line per event. Every blow that lands says **why**: one of the defender's located weak spots, weakest parameter first, such as "Security breached: Possible AWS access key in src/config.js at line 12" or "Messy code: 71 lines in src/flask/app.py at line 110 are copy-pasted in src/flask/sansio/app.py at line 62". A tag naming the parameter pops over the defender.
- `taunts.js`: trash talk in speech bubbles, built from the other repo's real weak spots ("Last push 2779 days ago? Wake up, it's fight night.") plus stock developer insults, never repeated within a fight while others are unused.
- `autopsy.js`: after a knockout or a points loss, the **autopsy** traces every point of damage the loser took to the weak spot that let it through, lists the armour that broke and what it stood for, and gives a fix list as a diff: `- There is not a single test file in the repo (60 HP)` then `+ Add a test runner and a first test for the main path`.
- `arena.js`: canvas playback, HP, special and armour readouts, hit sparks, damage numbers, shattering armour, and Pause, Double speed, Skip and Rematch. It pauses when the tab is hidden and drops the motion under reduced-motion settings.
- `fighters.js`: **placeholder** stick fighters with drawn armour. To add real characters, replace this file and keep `drawFighter()`, the pose names (idle, windup, strike, hit, block, dodge, charge, ko, win) and the armour kinds.

![The autopsy after Apollo-11 knocks out Edupixelfeeproject: damage by weak spot, the broken helmet, and a diff-style fix list](docs/screenshots/autopsy.jpg)

## Sound

Sound effects, music and voices come from the **RepoRivals audio engine** by anmxlarxra1 (github.com/anmxlarxra1/reporivals-audio-engine), vendored in `public/vendor/reporivals-audio-engine/` and converted from TypeScript with Node's built-in type stripper. Everything is synthesised in the browser (Web Audio for 15 sound effects and a battle loop, Speech Synthesis for an announcer and two fighter voices): no audio files, no network, no dependencies.

`public/game/sound.js` maps fight events to it: the weigh-in gets a scan sound and "Scanning express... and flask!"; the bell rings and the music starts with the fight; hits swoosh and bonk, blocks shimmer, crits announce the weak spot ("Critical hit! Security breached!"), shattered armour crashes ("flask's helmet is shattered! No test cover!"), and each fighter speaks its own trash talk in its own voice. Skipping to the result stays quiet until the final bell, Pause stops the audio, and the **Sound on/off** switch in the top bar is remembered between visits. Audio only starts after a click, as browsers require.

The engine is used with its author's permission; its own repository has no license file yet, so see `public/vendor/reporivals-audio-engine/SOURCE.md` before reusing it elsewhere.

## Contributors

- **Pranava Mittal** ([@pranavamittaldev](https://github.com/pranavamittaldev)): analyzer, scoring, fight engine, game.
- **ANMOL ARORA** ([@anmxlarxra1](https://github.com/anmxlarxra1)): the RepoRivals audio engine behind every sound effect, the music and the fighter voices.

## Build batches

1. **Done:** analyzer, scoring engine, API and compare page.
2. **Done:** the fight: stat-driven battle engine, commentary, arena and placeholder fighters.
3. **Done:** two players on one device (secret Strike, Guard or Special picks with A/S/D and J/K/L or buttons, resolved by `public/game/duel.js`), full screen (filling the browser window where real full screen is refused), a link that replays the exact fight (`&fight=N`), a downloadable 1200×630 result card, and the second round of parameters above (TODO markers, indentation, CI pass rate, kinds of tests, outdated dependencies, community, the Go rule).
4. **Done:** full-repo scan, fairness checked on 19 real repos, breakable armour and the post-match autopsy.
5. The hard parts: online rooms across devices, phones as controllers joined by QR code (touch pad, plus tilt where the browser allows it), and an OSV lookup of known-vulnerable dependency versions.
6. On request: the real anime characters, swapped in through `fighters.js`.
