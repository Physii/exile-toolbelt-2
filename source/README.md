# Exile Toolbelt 2: source code

How to build, change and test the app. For what it does and how to install it, see the [main README](../README.md).
Run every command below in this folder.

## Run and build

- **Run it:** `npm install`, then `npm start`. Quit the installed app first, because only one copy runs at a time.
- **Release a new version:**
  1. Raise `version` in `package.json`.
  2. Run `npm run dist`. It makes `release/Exile-Toolbelt-2-Setup.exe` and `release/latest.yml`, which tells installed
     copies about the update. The installer is kept small with strong compression, English language files only and no
     debugging files.
  3. Test it: `npm run background:exe`, `npm run smoke:exe`, `npm run character:exe` and `npm run hotkeys:exe`, then
     install it yourself.
  4. Commit and push, then run `npm run release -- "What changed"`. It puts both files on GitHub Releases. It refuses if
     anything isn't committed or pushed, or the version is already there. **Everyone's Toolbelt finds it within six
     hours**, so only release a version you've tried.
- **Updates** (`src/main/updates.ts`) use electron-updater with GitHub Releases. It checks 15 seconds after starting,
  then every 6 hours, and rejects a download that doesn't match the fingerprint in `latest.yml`. The installer isn't
  code-signed, so there's no publisher check: anyone who can publish releases on the GitHub account can update
  everyone's Toolbelt. Updates never open a window over the game. In "ask" mode Toolbelt shows a notification and a
  dot on the Settings tab. In "auto" mode it downloads, then installs when Toolbelt closes.
- Installers aren't committed to Git, so the project doesn't grow with each version.

## Rules this app follows

