import type { AreaData, Leveling } from './client-log.ts';
import type { PriceAlert } from './alerts.ts';
import type { Checked } from './session.ts';
import type { CharacterState } from './character.ts';
import type { Edit, ItemMods, Tried } from './workbench.ts';
import type { Comparison, Compared } from './compare.ts';
import type { RegexData } from './regex.ts';
import type { BuildsState } from './builds.ts';

export interface Category { type: string; label: string; group: string; source: 'exchange' | 'stash' }

export interface Row {
  name: string; icon?: string; chaos: number; divine?: number; change?: number; spark?: (number | null)[];
  listings?: number; volume?: number; detail?: string; lowConfidence?: boolean;
}

export interface Catalog { leagues: string[]; categories: Category[] }
/** fetchedAt is when poe.ninja made these prices. */
export interface Prices { rows: Row[]; divineInChaos?: number; fetchedAt: number; stale?: boolean }

export interface Item {
  itemClass: string; rarity: string; name: string; baseType: string;
  itemLevel?: number; sockets: number; gemLevel?: number; quality: number; stack: number;
  corrupted: boolean; identified: boolean;
}

/** One thing to search for: a mod, a defence, or an on/off chip such as "Corrupted". */
export interface Filter {
  label: string; tags: string[]; on: boolean;
  tier?: number;
  /** What the mod can roll, such as "57 to 63". */
  roll?: string;
  min?: number; max?: number;
  /** Shown as an on/off chip, without number boxes. */
  chip?: boolean;
  /** Worked out rather than written on the item, or the same on every copy, so it starts hidden and unticked. */
  extra?: boolean;
  /** The stat has no number to search for. */
  flag?: boolean;
  /** The trade site counts this stat the other way round (negative numbers). */
  flip?: boolean;
  /** Trade stat ids. With more than one, an item needs any one of them. */
  ids?: string[];
  /** Or a trade filter, such as ['armour_filters', 'es']. */
  path?: [group: string, key: string];
  option?: string;
}

export interface SearchPreset {
  name: string;
  /** A unique's name. */
  title?: string;
  type?: string; variant?: string; category?: string; categoryName?: string; rarity?: string;
  filters: Filter[];
}

export interface SearchForm {
  presets: SearchPreset[];
  /** Mods with no matching trade stat, so they can't be searched. */
  unknown: string[];
  /** The trade site's name for something sold in bulk. It has no presets. */
  bulk?: string;
  /** For an unidentified unique: every unique on its base as [name, art], priced or not. */
  uniques?: [name: string, icon: string][];
}

/** Instant buyout only, anything you can buy now, or everything including offline sellers. */
export type ListingStatus = 'securable' | 'available' | 'any';

export interface CheckResult {
  /** The same number means the same check with more filled in. */
  id?: number;
  /** Still looking up the price. */
  loading?: boolean;
  /** The league to search. Missing if it isn't known yet. */
  league?: string;
  search?: SearchForm;
  item?: Item;
  /** Prices that match this exact item. */
  exact: Row[];
  /** Same item but another version (base, roll). */
  other: Row[];
  divineInChaos?: number;
  tradeUrl?: string;
  wikiUrl?: string;
  message?: string;
  /** Path of Building is comparing it with the character's gear. */
  comparing?: boolean;
  compare?: Compared;
}

export interface Hotkeys { panel: string; check: string; wiki: string; bar: string }
export interface QuickSearch { name: string; text: string }
export interface QuickGroup { name: string; searches: QuickSearch[] }
export interface NamedText { name: string; text: string }
export interface Watched { type: string; name: string; detail?: string }
export interface Rect { x: number; y: number; width: number; height: number }

