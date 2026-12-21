-- Path of Building's HeadlessWrapper.lua (https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2, MIT licence),
-- up to where it loads PoB, with Exile Toolbelt 2's import at the end.
-- This wrapper allows the program to run headless on any OS (in theory)
-- It can be run using a standard lua interpreter, although LuaJIT is preferable


-- Callbacks
local callbackTable = { }
local mainObject
function runCallback(name, ...)
	if callbackTable[name] then
		return callbackTable[name](...)
	elseif mainObject and mainObject[name] then
		return mainObject[name](mainObject, ...)
	end
end
function SetCallback(name, func)
	callbackTable[name] = func
end
function GetCallback(name)
	return callbackTable[name]
end
function SetMainObject(obj)
	mainObject = obj
end

-- Image Handles
local imageHandleClass = { }
imageHandleClass.__index = imageHandleClass
function NewImageHandle()
	return setmetatable({ }, imageHandleClass)
end
function imageHandleClass:Load(fileName, ...)
	self.valid = true
end
function imageHandleClass:Unload()
	self.valid = false
end
function imageHandleClass:IsValid()
	return self.valid
end
function imageHandleClass:SetLoadingPriority(pri) end
function imageHandleClass:ImageSize()
	return 1, 1
end

-- Rendering
function RenderInit(flag, ...) end
function GetScreenSize()
	return 1920, 1080
end
function GetScreenScale()
	return 1
end
function GetVirtualScreenSize()
	return GetScreenSize()
end
function GetDPIScaleOverridePercent()
	return 1
end
function SetDPIScaleOverridePercent(scale) end
function SetClearColor(r, g, b, a) end
function SetDrawLayer(layer, subLayer) end
function SetViewport(x, y, width, height) end
function SetDrawColor(r, g, b, a) end
function GetDrawColor(r, g, b, a) end
function DrawImage(imgHandle, left, top, width, height, tcLeft, tcTop, tcRight, tcBottom) end
function DrawImageQuad(imageHandle, x1, y1, x2, y2, x3, y3, x4, y4, s1, t1, s2, t2, s3, t3, s4, t4) end
function DrawString(left, top, align, height, font, text) end
function DrawStringWidth(height, font, text)
	return 1
end
function DrawStringCursorIndex(height, font, text, cursorX, cursorY)
	return 0
end
function StripEscapes(text)
	return text:gsub("%^%d",""):gsub("%^x%x%x%x%x%x%x","")
end
function GetAsyncCount()
	return 0
end

-- Search Handles
function NewFileSearch() end

-- General Functions
function SetWindowTitle(title) end
function GetCursorPos()
	return 0, 0
end
function SetCursorPos(x, y) end
function ShowCursor(doShow) end
function IsKeyDown(keyName) end
function Copy(text) end
function Paste() end
function Deflate(data)
	-- TODO: Might need this
	return ""
end
function Inflate(data)
	-- TODO: And this
	return ""
end
function GetTime()
	return 0
end
function GetScriptPath()
	return ""
end
function GetRuntimePath()
	return ""
end
function GetUserPath() -- Toolbelt: a folder of its own, so PoB never reads or writes your settings
	return os.getenv("TOOLBELT_POB_USER") or ""
end
function MakeDir(path) end
function RemoveDir(path) end
function SetWorkDir(path) end
function GetWorkDir()
	return ""
end
function LaunchSubScript(scriptText, funcList, subList, ...) end
function AbortSubScript(ssID) end
function IsSubScriptRunning(ssID) end
function LoadModule(fileName, ...)
	if not fileName:match("%.lua") then
		fileName = fileName .. ".lua"
	end
	local func, err = loadfile(fileName)
	if func then
		return func(...)
	else
		error("LoadModule() error loading '"..fileName.."': "..err)
	end
end
function PLoadModule(fileName, ...)
	if not fileName:match("%.lua") then
		fileName = fileName .. ".lua"
	end
	local func, err = loadfile(fileName)
	if func then
		return PCall(func, ...)
	else
		error("PLoadModule() error loading '"..fileName.."': "..err)
	end
end
function PCall(func, ...)
	local ret = { pcall(func, ...) }
	if ret[1] then
		table.remove(ret, 1)
		return nil, unpack(ret)
	else
		return ret[2]
	end
end
function ConPrintf(fmt, ...)
	-- Optional
	print(string.format(fmt, ...))
