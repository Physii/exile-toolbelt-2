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