export interface Settings {
  version: number;
  league: string; opacity: number; hotkeys: Hotkeys;
  /** Only used by older versions. These are files now (src/main/library.ts). */
  notes: string;
  regexes: NamedText[];
  links: NamedText[]; watchlist: Watched[];
  /** Alert when a watched price moves this many percent (see ALERT_STEPS). 0 is off. */
  priceAlert: number;
  /** Whether to ask before downloading an update, or download it and install it when Toolbelt closes. */
  updates: 'ask' | 'auto';
  /** Hide the panel when another app, such as the game, is clicked. */
  hideOnClickAway: boolean;
  /** The user has read the note about where live listings come from. */
  readListingsNote: boolean;
  /** Path of Exile 2's Client.txt, or '' to find it. */
  clientLog: string;
  /** Show the leveling strip over the game. */
  showStrip: boolean;
  /** Path of Building (PoE2)'s folder, or '' to find it. */
  pobPath: string;
  /** The skill chosen on the Character tab, by character name. */
  mainSkills: Record<string, string>;
  bounds?: Rect;
  /** The quick bar's groups (undefined until it's first set up), whether it's turned on, and where it was dragged to. */
  quickBar?: QuickGroup[];
  barShown: boolean;
  barPosition?: { x: number; y: number };
  /** The stream overlay (src/main/overlay.ts): on or off, its port on 127.0.0.1, which numbers it shows, and how. */
  overlay: boolean;
  overlayPort: number;
  overlayShow: string[];
  overlayLayout: 'row' | 'column';
  /** The first-run setup page has been finished or skipped. */
  setupDone: boolean;
}

export type SettingsPatch = Partial<Omit<Settings, 'bounds' | 'version' | 'barShown' | 'barPosition'>>;
export interface UpdateState {
  status: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'error' | 'dev';
  /** This version, and the newest one on GitHub when there is one. */
  version: string; latest?: string;
  percent?: number; error?: string; checkedAt?: number;
}

export interface SettingsState { settings: Settings; failedHotkeys: string[] }
export type ToolAction = 'back' | 'forward' | 'reload' | 'home';
export interface ToolsState {
  /** The tool or page being shown, and every one that's open. */
  active: string; open: string[];
  /** Open pages that aren't tools. */
  pages: { id: string; name: string }[];
  url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; hasHome: boolean;
  error?: string; message?: string;
}

export type ListingsRequest =
  | { kind: 'items'; league: string; query: object }
  | { kind: 'bulk'; league: string; want: string; have: 'exalted' | 'divine'; status: 'online' | 'any' };

export interface Listing {
  price: string;
  /** More about the price, such as "1 ex for 5". */
  note?: string;
  /** Item level, gem level and quality, or stock. */
  detail: string;
  corrupted: boolean;
  /** When it was listed. */
  listed: string;
  seller: 'Instant' | 'Online' | 'AFK' | 'Offline';
  /** How many of these the seller has listed. */
  count: number;
}

export interface ListingsPage { id: string; total: number; listings: Listing[]; more: boolean }

/** A folder, or a note or saved search. Paths look like "Crafting/Boots.md" (see note-paths.ts). */
export interface FileEntry { path: string; folder: boolean }
export interface FileMatch {
  path: string;
  /** The first line that matches, for notes. */
  line: string;
}
export type LibraryKind = 'notes' | 'regexes';