end
function ConPrintTable(tbl, noRecurse) end
function ConExecute(cmd) end
function ConClear() end
function SpawnProcess(cmdName, args) end
function OpenURL(url) end
function SetProfiling(isEnabled) end
function Restart() end
function Exit() end
function TakeScreenshot() end

---@return string? provider
---@return string? version
---@return number? status
function GetCloudProvider(fullPath)
	return nil, nil, nil
end

local l_require = require
function require(name)
	-- Hack to stop it looking for lcurl, which we don't really need
	if name == "lcurl.safe" then
		return
	end
	return l_require(name)
end



-- ---- Exile Toolbelt 2 ----
-- Everything above is Path of Building's HeadlessWrapper.lua (MIT licence), apart from GetUserPath. Below, it imports a
-- character from the JSON that GGG's character API sends (PoB saves its last one as poe_api_response.json), and
-- writes PoB's numbers for it as JSON. It only reads: PoB saves its settings when it closes, which never happens here.
-- Run from PoB's folder: luajit character.lua <character.json> <result.json>
-- Or, for a build someone shared (a Path of Building code, which Toolbelt has already unpacked to XML):
-- luajit character.lua <build.xml> <result.json> build
local charFile, outFile = arg[1], arg[2]
package.path = "lua/?.lua;lua/?/init.lua;" .. package.path
package.cpath = "./?.dll;" .. package.cpath

local function finish(result)
	local dkjson = require("dkjson")
	local f = assert(io.open(outFile, "w"))
	f:write(dkjson.encode(result))
	f:close()
end

local function num(v)
	if type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge then return v end
end

local STATS = {
	"Life", "LifeUnreserved", "EnergyShield", "Mana", "ManaUnreserved", "Spirit", "SpiritUnreserved", "SpiritReserved",
	"Armour", "Evasion", "PhysicalDamageReduction", "EvadeChance", "BlockChance", "SpellBlockChance", "DeflectChance",
	"FireResist", "ColdResist", "LightningResist", "ChaosResist",
	"FireResistOverCap", "ColdResistOverCap", "LightningResistOverCap", "ChaosResistOverCap",
	"EffectiveMovementSpeedMod", "TotalEHP", "LifeRegenRecovery", "ManaRegenRecovery", "EnergyShieldRecharge",
	"Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt", "StunThreshold", "AilmentThreshold",
	"LifeLeechGainRate", "ManaLeechGainRate",
}

-- PoB 0.25 (PoE 2 1.0) makes items with new("Item"):Item(raw), and refuses the older new("Item", raw) at once.
local function makeItem(raw)
	local ok, item = pcall(new, "Item", raw)
	if not ok then
		if not tostring(item):find("Extra argument", 1, true) then error(item, 0) end
		item = new("Item"):Item(raw)
	end
	return item
end

-- GGG's slot names to PoB's.
local POB_SLOT = {
	Weapon = "Weapon 1", Offhand = "Weapon 2", Weapon2 = "Weapon 1 Swap", Offhand2 = "Weapon 2 Swap", Helm = "Helmet",
	BodyArmour = "Body Armour", Gloves = "Gloves", Boots = "Boots", Amulet = "Amulet", Ring = "Ring 1", Ring2 = "Ring 2",
	Belt = "Belt",
}

-- Items equipped in Toolbelt since the import ("I equipped this"), as the game copied them, by GGG's slot name.
local function equipItems(equip)
	if type(equip) ~= "table" then return { } end
	local items = build.itemsTab
	local done = { }
	for slot, text in pairs(equip) do
		local pobSlot = POB_SLOT[slot] and items.slots[POB_SLOT[slot]]
		if pobSlot and type(text) == "string" then
			local ok, item = pcall(makeItem, (text:gsub("\r", "")))
			if ok and item and item.base then
				items:AddItem(item, true)
				pobSlot:SetSelItemId(item.id)
				done[slot] = true
			end
		end
	end
	items:PopulateSlots()
	build.buildFlag = true
	return done
end

-- Starts PoB. Returns a problem, if it has one.
local function startPob()
	dofile("Launch.lua")
	launch.CheckForUpdate = function() end -- PoB updates itself when it's opened
	mainObject.continuousIntegrationMode = nil
	runCallback("OnInit")
	runCallback("OnFrame")
	if mainObject.promptMsg then return tostring(mainObject.promptMsg) end
end