- **GGG** (https://www.pathofexile.com/developer/docs): never touches the game's process or memory. The only game file it
  reads is the log (`logs/Client.txt`), for the leveling companion, and it never writes to it. Each press
  of an item hotkey sends one Ctrl+Alt+C (one action) and reads the clipboard at most once. Holding the key doesn't
  repeat it. No price popups on hover: copying or reading the screen without a key press is not allowed. 
- **Live listings** (`src/main/trade-api.ts`) use the web API behind GGG's trade site, as Awakened PoE Trade does.
  **GGG doesn't document this API for apps.** Its rules forbid reverse-engineering
  undocumented endpoints, and say breaking its rules can get accounts terminated, including users' accounts. The price
  panel and Settings tell users it's at their own risk. Keep those notes, and keep to these limits:
  - Only request listings when the user presses Search or More. Never use a timer, and never search on hover.
  - Follow the limits GGG sends and leave one request spare. Wait as long as it says.
  - Keep the session separate and signed out, so no login is sent. Keep Toolbelt's real name in the user agent.
  - If GGG or Cloudflare refuses a request, stop and say so. Never work around sign-in, limits or security checks.
- **GGG's site has its own saved logins** (`src/main/web-view.ts`). The ad blocker runs a script in every page it
  covers, so it must never be used there. Other tools send pathofexile.com links to GGG's session.
- **poe.ninja** (https://poe.ninja/docs/api), in `src/shared/ninja.ts`: only the documented economy lists, downloaded
  directly. **poe.ninja says desktop apps should use their own backend** and that it blocks apps that overuse these
  lists. Toolbelt goes direct, so keep the limits: use its expiry times (never under 5 minutes), only re-download
  lists that changed, download one at a time, load at most 8 item lists per price check, and stop for at least 5 minutes
  if it refuses a request. It also asks for a contact: `CONTACT` in `src/shared/config.ts` is Toolbelt's GitHub
  page. **If you share your own version, change it to your own public contact.** It says not to use its API to directly replicate its site. Its builds API is off-limits, so
  builds open on its site.
- Uses no code or art from other overlay apps. `static/trade-data.json` (stat ids, base types, bulk tags and each
  unique's art) is adapted from [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2) under its MIT licence,
  which ships with the app. Which uniques are on which base comes from the trade site's own list
  (`/api/trade2/data/items`, downloaded by `update-data`, never by the app), as it has a new league's uniques on launch
  day. `static/regex-data.json` and `static/areas.json` use RePoE's PoE 2 export
  ([RePoE](https://github.com/repoe-fork/repoe), MIT code). RePoE's licence says its game data belongs to Grinding Gear
  Games and must follow GGG's terms. Only include what the app needs.
- **After a patch**, run `npm run refresh-data`. It runs `update-data`, `update-regex-data` and `update-area-data`, then
  lists new uniques, bases, stats, waystone modifiers and areas. Then run `npm test`, `npm run panel` and
  `npm run background`.

## Code

- `src/shared/mods.ts` reads an item's mods and finds their trade stats. `src/shared/search.ts` turns them into
  filters and a trade link.
- Filters use the exact numbers on the item. Every mod starts ticked, except waystone mods, socketed runes and unique
  mods that are the same on every copy. Prices are kept in Exalted Orbs (the `chaos` field, from PoE 1) with the Divine
  price beside them, because poe.ninja quotes PoE 2 in Divines. Anything worked out (totals and DPS) starts hidden, unticked and labelled. Don't add margins.
- `src/shared/listings.ts` turns GGG's answers into rows, and `src/shared/rate-limit.ts` follows its limits.
- `npm run trade-live` runs the real listings code against GGG (about 6 requests, signed out, no windows). Don't run
  it repeatedly.
- `src/shared/`: item parser, price matching, links and regex. No Electron, covered by `npm test`.
- `src/main/game.ts`: the only code that deals with the PoE window (checks for the "Path of Exile 2" title and its
  position, sends the copy).
- **Character tab:** Path of Building (PoE2) saves GGG's answer to its last request as `poe_api_response.json` in its
  folder. `src/main/character.ts` watches that file, keeps the last character (`character.json`) and runs
  `static/pob/character.lua` on it with the bundled `luajit.exe`, from PoB's folder, without opening PoB
  (`static/pob/README.md` explains both). It only reads PoB's folder, and saves the sheet as `character-sheet.json`.
  A new PoB version works the character out again. `src/shared/character.ts` turns PoB's numbers and the items into
  the sheet and its tips (tested by `tests/character.test.ts`). `npm run character` tests it with the real PoB on a
  copy of its last character and checks PoB's folder is unchanged.
- **Comparing gear:** `character.compare` keeps `character.lua` running in serve mode (`static/pob/README.md`), started by
  the first comparison and stopped 15 minutes after the last, or when the character is worked out again. A price check
  of identified gear (`canCompare`) asks it while the price loads, and the popup shows the answer; the panel's Character
  tab shows the last one too. `src/shared/compare.ts` turns PoB's before-and-after numbers into a verdict per slot
  (tested by `tests/compare.test.ts`, on real PoB answers saved in `tests/fixtures/pob-compare.json`). `npm run
  character` compares a ring and a belt with the real PoB.
- **Leveling companion:** `src/shared/client-log.ts` reads log lines and keeps the run (tested by
  `tests/client-log.test.ts`). `src/main/leveling.ts` finds Client.txt (standalone install, or Steam libraries from
  `libraryfolders.vdf`), reads its end at start and new lines once a second, and saves the run and notes in
  `leveling.json`. The strip is a click-through window shown only while PoE 2 is in front. `npm run leveling` tests it
  against a stand-in log, with no windows.
- `src/shared/exchange.ts`: price notes and Currency Exchange ratios.
- `src/main/tools.ts`: the Tools tab. Each tool keeps its own page until Toolbelt quits. Links to other sites, and
  lookups, open as separate pages (up to 8 linked pages). The list of tools is in `src/shared/tools.ts`.
- `src/main/library.ts` reads and changes notes and saved searches. It checks every part of a path, so nothing outside
  their folders can be reached. It never replaces a file when moving or renaming, and deletes to the Recycle Bin. If
  another app changed a file, it keeps both versions. `src/renderer/library.ts` is the folder list that the Notes and
  Regex tabs share. It saves before every other change, one at a time, so no work is lost.
- **Search builder:** `src/shared/regex.ts` has the list of builders (`TARGETS`), their filters and the code that
  writes a search. `src/shared/regex-match.ts` finds text that's on the wanted options and nothing else. The data in
  `static/regex-data.json` comes from `npm run update-regex-data`. **After each patch that changes modifiers**, run
  `npm run update-data -- master`, then that, then `npm test`. The tests check that every option finds itself and
  nothing else on the same kind of item, in normal and advanced descriptions. They can't check PoE itself.
- `src/main/ad-blocker.ts`: Ghostery's ad blocker (MPL-2.0). It downloads its lists from GitHub when you open the
  first tool, and again when they're over 3 days old.
- `src/main/`: windows, hotkeys, price cache, settings.
- `src/renderer/`: the interface. Item data is always inserted as text, never as HTML.
- **Design:** made to blend in with the game. The colours and rules are at the top of `src/renderer/app.css`. Use
  shading instead of lines, and keep verdigris for what's chosen and the main action. The glowing line is the only
  decoration. It's under the open tab, and under an item's name in its rarity colour. Both windows start solid,
  and people can make them see-through in Settings, so check text over bright scenes too. Don't copy PoE's own interface. Icons are
  drawn in `src/renderer/dom.ts`. The Alegreya fonts (SIL Open Font License) are copied in by `build.mjs` with their
  licences. `static/make-icon.py` draws the app icon.
- `npm run typecheck` checks types. `npm run smoke` opens the real app, uses each tab, prices a few items as Ctrl+D would
  (through `checkText`, which only the tests and `readme-shots` use since the Price check tab went) and saves screenshots to
  `tests/shots/`. Run both after changes: esbuild doesn't check types, and Electron 45's clipboard calls are async.
- `npm run panel` (the price panel's page) and `npm run background` (the real app, with no hotkeys) show no windows. Nor does
  `npm run shots`, which saves pictures of every tab, the price panel and the quick bar. They're the only app tests that are safe to run while playing.
- `npm run hotkeys` presses the real hotkeys over a stand-in PoE window. It uses the keyboard and mouse for about
  30 seconds and restores your clipboard (text, images or files) afterwards. Close PoE, Toolbelt 2 and Exiled Exchange 2
  first. PoE 1 Toolbelt can stay open: it only reacts in PoE 1's window.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