export interface Api {
  catalog(): Promise<Catalog>;
  prices(type: string): Promise<Prices>;
  checkText(text: string): Promise<CheckResult>;
  getSettings(): Promise<SettingsState>;
  saveSettings(patch: SettingsPatch): Promise<SettingsState>;
  copy(text: string): Promise<void>;
  /** Types a search into the game's open search box. */
  pasteSearch(text: string): Promise<void>;
  /** Shows a tool, or a page that's already open, without reloading it. */
  openTool(id: string): Promise<void>;
  /** Opens a link in a lookup page, leaving every tool's page alone. */
  lookUp(url: string): Promise<void>;
  closeTool(id: string): Promise<void>;
  toolAction(action: ToolAction): Promise<void>;
  /** Where the tool's page goes, or null to hide it. */
  toolsBounds(rect: Rect | null): Promise<void>;
  openExternal(url: string): Promise<void>;
  /** The price panel's content height, so its window can fit it. Null = as tall as the game. */
  popupSize(height: number | null): Promise<void>;
  /** Live listings. Only call these when the user asks. */
  searchListings(request: ListingsRequest): Promise<ListingsPage>;
  moreListings(id: string): Promise<ListingsPage>;
  listFiles(kind: LibraryKind): Promise<FileEntry[]>;
  readFile(kind: LibraryKind, path: string): Promise<string>;
  /** `was` is the text it was based on. Returns the file's path, which is a copy's if another app changed it. */
  saveFile(kind: LibraryKind, path: string, text: string, was: string): Promise<string>;
  /** Makes a file or folder with a spare name, and returns its path. */
  createFile(kind: LibraryKind, parent: string, folder: boolean, name?: string, text?: string): Promise<string>;
  /** Moves or renames a file or folder, and returns its new path. */
  moveFile(kind: LibraryKind, path: string, parent: string, name: string): Promise<string>;
  /** Moves a file or folder to the Recycle Bin. */
  deleteFile(kind: LibraryKind, path: string): Promise<void>;
  searchFiles(kind: LibraryKind, query: string): Promise<FileMatch[]>;
  openFolder(kind: LibraryKind): Promise<void>;
  /** The modifiers and names for the search builder. */
  regexData(): Promise<RegexData>;
  areaData(): Promise<AreaData>;
  getLeveling(): Promise<LevelingState>;
  setZoneNote(area: string, text: string): Promise<void>;
  levelingRun(action: 'start' | 'reset' | 'finish'): Promise<void>;
  findLog(): Promise<void>;
  /** Ticks or unticks a check on a character's endgame checklist. */
  endgameTick(name: string, key: string, on: boolean): Promise<void>;
  onLeveling(cb: (state: LevelingState) => void): void;
  getChecked(): Promise<Checked[]>;
  getCharacter(): Promise<CharacterState>;
  refreshCharacter(): Promise<void>;
  openPob(): Promise<void>;
  /** Looks for Path of Building again, if there's no character yet. */
  findCharacter(): Promise<CharacterState>;
  /** Asks where Path of Building-PoE2.exe is. Its folder, or nothing if cancelled. */
  choosePob(): Promise<string | undefined>;
  onCharacter(cb: (state: CharacterState) => void): void;
  /** Compares an item, as the game copies it, with the character's gear. */
  compareItem(text: string): Promise<Compared>;
  /** The item in a slot with its mods' tiers and rolls, and what else its base can roll (src/shared/workbench.ts). */
  characterMods(slot: string): Promise<ItemMods | { error: string }>;
  /** The character's numbers with the item in a slot changed in each of these ways. */
  characterTry(slot: string, edits: Edit[]): Promise<Tried>;
  /** The last item compared, from a price check or pasted on the Character tab. */
  getCompared(): Promise<Compared | undefined>;
  /** "I equipped this": puts the item last compared (made at `at`) in one of its slots, in Toolbelt's copy of the character. */
  equipCompared(at: number, slot: string): Promise<void>;
  /** Takes an item equipped in Toolbelt out again, back to the imported one. */
  unequip(slot: string): Promise<void>;
  onCompared(cb: (c: Compared) => void): void;
  clearChecked(): Promise<void>;
  onChecked(cb: (list: Checked[]) => void): void;
  /** Watchlist price alerts, newest first. */
  getPriceAlerts(): Promise<PriceAlert[]>;
  onPriceAlerts(cb: (list: PriceAlert[]) => void): void;
  getUpdate(): Promise<UpdateState>;
  checkUpdate(): Promise<UpdateState>;
  downloadUpdate(): Promise<UpdateState>;
  installUpdate(): Promise<void>;
  onUpdate(cb: (s: UpdateState) => void): void;
  hide(): Promise<void>;
  /** The quick bar's size, so its window can fit it. */
  barSize(width: number, height: number): Promise<void>;
  /** Saved settings, whenever they change. */
  onSettings(cb: (s: SettingsState) => void): void;
  onTools(cb: (s: ToolsState) => void): void;
  onShowTab(cb: (tab: string) => void): void;
  onCheck(cb: (r: CheckResult) => void): void;
  /** Whether the stream overlay is running, or why it isn't. */
  overlayStatus(): Promise<{ running: boolean; problem?: string }>;
  getBuilds(): Promise<BuildsState>;
  /** Adds a build from a Path of Building code or a link to one. */
  addBuild(text: string, name?: string): Promise<{ id?: string; error?: string }>;
  removeBuild(id: string): Promise<void>;
  renameBuild(id: string, name: string): Promise<void>;
  onBuilds(cb: (state: BuildsState) => void): void;
}

/** What the leveling companion knows. */
export interface LevelingState {
  logPath?: string;
  /** Why it isn't following the log. */
  problem?: string;
  leveling: Leveling;
  /** The user's note for each area id. */
  notes: Record<string, string>;
  /** The endgame checklist's ticks, by character name and check (src/shared/endgame.ts). */
  ticks: Record<string, Record<string, number>>;
}
