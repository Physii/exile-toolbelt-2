# Exile Toolbelt 2

A free overlay for **Path of Exile 2** on Windows. Check prices, follow your leveling, build stash searches and use your
favourite PoE 2 sites without leaving the game. It's the PoE 2 sibling of
[Exile Toolbelt](https://github.com/Physii/exile-toolbelt) for PoE 1, and both can be installed at once.

## Download

1. Download **[Exile-Toolbelt-2-Setup.exe](https://github.com/Physii/exile-toolbelt-2/releases/latest/download/Exile-Toolbelt-2-Setup.exe)**,
   the latest version. Older versions and what changed are on the [Releases page](https://github.com/Physii/exile-toolbelt-2/releases).
2. Run it. It isn't code-signed, so Windows SmartScreen may warn you. Only continue if you trust where you got it.
3. Set PoE 2 to **Windowed** or **Windowed Fullscreen**.
4. Press **Alt+W** to open Toolbelt. It starts in the system tray, without opening a window.

Toolbelt checks GitHub for updates, and keeps your settings, notes and saved searches when it updates.

## Help, updates and ideas

Join the **[Physii Palace Discord](https://discord.gg/AgBvKeVnZm)**. New versions are posted in `#📦・toolbelt-updates`,
and bugs, questions and ideas go in `#🐛・toolbelt-help`. You can also
[open an issue](https://github.com/Physii/exile-toolbelt-2/issues). Settings has buttons for both.

## What it does

- **Character:** import your character in [Path of Building (PoE2)](https://pathofbuilding.community/) and Toolbelt
  shows its equipment laid out like the game's, with each weapon's DPS and each armour piece's defences above it and
  the full item on hover. It also shows defences and resistances, each skill's damage as PoB works it out (pick your
  main skill), and where the build is lacking, such as resistances under the cap or missing attributes. It updates by
  itself each time you import again. It needs PoB installed, and never sees your login: PoB does the import.
- **Better or worse?** Price-check gear with Ctrl+D and the price panel says whether it's better or worse than what
  you're wearing, or a trade-off: your main skill's damage, effective health, resistances, movement speed and life,
  as Path of Building works them out. Rings are compared in both ring slots. On the Character tab the slot it fits
  lights up, with everything PoB lists. You can also copy an item in game (Ctrl+C) and paste it there.

  ![The Character tab: equipment laid out like the game's, with a ring compared against both ring slots, and where the build is lacking](source/docs/character.png)

- **Price check:** hover over an item and press Ctrl+D. Choose which mods matter, starting from the exact numbers on
  your item, then search live listings. Waystones are searched by tier and drop chance. Rare items can also be searched
  for open prefixes and suffixes, to find a base with room to craft. No sign-in needed.

  <img src="source/docs/price-check.png" alt="Price check on a rare body armour: its mods with tiers and roll ranges, ticked, ready to search" width="420">

- **Unidentified uniques:** see every unique on that base with its picture and price, including ones nobody is pricing
  yet, and search for the one that matches.

  <img src="source/docs/unidentified.png" alt="An unidentified Silk Robe: the two uniques on that base, one priced at 6,500 divines" width="420">

- **Selling:** copy a ready-made price note (`~b/o 42 exalted`), and see the ratio to ask on the Currency Exchange.
- **Market:** poe.ninja prices in exalts and divines, with 7-day trends, a heatmap, a watchlist and an exchange
  calculator. Watchlist alerts tell you when a watched price moves 5% to 50% (your choice). "Checked this session"
  lists everything you've priced with Ctrl+D, most valuable first.

  ![The Market tab: currency prices in divines and chaos, 7-day change, trend lines and volume](source/docs/market.png)

- **Leveling:** follows the game's log to show where you are, the area level against yours, where you can go next, a
  run timer with a split for each act, and your own note for each area. An optional strip shows these over the game.
- **Mapping:** maps an hour and each map's time, and what your loot is worth: everything you price-check while mapping
  adds up, per map and per hour.
- **Search builder:** stash and vendor searches for waystones, precursor tablets, gear, jewels, charms, runes, soul cores,
  omens and more, saved in folders. With your stash or a vendor open, **Paste in game** types a search straight into
  its search box.

  ![The search builder: a waystone search that avoids extra fire damage, with Paste in game and Add to quick bar](source/docs/search-builder.png)

- **Quick bar:** press Alt+R in game for a small bar of your searches, in groups. Click one to type it into your stash
  or vendor search.
- **Notes**, and **Tools**: the PoE 2 trade site, wiki, PoE2DB, poe2.re, Craft of Exile, poe.ninja and sites you add.

## Hotkeys

You can change these in Settings.

| Hotkey | What it does |
|---|---|
| Alt+W | Show or hide Toolbelt |
| Ctrl+D while hovering over an item | Check its price |
| F6 while hovering over an item | Open its wiki page |
| Alt+R | Show or hide the quick bar |

- Ctrl+D and F6 only work in Path of Exile 2. They copy the item, which replaces what's on your clipboard.
- **Exiled Exchange 2 also uses Ctrl+D**, so close it or change one of the hotkeys.
- If you run PoE 2 as administrator, run Toolbelt as administrator too.

## Please read before using it

- **Live listings are at your own risk.** They use the web API behind GGG's trade site. GGG doesn't document it for apps,
  and its [rules](https://www.pathofexile.com/developer/docs) forbid reverse-engineering undocumented endpoints. GGG says
  breaking its rules can get accounts terminated, including users' accounts. Toolbelt only requests listings when you
  ask, follows GGG's request limits and never sends your login. The feature could also stop working at any time.
- **Prices are estimates.** PoE 2's currency prices come from the Currency Exchange and are about an hour old. Check
  live listings before selling anything valuable. Very cheap listings are often bait.
- **Test each search before you rely on it**, especially one that avoids dangerous waystone mods. Unidentified waystones
  hide their mods.
- **Character numbers are Path of Building's**, against its default enemy and settings. They're close to the game's
  tooltips but not always the same. The tips are rules of thumb, apart from capped resistances and requirements.
  Weapons are compared with the weapon set PoB uses, which is the first one unless you change it in PoB. The first
  comparison takes a few seconds while PoB loads. PoB stays loaded (about 300 MB) for 15 minutes after the last one.
- Toolbelt never reads or changes the game's memory. The only game file it reads is the log (`logs\Client.txt`), for
  the leveling companion, and it never writes to it.

## Your files

Settings, notes, saved searches and leveling notes are in `%APPDATA%\Exile Toolbelt 2` on your PC.

## Credits

- Character stats and damage are worked out by [Path of Building Community (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)
  (MIT licence), from your own install, run with [LuaJIT](https://luajit.org) (MIT licence).
- Average prices come from [poe.ninja](https://poe.ninja).
- Trade stat data, base types and unique art are adapted from [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2)
  (MIT licence), a fork of Awakened PoE Trade. The list of uniques comes from the PoE 2 trade site.
- Search builder and area data come from [RePoE](https://github.com/repoe-fork/repoe) (MIT code). The game text and data
  belong to Grinding Gear Games.
- Ads are blocked with [Ghostery's ad blocker](https://github.com/ghostery/adblocker) (MPL-2.0).
- The [Alegreya](https://github.com/huertatipografica/Alegreya) and
  [Alegreya Sans](https://github.com/huertatipografica/Alegreya-Sans) fonts are by Huerta Tipográfica (SIL Open Font
  License).

## Licence and code

Toolbelt's own code is under the [MIT licence](LICENSE). This doesn't cover Path of Exile 2's game text and data, which
belong to Grinding Gear Games, or the other projects and fonts listed in the credits. The code, and how to build it, is
in [`source`](source).

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
