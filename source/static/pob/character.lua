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

-- Loads PoB and imports the character. Returns the character, or nil and a problem.
local function loadBuild()
	local dkjson = require("dkjson")
	local f = assert(io.open(charFile, "r"))
	local data = dkjson.decode(f:read("*a"))
	f:close()
	local char = type(data) == "table" and (data.character or data)
	if type(char) ~= "table" or not char.equipment then
		return nil, "That file has no character in it."
	end

	dofile("Launch.lua")
	launch.CheckForUpdate = function() end -- PoB updates itself when it's opened
	mainObject.continuousIntegrationMode = nil
	runCallback("OnInit")
	runCallback("OnFrame")
	if mainObject.promptMsg then
		return nil, tostring(mainObject.promptMsg)
	end
	mainObject.main:SetMode("BUILD", false, "")
	runCallback("OnFrame")
	build = mainObject.main.modes["BUILD"]
	build.importTab:ImportPassiveTreeAndJewels(char)
	build.importTab:ImportItemsAndSkills(char)
	runCallback("OnFrame")
	build.calcsTab:BuildOutput()
	return char
end

local function run()
	local char, problem = loadBuild()
	if not char then return { error = problem } end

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
		stats = stats, skills = skills, guessed = guessed,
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
		local raw = (req.text or ""):gsub("\r", "")
		-- PoB 0.25 (PoE 2 1.0) makes items with new("Item"):Item(raw), and refuses the older new("Item", raw) at once.
		local ok, item = pcall(new, "Item", raw)
		if not ok then
			if not tostring(item):find("Extra argument", 1, true) then error(item, 0) end
			item = new("Item"):Item(raw)
		end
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

	for line in io.lines() do
		local req = dkjson.decode(line)
		if type(req) == "table" then
			local ok, result = pcall(compare, req)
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
