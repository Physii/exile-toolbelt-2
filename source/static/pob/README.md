# Path of Building's calculations, for the Character tab

The Character tab shows Path of Building's own numbers for the character last imported in Path of Building (PoE2).
Toolbelt runs PoB's calculations from the user's PoB folder, without opening PoB. Nothing from PoB is copied into
Toolbelt, so PoB's updates (new game data, fixes) reach the Character tab by themselves.

- `character.lua` is PoB's `src/HeadlessWrapper.lua` (v0.23.1, MIT licence, see `PathOfBuilding-LICENSE.txt`) up to
  where it loads PoB, with Toolbelt's part at the end. That part imports the character from the JSON that GGG's
  character API sends and PoB saves as `poe_api_response.json`, then writes the stats and every skill's damage as JSON.
  `GetUserPath` points at a folder of Toolbelt's own, so PoB never reads or writes the user's PoB settings.
- `luajit.exe` is LuaJIT 2.1 (https://luajit.org, MIT licence, see `LuaJIT-COPYRIGHT.txt`), built from source
  (commit 63c8f1a9) as a plain console program linked to `lua51.dll`. PoB ships `lua51.dll` (LuaJIT) but no console
  program, so Toolbelt runs this one with PoB's folder as the working folder and on `PATH`, and it loads PoB's DLL.

Toolbelt runs it as `luajit.exe character.lua <character.json> <result.json>` (src/main/character.ts).

To compare items with the gear, it runs `luajit.exe character.lua <character.json> - serve`, which loads the character
once and then reads one request a line from stdin: `{"id", "text", "group", "part"}`, the item as the game copies it
and the main skill. For each slot the item fits, it works the character out with the item there, like PoB's "Equipping
this item will give you" tooltip, and answers on stdout with a line starting `@@` (PoB prints other things too). It
stops when its stdin closes, so it never outlives Toolbelt.

The Character tab's item workbench and upgrade finder send two more kinds of request to the same process:

- `{"kind": "mods", "slot", "mods"}`: `slot` is GGG's slot name (Gloves, Ring2…) and `mods` the item's mods as GGG's
  character data names them (`[{id, kind}]`, kind explicit, fractured or desecrated). GGG's mod ids are PoB's own, so
  PoB finds each in its mod data, matches it to its line on the item by wording, and answers with its tier (among the
  tiers the base can roll, best first), where it rolled in its range (0 to 1), and every family of mods the base can
  roll. So tiers and ranges always match the PoB doing the maths.
- `{"kind": "try", "slot", "mods", "variants"}`: each variant is `{remove: [i], set: [{i, id, roll}], add: [{id, roll}]}`
  (mods counted from 1). PoB copies the equipped item, takes those lines off, writes the new mods' lines at their roll
  with its own `itemLib.applyRange`, and works the character out with that item in the slot. It answers with the
  numbers before and with each variant, including the main skill's DPS. Each takes a few milliseconds.

Toolbelt works the character out at the level the game's log (Client.txt) last gave it, so `character.json` is copied
to `character-run.json` with that level before PoB reads it. Gear, gems and the passive tree come from the import.