-- Loads a build as Path of Building saves it, the way its own "Import from code" does.
local function loadXml()
	local f = assert(io.open(charFile, "rb"))
	local xml = f:read("*a")
	f:close()
	if not xml:find("<PathOfBuilding2", 1, true) then
		return nil, "That isn't a Path of Building (PoE 2) build."
	end
	local problem = startPob()
	if problem then return nil, problem end
	mainObject.main:SetMode("BUILD", false, "Compared build", xml)
	runCallback("OnFrame")
	build = mainObject.main.modes["BUILD"]
	if mainObject.promptMsg or not build or not build.spec then
		return nil, mainObject.promptMsg and tostring(mainObject.promptMsg) or "Path of Building couldn't open this build."
	end
	runCallback("OnFrame")
	build.calcsTab:BuildOutput()
	return { }, { }
end

-- Loads PoB and imports the character. Returns the character and the slots equipped in Toolbelt, or nil and a problem.
local function loadBuild()
	if arg[3] == "build" then return loadXml() end
	local dkjson = require("dkjson")
	local f = assert(io.open(charFile, "r"))
	local data = dkjson.decode(f:read("*a"))
	f:close()
	local char = type(data) == "table" and (data.character or data)
	if type(char) ~= "table" or not char.equipment then
		return nil, "That file has no character in it."
	end

	local problem = startPob()
	if problem then return nil, problem end
	mainObject.main:SetMode("BUILD", false, "")
	runCallback("OnFrame")
	build = mainObject.main.modes["BUILD"]
	build.importTab:ImportPassiveTreeAndJewels(char)
	build.importTab:ImportItemsAndSkills(char)
	runCallback("OnFrame")
	local equipped = equipItems(data.toolbelt and data.toolbelt.equip)
	runCallback("OnFrame")
	build.calcsTab:BuildOutput()
	return char, equipped
end

-- The allocated keystones' names, sorted.
local function keystones()
	local out = { }
	for _, node in pairs(build.spec and build.spec.allocNodes or { }) do
		if node.type == "Keystone" and node.dn then table.insert(out, node.dn) end
	end
	table.sort(out)
	return out
end

-- The unique items worn (not the weapon swap's), sorted.
local function uniques()
	local out, seen = { }, { }
	local items = build.itemsTab
	local second = items.activeItemSet and items.activeItemSet.useSecondWeaponSet and 2 or 1
	for slotName, slot in pairs(items.slots) do
		local item = items.items[slot.selItemId]
		if item and item.rarity == "UNIQUE" and not slot.inactive and (not slot.weaponSet or slot.weaponSet == second) then
			local name = item.title or item.name
			if name and not seen[name] then
				seen[name] = true
				table.insert(out, name)
			end
		end
	end
	table.sort(out)
	return out
end

local function run()
	local char, problem = loadBuild()
	if not char then return { error = problem } end
	local equipped = problem

	local out = build.calcsTab.mainOutput
	local stats = { }
	for _, key in ipairs(STATS) do stats[key] = num(out[key]) end
	local db = build.calcsTab.mainEnv and build.calcsTab.mainEnv.player and build.calcsTab.mainEnv.player.modDB
	for _, element in ipairs({ "Fire", "Cold", "Lightning", "Chaos" }) do
		local ok, max = pcall(function()
			return db:Override(nil, element .. "ResistMax")
				or db:Sum("BASE", nil, element .. "ResistMax", element ~= "Chaos" and "ElementalResistMax" or nil)
		end)
		if ok and num(max) then stats[element .. "ResistMax"] = math.min(max, 90) end
	end

	local skills = { }
	local guessed = build.mainSocketGroup
	for i, group in ipairs(build.skillsTab.socketGroupList) do
		if group.enabled ~= false and group.displaySkillList and #group.displaySkillList > 0 then
			local chosen = group.mainActiveSkill
			local gems = { }
			for _, gem in ipairs(group.gemList) do
				if gem.enabled ~= false and gem.gemData then
					local effect = gem.gemData.grantedEffect
					table.insert(gems, { name = gem.nameSpec, level = num(gem.level), quality = num(gem.quality),
						support = effect and effect.support and true or false })
				end
			end
			for j, active in ipairs(group.displaySkillList) do
				build.mainSocketGroup = i
				group.mainActiveSkill = j
				build.calcsTab:BuildOutput()
				local o = build.calcsTab.mainOutput
				local effect = active.activeEffect and active.activeEffect.grantedEffect
				local types = effect and effect.skillTypes or { }
				table.insert(skills, {
					group = i, part = j, name = effect and effect.name or group.displayLabel, label = group.displayLabel,
					slot = group.slot, gems = gems,
					attack = types[SkillType.Attack] and true or false, spell = types[SkillType.Spell] and true or false,
					minion = (types[SkillType.Minion] or types[SkillType.CreatesMinion]) and true or false,
					dps = num(o.CombinedDPS), hitDps = num(o.TotalDPS), hit = num(o.AverageHit), speed = num(o.Speed),
					crit = num(o.CritChance), critMulti = num(o.CritMultiplier), hitChance = num(o.HitChance),
					dot = num(o.TotalDot), ignite = num(o.IgniteDPS), bleed = num(o.BleedDPS), poison = num(o.PoisonDPS),
					minionDps = o.Minion and num(o.Minion.CombinedDPS), manaCost = num(o.ManaCost),
					manaPerSecond = num(o.ManaPerSecondCost), cooldown = num(o.Cooldown),
				})
			end
			group.mainActiveSkill = chosen
		end
	end
	build.mainSocketGroup = guessed

	return {
		pob = launch.versionNumber,
		character = { name = char.name, league = char.league, level = num(build.characterLevel) or num(char.level),
			class = build.spec.curClassName, ascendancy = build.spec.curAscendClassName },
		stats = stats, skills = skills, guessed = guessed, keystones = keystones(), uniques = uniques(), equipped = next(equipped) and equipped or nil,
	}
end

-- ---- Comparing items: luajit character.lua <character.json> - serve ----
-- Loads the character once, then reads one request a line from stdin: {"id", "text" (an item as the game copies it),
-- "group" and "part" (the main skill)}. For each slot the item fits, PoB works out the character with the item there
-- instead, just like its own "Equipping this item will give you" tooltip. Answers are stdout lines starting "@@", as
-- PoB prints other things too.

-- The numbers Toolbelt sums up itself. PoB's own list of changes comes as lines too.
local KEYS = {
	"Life", "EnergyShield", "Mana", "Spirit", "SpiritUnreserved", "Armour", "Evasion", "TotalEHP", "BlockChance", "EffectiveMovementSpeedMod",
	"FireResist", "ColdResist", "LightningResist", "ChaosResist", "Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt",
}

local function damage(o)
	if not o then return nil end
	local own = num(o.CombinedDPS) or 0
	local minion = o.Minion and num(o.Minion.CombinedDPS) or 0
	return math.max(own, minion)
end

local function serve()
	local dkjson = require("dkjson")
	local function answer(t)
		io.write("@@", dkjson.encode(t), "\n")
		io.flush()
	end
	local char, problem = loadBuild()
	if not char then
		answer({ error = problem })
		return
	end
	answer({ ready = true })

	local function useSkill(group, part)
		local g = build.skillsTab.socketGroupList[group or 0]
		if not g then return end
		if build.mainSocketGroup ~= group or g.mainActiveSkill ~= part then
			build.mainSocketGroup = group
			g.mainActiveSkill = part or 1
			build.calcsTab:BuildOutput()
		end
	end

	local function compare(req)
		useSkill(req.group, req.part)
		local item = makeItem((req.text or ""):gsub("\r", ""))
		if not item.base then return { error = "Path of Building doesn't know this item." } end
		local items = build.itemsTab
		local calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
		local second = items.activeItemSet.useSecondWeaponSet and 2 or 1
		local slots = { }
		for slotName, slot in pairs(items.slots) do
			if items:IsItemValidForSlot(item, slotName) and not slot.inactive and (not slot.weaponSet or slot.weaponSet == second)
				and slot.shown() and not slot.nodeId then
				table.insert(slots, slot)
			end
		end
		table.sort(slots, function(a, b) return a.slotName < b.slotName end)
		local out = { }
		for _, slot in ipairs(slots) do
			local old = items.items[slot.selItemId]
			local output = calcFunc({ repSlotName = slot.slotName, repItem = item })
			local lines = { }
			local tip = { AddLine = function(_, _, text)
				for line in tostring(text):gmatch("[^\n]+") do
					local shown = StripEscapes(line)
					if shown ~= "" then
						local good
						if line:find(colorCodes.POSITIVE, 1, true) then good = true
						elseif line:find(colorCodes.NEGATIVE, 1, true) then good = false end
						table.insert(lines, { text = shown, good = good })
					end
				end
			end, AddSeparator = function() end }
			build:AddStatComparesToTooltip(tip, calcBase, output, "")
			local before, after = { }, { }
			for _, key in ipairs(KEYS) do
				before[key] = num(calcBase[key])
				after[key] = num(output[key])
			end
			before.Damage = damage(calcBase)
			after.Damage = damage(output)
			table.insert(out, {
				slot = slot.slotName, label = slot.label or slot.slotName,
				replacing = old and { name = old.name, rarity = old.rarity } or nil,
				lines = lines, before = before, after = after,
			})
		end
		return { item = { name = item.name, rarity = item.rarity, base = item.baseName }, slots = out }
	end

	-- ---- What-if: an equipped item with its mods changed ----
	-- Mods are found by the ids GGG's character data gives them (the same ids as PoB's mod data), and their lines on
	-- the item by wording. Tiers and what else can roll come from PoB's own mod data, so they match its numbers.

	--- "+(85-99) to maximum Life" and "+92 to maximum Life" both become "# to maximum life".
	local function keyOf(line)
		return (line:gsub("%(%-?%d+%.?%d*%-%-?%d+%.?%d*%)", "#"):gsub("%d+%.?%d*", "#"):gsub("[%+%-]#", "#"):lower())
	end

	--- Where an item's line sits in its mod's range, from 0 (lowest roll) to 1 (highest), or nil for a fixed value.
	local function rollOf(template, actual)
		local ranges = { }
		local t = template:gsub("%((%-?%d+%.?%d*)%-(%-?%d+%.?%d*)%)", function(a, b)
			table.insert(ranges, { tonumber(a), tonumber(b) })
			return "\1"
		end)
		local tokens = { }
		local i = 1
		while true do
			local s1 = t:find("\1", i, true)
			local s2, e2 = t:find("%d+%.?%d*", i)
			if not s1 and not s2 then break end
			if s1 and (not s2 or s1 < s2) then
				table.insert(tokens, true)
				i = s1 + 1
			else
				table.insert(tokens, false)
				i = e2 + 1
			end
		end
		local values = { }
		for n in actual:gmatch("%d+%.?%d*") do table.insert(values, tonumber(n)) end
		local sum, count, r = 0, 0, 0
		for k, isRange in ipairs(tokens) do
			if isRange then
				r = r + 1
				local a, b, v = ranges[r][1], ranges[r][2], values[k]
				if v and a ~= b then
					sum = sum + math.max(0, math.min(1, (v - a) / (b - a)))
					count = count + 1
				end
			end
		end
		if count > 0 then return sum / count end
	end

	--- Whether each number on an item's line is inside its mod's range, which tells a mod's tiers apart.
	local function inRange(template, actual)
		local ranges = { }
		local t = template:gsub("%((%-?%d+%.?%d*)%-(%-?%d+%.?%d*)%)", function(x, y)
			table.insert(ranges, { math.abs(tonumber(x)), math.abs(tonumber(y)) })
			return "\1"
		end)
		if #ranges == 0 then return true end
		local tokens, i = { }, 1
		while true do
			local s1 = t:find("\1", i, true)
			local s2, e2 = t:find("%d+%.?%d*", i)
			if not s1 and not s2 then break end
			if s1 and (not s2 or s1 < s2) then
				table.insert(tokens, true)
				i = s1 + 1
			else
				table.insert(tokens, false)
				i = e2 + 1
			end
		end
		local values = { }
		for n in actual:gmatch("%d+%.?%d*") do table.insert(values, tonumber(n)) end
		local r = 0
		for k, isRange in ipairs(tokens) do
			if isRange then
				r = r + 1
				local lo, hi, v = math.min(ranges[r][1], ranges[r][2]), math.max(ranges[r][1], ranges[r][2]), values[k]
				if not v or v < lo - 1e-6 or v > hi + 1e-6 then return false end
			end
		end
		return true
	end

	--- Mods for an item that came from text rather than GGG's data: each line matched to the tier whose range it's in.
	local function guessRefs(item)
		local cands = { }
		for id, m in pairs(item.affixes or { }) do
			if (m.type == "Prefix" or m.type == "Suffix") and m[1] and item:GetModSpawnWeight(m) > 0 then
				table.insert(cands, { id = id, m = m })
			end
		end
		table.sort(cands, function(a, b)
			if #a.m ~= #b.m then return #a.m > #b.m end
			if (a.m.level or 1) ~= (b.m.level or 1) then return (a.m.level or 1) > (b.m.level or 1) end
			return a.id < b.id
		end)
		local used, refs = { }, { }
		for _, c in ipairs(cands) do
			local picks = { }
			for _, template in ipairs(c.m) do
				local key = keyOf(template)
				for j, line in ipairs(item.explicitModLines) do
					if not used[j] and not picks[j] and keyOf(line.line) == key and inRange(template, line.line) then
						picks[j] = line
						break
					end
				end
			end
			local count, fractured = 0, false
			for _, line in pairs(picks) do count = count + 1; fractured = fractured or line.fractured end
			if count == #c.m then
				for j in pairs(picks) do used[j] = true end
				table.insert(refs, { id = c.id, kind = fractured and "fractured" or "explicit" })
			end
		end
		return refs
	end

	local function linesOf(mod)
		local lines = { }
		for _, line in ipairs(mod) do table.insert(lines, line) end
		return lines
	end

	-- Each slot's item, its mods, and the families of mods its base can roll, worked out once.
	local analysed = { }
	local function analyse(slot, mods)
		local cached = analysed[slot]
		if cached then return cached end
		local items = build.itemsTab
		local pobSlot = items.slots[POB_SLOT[slot] or slot]
		local item = pobSlot and items.items[pobSlot.selItemId]
		if not item then error("There's no item in that slot.", 0) end
		local affixes = item.affixes or { }
		-- An item equipped in Toolbelt has no mod ids from GGG, so they're worked out from its lines.
		if type(mods) ~= "table" or #mods == 0 then mods = guessRefs(item) end

		-- Families: the tiers of one mod that this base can roll, best (highest level) first.
		local families, familyOf = { }, { }
		for id, m in pairs(affixes) do
			if (m.type == "Prefix" or m.type == "Suffix") and m[1] and item:GetModSpawnWeight(m) > 0 then
				local key = m.type .. "|" .. (m.group or id) .. "|" .. keyOf(m[1]) .. "|" .. #m
				local fam = familyOf[key]
				if not fam then
					fam = { key = key, type = m.type, group = m.group or id, tiers = { } }
					familyOf[key] = fam
					table.insert(families, fam)
				end
				table.insert(fam.tiers, { id = id, level = m.level or 1, lines = linesOf(m) })
			end
		end
		for _, fam in ipairs(families) do
			table.sort(fam.tiers, function(a, b) return a.level > b.level or (a.level == b.level and a.id < b.id) end)
		end
		table.sort(families, function(a, b) return a.key < b.key end)

		-- The item's own mods, matched to its lines.
		local used = { }
		local out = { }
		local groups = { }
		for i, ref in ipairs(mods or { }) do
			local m = affixes[ref.id]
			local entry = { id = ref.id, kind = ref.kind, lines = { } }
			if m and m[1] then
				entry.type = m.type
				groups[m.group or ref.id] = true
				local matched, rolls = { }, { }
				for _, template in ipairs(m) do
					local key = keyOf(template)
					for j, line in ipairs(item.explicitModLines) do
						if not used[j] and keyOf(line.line) == key then
							used[j] = true
							table.insert(matched, line.line)
							local r = rollOf(template, line.line)
							if r then table.insert(rolls, r) end
							break
						end
					end
				end
				if #matched == #m then
					entry.lines = matched
					entry.editable = true
					local sum = 0
					for _, r in ipairs(rolls) do sum = sum + r end
					entry.roll = #rolls > 0 and sum / #rolls or nil
					local fam = familyOf[(m.type) .. "|" .. (m.group or ref.id) .. "|" .. keyOf(m[1]) .. "|" .. #m]
					if fam then
						entry.family = fam.key
						for t, tier in ipairs(fam.tiers) do
							if tier.id == ref.id then entry.tier = t end
						end
					end
				else
					-- Give back the lines matched so far, so another mod can have them.
					for j, line in ipairs(item.explicitModLines) do
						for _, text in ipairs(matched) do
							if line.line == text then used[j] = nil end
						end
					end
				end
			end
			table.insert(out, entry)
		end
		-- Lines no known mod accounts for, such as a unique's or an essence's.
		local other = { }
		for j, line in ipairs(item.explicitModLines) do
			if not used[j] then table.insert(other, line.line) end
		end

		local limit = item.rarity == "RARE" and 3 or item.rarity == "MAGIC" and 1 or 0
		cached = {
			item = item, mods = out, other = other, families = families, familyOf = familyOf, groups = groups, slot = pobSlot.slotName,
			limit = limit,
		}
		analysed[slot] = cached
		return cached
	end

	-- { kind = "mods", slot, mods = [{ id, kind }] }: the item's mods with their tier and roll, and what else can roll.
	local function describe(req)
		local info = analyse(req.slot, req.mods)
		local families = { }
		for _, fam in ipairs(info.families) do
			local onItem = info.groups[fam.group]
			local needed = false
			for _, m in ipairs(info.mods) do
				if m.family == fam.key then needed = true end
			end
			if needed or not onItem then
				table.insert(families, { key = fam.key, type = fam.type, group = fam.group, onItem = onItem or nil, tiers = fam.tiers })
			end
		end
		local item = info.item
		return {
			slot = req.slot,
			item = { name = item.name, base = item.baseName, rarity = item.rarity, ilvl = item.itemLevel, limit = info.limit },
			mods = info.mods, other = info.other, families = families,
		}
	end

	--- The item with one set of changes: { remove = [mod index], set = [{ i, id, roll }], add = [{ id, roll }] }.
	local function variant(info, v)
		local item = makeItem(info.item:BuildRaw())
		local drop = { }
		local function dropMod(i)
			local m = info.mods[i]
			if not (m and m.editable) then error("That mod can't be changed.", 0) end
			for _, text in ipairs(m.lines) do drop[text] = (drop[text] or 0) + 1 end
		end
		for _, i in ipairs(v.remove or { }) do dropMod(i) end
		for _, s in ipairs(v.set or { }) do dropMod(s.i) end
		local kept = { }
		for _, line in ipairs(item.explicitModLines) do
			if (drop[line.line] or 0) > 0 then
				drop[line.line] = drop[line.line] - 1
			else
				table.insert(kept, line)
			end
		end
		local function addMod(id, roll, fractured)
			local m = item.affixes and item.affixes[id]
			if not m then error("Path of Building doesn't know the mod " .. tostring(id) .. ".", 0) end
			for _, line in ipairs(m) do
				local modLine = { line = itemLib.applyRange(line, roll or 0.5), modTags = m.modTags or { }, fractured = fractured }
				modLine[m.type:lower()] = true
				table.insert(kept, modLine)
			end
		end
		for _, s in ipairs(v.set or { }) do addMod(s.id, s.roll, info.mods[s.i].kind == "fractured" or nil) end
		for _, a in ipairs(v.add or { }) do addMod(a.id, a.roll) end
		item.explicitModLines = kept
		item:BuildAndParseRaw()
		return item
	end

	local function pick(o)
		local t = { }
		for _, key in ipairs(KEYS) do t[key] = num(o[key]) end
		t.Damage = damage(o)
		return t
	end

	-- { kind = "try", slot, mods, group, part, variants = [...] }: the character's numbers with each changed item.
	local function try(req)
		useSkill(req.group, req.part)
		local info = analyse(req.slot, req.mods)
		local calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
		local results = { }
		for i, v in ipairs(req.variants or { }) do
			local ok, res = pcall(function()
				local item = variant(info, v)
				local t = pick(calcFunc({ repSlotName = info.slot, repItem = item }))
				if v.lines then
					t.lines = { }
					for _, line in ipairs(item.explicitModLines) do table.insert(t.lines, line.line) end
				end
				return t
			end)
			results[i] = ok and res or { error = tostring(res) }
		end
		return { before = pick(calcBase), results = results }
	end

	local HANDLERS = { mods = describe, try = try }
	for line in io.lines() do
		local req = dkjson.decode(line)
		if type(req) == "table" then
			local ok, result = pcall(HANDLERS[req.kind] or compare, req)
			if not ok then result = { error = tostring(result) } end
			result.id = req.id
			answer(result)
		end
	end
end

if arg[3] == "serve" then
	local ok, err = pcall(serve)
	if not ok then
		io.write("@@", require("dkjson").encode({ error = tostring(err) }), "\n")
		io.flush()
	end
else
	local ok, result = pcall(run)
	finish(ok and result or { error = tostring(result) })
end
