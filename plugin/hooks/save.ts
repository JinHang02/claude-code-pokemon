import { FRIENDSHIP_MS } from './evolution'
import { DEFAULT_EVOLUTION_STYLE, isEvolutionStyle } from './evolution-style'
import type { EvolutionStyle } from './evolution-style'
import { isRegion } from './region'
import type { Region } from './region'
import type { Stage, Time, Way } from './evolution'
import { isItemId, itemById, itemName, ITEMS, MAX_BAG, TABS, withArticle } from './items'
import type { Item } from './items'
import { loadFriendship } from './friendship'
import {
  isObject,
  keptJourney,
  loadJourney,
  regionById,
  TRAVEL_REGIONS,
  seenIn,
  speciesIn,
  unlockedOf,
} from './travel-regions'
import type { Journey } from './travel-regions'

export type Size = 'auto' | 'normal' | 'small'
// `manual`: a Pokémon that can evolve waits for /pokemon evolve; `auto`: it evolves by itself straight away.
export type Evolution = 'manual' | 'auto'

export type Member = {
  // Tells apart two members of the same species (an evolution can lead to one already in the party).
  id: string
  species: string
  form: string
  isShiny: boolean
  xp: number
  evolutions: number
  // What it evolves into and how, as in the games; [] at a final stage, absent until looked up.
  next?: Stage[]
  // The one item it holds, as in the games: an Everstone stops it evolving.
  heldItem?: string
  // Time in the party while Claude Code was open: friendship evolutions come from it. Kept under its own store key
  // (`Together`) and filled in by withTogether for showing and deciding; never stored in the save.
  togetherMs?: number
  // How much of that time came from good work (passing test runs and commits); filled in the same way.
  workMs?: number
  // From its species' ratio, as in the games; null for a genderless one, absent until looked up.
  gender?: 'female' | 'male' | null
  // Caught with a Poké Ball from the wild, not summoned by name.
  isCaught?: true
  // When it last evolved: another session shows the evolution's screen only when it is recent.
  evolvedAt?: number
  // Its "ready to evolve" toast has been shown, so it isn't shown again; gone once it evolves.
  isAnnounced?: true
  // What its owner calls it (see nickname.ts); absent when none.
  nickname?: string
}

export type DexEntry = { seen: number; shiny: number; first: number; caught?: number }

// `isOff`: the Pokémon rest in their Poké Balls (/pokemon off): nothing drawn, no xp.
// `folded`: the session XP ledgers already added into the party's XP here, so they never count twice;
// `foldedXp`: what each added, so XP a ledger gains afterwards still counts.
// `box`: the PC box, where catches go when the party is full; absent when empty.
// `bag`, `spent`, `earned`: the wallet is STARTING_MONEY + earned (and unfolded ledgers) - spent.
export type Save = {
  party: Member[]
  size: Size
  evolution: Evolution
  dex: Record<string, DexEntry>
  recent: string[]
  box?: Member[]
  // How the evolution screen looks (/pokemon evolution); absent means the default.
  evolutionStyle?: EvolutionStyle
  // Whose regional forms evolutions take when none is named (/pokemon region); absent means each Pokémon's own.
  region?: Region
  isOff?: boolean
  folded?: string[]
  foldedXp?: Record<string, Record<string, number>>
  // Items by id, 1 to MAX_BAG each.
  bag?: Record<string, number>
  // ₽ spent ever, and ₽ from folded ledgers (with what each added, as for XP).
  spent?: number
  earned?: number
  foldedMoney?: Record<string, number>
  journey: Journey
}

// The XP one session has earned, by member id: only that session ever writes it, so sessions running side by
// side can't lose each other's XP. `at`: when it last wrote. `friendship`: its work credit by member id, in ms of time
// together (see friendship.ts).
export type Ledger = { at: number; xp: Record<string, number>; money: number; friendship?: Record<string, number> }

// Store keys of session ledgers start with this.
export const LEDGER = 'xp:'

// Time together by member id (so it stays through evolution, deposit and withdraw), under its own store key: the
// heartbeat writes only this, never the save, so it can't undo a purchase, a catch or an evolution another session
// saved meanwhile. `at`: when time was last added, by any session; 0 before the first beat.
export type Together = { at: number; ms: Record<string, number> }
export const TOGETHER = 'together'

export const MAX_PARTY = 3
// As many as the games' PC (32 boxes of 30). Only adding is refused: an older save holding more keeps them all.
export const MAX_BOX = 960
export const isBoxFull = (save: Save) => (save.box?.length ?? 0) >= MAX_BOX
// Why nothing more can go into the PC box, wherever something would: a catch, a new lead, a deposit.
export const BOX_FULL = "There's no more room in your PC box!"
export const MAKE_ROOM = 'Make room with /pokemon release <name>.'
export const XP = { reply: 2, tests: 5, commit: 10 }
export const MONEY_PER_XP = 10
export const STARTING_MONEY = 3000
export const MAX_LEVEL = 100
// The most one heartbeat adds to time together: a closed laptop isn't time together.
export const TOGETHER_CAP_MS = 120_000
const TIMES: Time[] = ['day', 'night', 'dusk', 'full-moon']
const SIZES: Size[] = ['auto', 'normal', 'small']

export const styleOf = (save: Save): EvolutionStyle => save.evolutionStyle ?? DEFAULT_EVOLUTION_STYLE

export const emptySave = (): Save => ({
  party: [],
  size: 'auto',
  evolution: 'manual',
  dex: {},
  recent: [],
  journey: keptJourney(),
})

// Species and form names as the sprite list spells them; anything else never reaches a file path or URL.
export const isName = (name: unknown): name is string =>
  typeof name === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)

export const newId = () => Math.random().toString(36).slice(2, 10)

const count = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0)

function loadWay(w: unknown): Way | null {
  if (!isObject(w)) return null
  const time = TIMES.includes(w.time as Time) ? { time: w.time as Time } : {}
  if (w.kind === 'level')
    return typeof w.level === 'number' && Number.isInteger(w.level) && w.level > 0
      ? {
          kind: 'level',
          level: w.level,
          ...time,
          ...(isName(w.partyType) ? { partyType: w.partyType } : {}),
          ...(w.isFallback === true ? { isFallback: true as const } : {}),
        }
      : null
  if (w.kind === 'item' || w.kind === 'hold') return isItemId(w.item) ? { kind: w.kind, item: w.item, ...time } : null
  if (w.kind === 'friendship') return { kind: 'friendship', ...time }
  if (w.kind === 'party') return isName(w.species) ? { kind: 'party', species: w.species } : null
  if (w.kind === 'shed') return { kind: 'shed' }
  return null
}

// Stored next stages; one that can't be read means the list is looked up again.
function loadStages(raw: unknown): Stage[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const stages = raw.flatMap((s: unknown): Stage[] => {
    const way = isObject(s) && isName(s.species) ? loadWay(s.way) : null
    return isObject(s) && way
      ? [{ species: s.species as string, ...(isName(s.form) ? { form: s.form } : {}), way }]
      : []
  })
  return stages.length === raw.length ? stages : undefined
}

// A stored party member, or null when it isn't one. A member saved before ids existed gets one from its
// place in the party, the same in every session reading that save.
function loadMember(raw: unknown, at: number): Member | null {
  if (!isObject(raw) || !isName(raw.species) || !isName(raw.form)) return null
  const next = loadStages(raw.next)
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `${at}-${raw.species}-${raw.form}`,
    species: raw.species,
    form: raw.form,
    isShiny: raw.isShiny === true,
    xp: count(raw.xp),
    evolutions: count(raw.evolutions),
    ...(next ? { next } : {}),
    ...(isItemId(raw.heldItem)
      ? { heldItem: raw.heldItem }
      : raw.hasEverstone === true
        ? { heldItem: 'everstone' }
        : {}),
    ...(raw.gender === 'female' || raw.gender === 'male' || raw.gender === null ? { gender: raw.gender } : {}),
    ...(raw.isCaught === true ? { isCaught: true as const } : {}),
    ...(count(raw.evolvedAt) ? { evolvedAt: count(raw.evolvedAt) } : {}),
    ...(raw.isAnnounced === true ? { isAnnounced: true as const } : {}),
    ...(typeof raw.nickname === 'string' && raw.nickname ? { nickname: raw.nickname } : {}),
  }
}

// A stored save's party and PC box, and the time together its members kept before the `together` key, by the ids
// they load with.
function loadMembers(s: Record<string, unknown>): { party: Member[]; box: Member[]; ms: Record<string, number> } {
  // Ids are unique across party and box: a repeat becomes `<id>-<slot>`, then `-2`, `-3`... until free.
  const ids = new Set<string>()
  const ms = tally()
  const load = (raw: unknown, at: number) => {
    const member = loadMember(raw, at)
    if (!member) return null
    let id = member.id
    if (ids.has(id)) id = `${member.id}-${at}`
    for (let n = 2; ids.has(id); n++) id = `${member.id}-${at}-${n}`
    ids.add(id)
    if (isObject(raw) && count(raw.togetherMs)) ms[id] = count(raw.togetherMs)
    return id === member.id ? member : { ...member, id }
  }
  const party: Member[] = []
  // Members past a full party go into the box after its own.
  const overflow: Member[] = []
  for (const [at, m] of (Array.isArray(s.party) ? s.party : []).entries()) {
    const member = load(m, at)
    if (member) (party.length < MAX_PARTY ? party : overflow).push(member)
  }
  const box: Member[] = []
  for (const [at, m] of (Array.isArray(s.box) ? s.box : []).entries()) {
    const member = load(m, at)
    if (member) box.push(member)
  }
  box.push(...overflow)
  return { party, box, ms }
}

// The stored save's format, raised with each field a release adds. A window still running an older release keeps only
// the fields it knows and would erase the rest when it writes: it refuses to write a save stamped newer than itself.
// 2: `region`. 3: `journey`.
export const SAVE_VERSION = 3
export const versionOf = (raw: unknown): number =>
  isObject(raw) && typeof raw.version === 'number' && Number.isInteger(raw.version) ? raw.version : 0
export const TOO_NEW =
  'A newer Pokémon Journey wrote your save, so this window changed nothing. Update the plugin (claude plugin update pokemon@claude-code-pokemon) and restart this window.'

// A stored save, with anything malformed replaced by its default, field by field. Time together kept in it by an
// earlier version is left out: it lives under its own key (togetherOf moves it there). `copy`: the journey's recovery
// copy (store key `journey`), read only for a save without one.
export function loadSave(raw: unknown, copy?: unknown): Save {
  const s = isObject(raw) ? raw : {}
  const { party, box } = loadMembers(s)
  const folded = Array.isArray(s.folded) ? s.folded.filter(isLedgerKey) : []
  const foldedXp: Record<string, Record<string, number>> = {}
  for (const [key, xp] of Object.entries(isObject(s.foldedXp) ? s.foldedXp : {}))
    if (folded.includes(key)) foldedXp[key] = loadLedger({ xp }).xp
  const bag: Record<string, number> = {}
  for (const [id, n] of Object.entries(isObject(s.bag) ? s.bag : {}))
    if (isItemId(id) && itemById(id)?.isSold !== false && count(n)) bag[id] = Math.min(MAX_BAG, count(n))
  const foldedMoney: Record<string, number> = {}
  for (const [key, n] of Object.entries(isObject(s.foldedMoney) ? s.foldedMoney : {}))
    if (folded.includes(key) && count(n)) foldedMoney[key] = count(n)
  const dex: Record<string, DexEntry> = {}
  for (const [name, e] of Object.entries(isObject(s.dex) ? s.dex : {}))
    if (isName(name) && isObject(e))
      dex[name] = {
        seen: count(e.seen),
        shiny: count(e.shiny),
        first: count(e.first),
        ...(count(e.caught) ? { caught: count(e.caught) } : {}),
      }
  // An evolution counts as caught; a save from before that counts the evolved ones it still has, once each.
  for (const m of [...party, ...box])
    if (m.evolutions > 0 && !dex[m.species]?.caught)
      dex[m.species] = { ...(dex[m.species] ?? { seen: 1, shiny: 0, first: m.evolvedAt ?? 0 }), caught: 1 }
  return {
    party,
    size: SIZES.includes(s.size as Size) ? (s.size as Size) : 'auto',
    evolution: s.evolution === 'auto' ? 'auto' : 'manual',
    dex,
    recent: (Array.isArray(s.recent) ? s.recent.filter(isName) : []).slice(0, 10),
    journey: loadJourney(isObject(raw) ? raw : null, copy),
    ...(box.length ? { box } : {}),
    ...(isEvolutionStyle(s.evolutionStyle) ? { evolutionStyle: s.evolutionStyle } : {}),
    ...(isRegion(s.region) ? { region: s.region } : {}),
    ...(s.isOff === true ? { isOff: true } : {}),
    ...(folded.length ? { folded } : {}),
    ...(Object.keys(foldedXp).length ? { foldedXp } : {}),
    ...(Object.keys(bag).length ? { bag } : {}),
    ...(count(s.spent) ? { spent: count(s.spent) } : {}),
    ...(count(s.earned) ? { earned: count(s.earned) } : {}),
    ...(Object.keys(foldedMoney).length ? { foldedMoney } : {}),
  }
}

// The stored time together, with anything malformed dropped.
export function loadTogether(raw: unknown): Together {
  const t = isObject(raw) ? raw : {}
  const ms = tally()
  for (const [id, n] of Object.entries(isObject(t.ms) ? t.ms : {})) if (count(n)) ms[id] = count(n)
  return { at: count(t.at), ms }
}

// The time together a save from before the `together` key kept itself (each member's `togetherMs` and the save's
// `togetherAt`): what seeds the key.
export function togetherOf(raw: unknown): Together {
  const s = isObject(raw) ? raw : {}
  return { at: count(s.togetherAt), ms: loadMembers(s).ms }
}

const isLedgerKey = (k: unknown): k is string => typeof k === 'string' && k.startsWith(LEDGER)

// XP by member id, with no inherited keys: an id like `constructor` reads as no XP yet.
const tally = (): Record<string, number> => Object.create(null) as Record<string, number>

// A stored ledger, with anything malformed dropped.
export function loadLedger(raw: unknown): Ledger {
  const l = isObject(raw) ? raw : {}
  const xp = tally()
  for (const [id, n] of Object.entries(isObject(l.xp) ? l.xp : {})) if (count(n)) xp[id] = count(n)
  const friendship = loadFriendship(l.friendship)
  return { at: count(l.at), xp, money: count(l.money), ...(Object.keys(friendship).length ? { friendship } : {}) }
}

// The XP in `xp` above `counted`, by member id.
function above(xp: Record<string, number>, counted: Record<string, number> = {}): Record<string, number> {
  const out = tally()
  for (const [id, n] of Object.entries(xp)) {
    const more = n - (Object.hasOwn(counted, id) ? (counted[id] ?? 0) : 0)
    if (more > 0) out[id] = more
  }
  return out
}

// The XP in session ledgers not yet folded into the save, by member id. A ledger folded by a version that kept
// no record of what it added counts as wholly folded.
export function extraXp(
  ledgers: Record<string, Ledger>,
  folded: string[] = [],
  foldedXp: Record<string, Record<string, number>> = {},
): Record<string, number> {
  const extra = tally()
  for (const [key, ledger] of Object.entries(ledgers)) {
    if (folded.includes(key) && !Object.hasOwn(foldedXp, key)) continue
    const more = folded.includes(key) ? above(ledger.xp, foldedXp[key]) : ledger.xp
    for (const [id, n] of Object.entries(more)) extra[id] = (extra[id] ?? 0) + n
  }
  return extra
}

// The ₽ in session ledgers not yet folded into the save. A ledger folded with no record of its ₽ had none.
export function extraMoney(
  ledgers: Record<string, Ledger>,
  folded: string[] = [],
  foldedMoney: Record<string, number> = {},
): number {
  let more = 0
  for (const [key, l] of Object.entries(ledgers))
    more += Math.max(0, l.money - (folded.includes(key) ? (foldedMoney[key] ?? l.money) : 0))
  return more
}

// The ₽ to spend: `cash` is extraMoney of the ledgers.
export const balanceOf = (save: Save, cash: number) => STARTING_MONEY + (save.earned ?? 0) + cash - (save.spent ?? 0)

export const formatMoney = (n: number) => `₽${n.toLocaleString('en-US')}`

// The save as the party stands: each member's XP with its ledger XP added. For showing and deciding, never storing.
export const withExtra = (save: Save, extra: Record<string, number>): Save => {
  const add = (m: Member) => ({ ...m, xp: m.xp + (Object.hasOwn(extra, m.id) ? (extra[m.id] ?? 0) : 0) })
  return { ...save, party: save.party.map(add), ...(save.box ? { box: save.box.map(add) } : {}) }
}

// `ledger` added into the save's own XP, and marked as added with what it added; XP it gained since an earlier
// fold is added the same way. Nothing new to add changes nothing.
export function foldLedger(save: Save, key: string, ledger: Ledger): Save {
  const isFolded = save.folded?.includes(key) ?? false
  const counted = save.foldedXp?.[key]
  if (isFolded && !counted) return save
  const more = above(ledger.xp, counted)
  const money = Math.max(0, ledger.money - (save.foldedMoney?.[key] ?? 0))
  if (isFolded && !Object.keys(more).length && !money) return save
  return {
    ...withExtra(save, more),
    folded: isFolded ? (save.folded ?? []) : [...(save.folded ?? []), key],
    foldedXp: { ...save.foldedXp, [key]: { ...counted, ...ledger.xp } },
    ...(ledger.money
      ? { earned: (save.earned ?? 0) + money, foldedMoney: { ...save.foldedMoney, [key]: ledger.money } }
      : {}),
  }
}

// As in the games, no further than MAX_LEVEL: XP past it still counts, and changes nothing.
export const level = (xp: number) => Math.min(MAX_LEVEL, 1 + Math.floor(Math.sqrt(xp / 4)))
export const xpForLevel = (lv: number) => 4 * (lv - 1) ** 2

// The level it evolves at by itself: the lowest level way; null when none is by level; undefined until looked up.
export function evolveLevel(m: Member | undefined): number | null | undefined {
  if (!m?.next) return undefined
  const levels = m.next.flatMap(s => (s.way.kind === 'level' ? [s.way.level] : []))
  return levels.length ? Math.min(...levels) : null
}

// A session's ledger after every party member earns `amount` XP (a Lucky Egg holder half again) and the wallet
// `amount` × MONEY_PER_XP, once.
export const earnInto = (ledger: Ledger, party: Member[], amount: number, now: number): Ledger => ({
  at: now,
  xp: Object.assign(
    tally(),
    ledger.xp,
    Object.fromEntries(
      party.map(m => [
        m.id,
        (Object.hasOwn(ledger.xp, m.id) ? (ledger.xp[m.id] ?? 0) : 0) +
          (m.heldItem === 'lucky-egg' ? Math.floor(amount * 1.5) : amount),
      ]),
    ),
  ),
  money: ledger.money + amount * MONEY_PER_XP,
})

export function recordSeen(save: Save, species: string, isShiny: boolean, now: number): Save {
  const was = save.dex[species] ?? { seen: 0, shiny: 0, first: now }
  const entry = { ...was, seen: was.seen + 1, shiny: was.shiny + (isShiny ? 1 : 0) }
  const recent = [species, ...save.recent.filter(r => r !== species)].slice(0, 10)
  return { ...save, dex: { ...save.dex, [species]: entry }, recent }
}

// One more of `species` caught; a catch never seen before counts as seen once.
export function recordCaught(save: Save, species: string, now: number): Save {
  const was = save.dex[species] ?? { seen: 1, shiny: 0, first: now }
  return { ...save, dex: { ...save.dex, [species]: { ...was, caught: (was.caught ?? 0) + 1 } } }
}

// A catch joins the party while it has room, else the PC box; with no room in either, `save` unchanged and
// `isStored` false. Twins are allowed since 1.4.0.
export function storeCaught(save: Save, m: Member): { save: Save; isInParty: boolean; isStored: boolean } {
  const isInParty = save.party.length < MAX_PARTY
  if (isInParty) return { save: { ...save, party: [...save.party, m] }, isInParty, isStored: true }
  if (isBoxFull(save)) return { save, isInParty, isStored: false }
  return { save: { ...save, box: [...(save.box ?? []), m] }, isInParty, isStored: true }
}

export function takeFromBag(save: Save, id: string): Save {
  const left = (save.bag?.[id] ?? 0) - 1
  const { [id]: _, ...rest } = save.bag ?? {}
  const bag = left > 0 ? { ...rest, [id]: left } : rest
  const { bag: __, ...without } = save
  return Object.keys(bag).length ? { ...without, bag } : without
}

// One more of `id` in the Bag, or null when it already holds MAX_BAG.
export function putInBag(save: Save, id: string): Save | null {
  const have = save.bag?.[id] ?? 0
  return have >= MAX_BAG ? null : { ...save, bag: { ...save.bag, [id]: have + 1 } }
}

// Why one more of an item can't go in the Bag, in every command: a release, a give, a take, a buy.
export const bagFull = (name: string) => `Your Bag can't hold another ${name} (${MAX_BAG} already).`

// The member at `spot` gone back to the wild, its held item back in the Bag, or why not (`query`: how it was named).
// The text names its level (`levelOf`, as the party stands) and where it was, so a misfire shows at once. An Everstone
// is free and never kept in the Bag: it is dropped, as a take drops it. The Pokédex keeps the member; its time
// together goes at the next beat.
export function releaseMember(
  save: Save,
  spot: { place: 'party' | 'box'; at: number },
  query: string,
  levelOf = (m: Member) => level(m.xp),
): { save: Save; text: string } | string {
  const isParty = spot.place === 'party'
  const m = isParty ? save.party[spot.at] : save.box?.[spot.at]
  if (!m) return `No ${query.trim()} in your party or PC box.`
  if (isParty && save.party.length === 1) return 'Pick a new lead first.'
  const item = m.heldItem === 'everstone' ? undefined : m.heldItem
  const held = item ? putInBag(save, item) : save
  if (!held) return bagFull(itemName(item ?? ''))
  const box = (save.box ?? []).filter((_, i) => isParty || i !== spot.at)
  const { box: _, ...rest } = held
  const back = item ? ` Its ${itemName(item)} went back to the Bag.` : ''
  return {
    save: { ...rest, party: save.party.filter((_, i) => !isParty || i !== spot.at), ...(box.length ? { box } : {}) },
    text: `Bye bye, ${nameOf(m)} (Lv ${levelOf(m)}, ${isParty ? 'party' : 'PC box'})! It went back to the wild.${back}`,
  }
}

// `qty` of `item` bought with what the wallet holds (`cash`: the ledgers' unfolded ₽), or why not.
export function buy(save: Save, cash: number, item: Item, qty: number): { save: Save; text: string; isError: boolean } {
  if (!Number.isInteger(qty) || qty < 1) return { save, text: "That isn't a quantity you can buy.", isError: true }
  const have = save.bag?.[item.id] ?? 0
  const room = MAX_BAG - have
  const cost = item.price * qty
  const left = balanceOf(save, cash)
  if (!room) return { save, text: bagFull(item.name), isError: true }
  if (qty > room) return { save, text: `Your Bag has room for ${room} more.`, isError: true }
  if (left < cost) return { save, text: `Not enough ₽: ${formatMoney(cost - left)} more to go.`, isError: true }
  return {
    save: { ...save, spent: (save.spent ?? 0) + cost, bag: { ...save.bag, [item.id]: have + qty } },
    text: qty === 1 ? `Bought ${withArticle(item.name)}!` : `Bought ${qty} × ${item.name}!`,
    isError: false,
  }
}

// Time together since the last beat (from any session), capped, added to each member of the save's party (a Soothe
// Bell holder's ×1.5). Time of a member no longer in the party or the PC box (released) is dropped.
export function addTogether(t: Together, save: Save, now: number): Together {
  const gap = t.at ? Math.max(0, Math.min(now - t.at, TOGETHER_CAP_MS)) : 0
  const kept = new Set([...save.party, ...(save.box ?? [])].map(m => m.id))
  const ms = tally()
  for (const [id, n] of Object.entries(t.ms)) if (kept.has(id)) ms[id] = n
  if (gap)
    for (const m of save.party)
      ms[m.id] =
        (Object.hasOwn(ms, m.id) ? (ms[m.id] ?? 0) : 0) + Math.round(m.heldItem === 'soothe-bell' ? gap * 1.5 : gap)
  return { at: now, ms }
}

// A member with its time together from `ms` (by member id), and how much of it came from work (`work`), for showing
// and deciding.
export function withTime(m: Member, ms: Record<string, number>, work: Record<string, number> = {}): Member {
  const { togetherMs: _, workMs: __, ...rest } = m
  const n = Object.hasOwn(ms, m.id) ? (ms[m.id] ?? 0) : 0
  const w = Object.hasOwn(work, m.id) ? (work[m.id] ?? 0) : 0
  return { ...rest, ...(n ? { togetherMs: n } : {}), ...(w ? { workMs: w } : {}) }
}

// The save with every member's time together: for showing and deciding, never storing.
export const withTogether = (save: Save, ms: Record<string, number>, work: Record<string, number> = {}): Save => ({
  ...save,
  party: save.party.map(m => withTime(m, ms, work)),
  ...(save.box ? { box: save.box.map(m => withTime(m, ms, work)) } : {}),
})

// "1y 3d 2h 7m": from the largest unit that isn't zero, down to minutes.
export function formatSpan(ms: number): string {
  let minutes = Math.floor(ms / 60_000)
  const parts: string[] = []
  for (const [unit, size] of [
    ['y', 525_600],
    ['d', 1440],
    ['h', 60],
    ['m', 1],
  ] as const) {
    const n = Math.floor(minutes / size)
    minutes -= n * size
    if (n || parts.length) parts.push(`${n}${unit}`)
  }
  while (parts.length > 1 && parts[parts.length - 1]?.startsWith('0')) parts.pop()
  return parts.join(' ') || '0m'
}

export const titleCase = (name: string) =>
  name
    .split('-')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')

// The names the sprite list spells without the games' punctuation (every other one title-cases as it is).
const SPECIES_NAMES: Record<string, string> = {
  'nidoran-f': 'Nidoran♀',
  'nidoran-m': 'Nidoran♂',
  farfetchd: "Farfetch'd",
  sirfetchd: "Sirfetch'd",
  'mr-mime': 'Mr. Mime',
  'mime-jr': 'Mime Jr.',
  'mr-rime': 'Mr. Rime',
  'ho-oh': 'Ho-Oh',
  'porygon-z': 'Porygon-Z',
  'type-null': 'Type: Null',
  'jangmo-o': 'Jangmo-o',
  'hakamo-o': 'Hakamo-o',
  'kommo-o': 'Kommo-o',
  flabebe: 'Flabébé',
}

// A species as the games write it: "Mr. Mime", "Farfetch'd", "Ho-Oh".
export const speciesName = (species: string) => SPECIES_NAMES[species] ?? titleCase(species)

export const displayName = (species: string, form = 'regular') =>
  speciesName(species) + (form === 'regular' ? '' : ` (${titleCase(form)})`)

// " ♀" or " ♂" after a member's name; nothing while its gender is unknown (a member saved before genders, or not
// looked up yet), or when the name says it already (Nidoran♀).
const signOf = (m: Member) =>
  /[♀♂]$/.test(speciesName(m.species)) ? '' : m.gender === 'female' ? ' ♀' : m.gender === 'male' ? ' ♂' : ''

// A member as its line in a numbered list names it, so an answer says which one went: "✨ Eevee ♂".
// What a message calls this one: its nickname, else its species (and form).
export const callOf = (m: Member) => m.nickname ?? displayName(m.species, m.form)

export const nameOf = (m: Member) => `${m.isShiny ? '✨ ' : ''}${callOf(m)}${signOf(m)}`

// The Pokédex bar's cells: caught, seen but not caught, not seen yet. The terminal draws the caught ones green over
// the seen ones (see register.tsx), so where colour can't show, the text tells them apart itself.
export const DEX_CELL = { caught: '█', seen: '▓', unseen: '░' } as const

// The caught cells' green, a shade darker than the theme's own.
export const CAUGHT_GREEN = '#3FA33F'

const bar = (caught: number, seen: number, total: number, width = 10) => {
  const cells = (n: number) => Math.round((n / total) * width)
  return (
    DEX_CELL.caught.repeat(cells(caught)) +
    DEX_CELL.seen.repeat(cells(seen) - cells(caught)) +
    DEX_CELL.unseen.repeat(width - cells(seen))
  )
}

export const TIME_TEXT: Record<Time, string> = {
  day: 'by day',
  night: 'at night',
  dusk: 'at dusk',
  'full-moon': 'under a full moon',
}

function wayText(w: Way, m: Member): string {
  // A full moon comes once a month: "only" says it isn't any night.
  const when = 'time' in w && w.time ? ` ${w.time === 'full-moon' ? 'only ' : ''}${TIME_TEXT[w.time]}` : ''
  if (w.kind === 'level')
    return `at Lv ${w.level}${when}${w.partyType ? ` with a ${titleCase(w.partyType)}-type in the party` : ''}`
  if (w.kind === 'item') return `with ${withArticle(itemName(w.item))}${when}`
  if (w.kind === 'hold') return `holding ${withArticle(itemName(w.item))}${when}`
  if (w.kind === 'party') return `with ${speciesName(w.species)} in the party`
  if (w.kind === 'friendship') {
    const ms = m.togetherMs ?? 0
    const left = FRIENDSHIP_MS - ms
    return `with friendship${when} (♥ ${friendship(ms)}%${left > 0 ? `, ${formatSpan(left + 59_999)} to go` : ''})`
  }
  return ''
}

// "120 xp to Lv 6", or "max level".
export function xpToNext(xp: number): string {
  const lv = level(xp)
  return lv < MAX_LEVEL ? `${xpForLevel(lv + 1) - xp} xp to Lv ${lv + 1}` : 'max level'
}

// Friendship as a percentage of the time together it takes, `ms` the time so far.
export const friendship = (ms: number) => Math.min(100, Math.floor((ms / FRIENDSHIP_MS) * 100))

// How a member evolves next: "evolves at Lv 36", "evolves with a Thunder Stone", "final form".
export function evolvesText(m: Member): string {
  if (m.heldItem === 'everstone') return 'everstone'
  if (!m.next) return ''
  const texts = [...new Set(m.next.map(s => wayText(s.way, m)).filter(Boolean))]
  if (!texts.length) return 'final form'
  return `evolves ${texts.length > 3 ? `${texts.slice(0, 3).join(', ')} or another way` : texts.join(' or ')}`
}

// A member's columns: name, level, xp to the next level, time together, what it holds, how it evolves (`isReady`:
// it's waiting for /pokemon evolve). The evolves text is last and unpadded: it can run long (a branching line), and
// must not push the others to the right.
function memberColumns(m: Member, isReady = false): string[] {
  const lv = level(m.xp)
  const evolves = isReady ? 'ready to evolve' : evolvesText(m)
  return [
    `${nameOf(m)}${m.nickname ? ` (${displayName(m.species, m.form)})` : ''}${m.isCaught ? ' ◓' : ''}`,
    `Lv ${lv}`,
    `(${xpToNext(m.xp)})`,
    m.togetherMs
      ? `· together ${formatSpan(m.togetherMs)}${m.workMs ? ` (${formatSpan(m.workMs)} from work)` : ''}`
      : '',
    m.heldItem && m.heldItem !== 'everstone' ? `· holds ${withArticle(itemName(m.heldItem))}` : '',
    evolves ? `· ${evolves}` : '',
  ]
}

// Terminal columns a text takes: ✨ is drawn two wide.
export const widthOf = (text: string) => [...text].length + (text.match(/✨/g)?.length ?? 0)

// Rows of columns, each column padded to its widest entry.
function lineUp(rows: string[][]): string[] {
  const widths = (rows[0] ?? []).map((_, c) => Math.max(...rows.map(r => widthOf(r[c] ?? ''))))
  const pad = (text: string, c: number) => text + ' '.repeat((widths[c] ?? 0) - widthOf(text))
  // A column nobody fills (no one holds anything, say) takes no room.
  return rows.map(
    r =>
      `  ${r
        .flatMap((text, c) => (widths[c] ? [pad(text, c)] : []))
        .join('  ')
        .trimEnd()}`,
  )
}

// Claude Code indents a command's reply this many columns (under its "⎿").
export const REPLY_INDENT = 5

// `segments` joined with " · ", broken between them (a segment longer than `width` between its words) so each line
// fits `width`.
export function wrapSegments(segments: string[], width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const segment of segments)
    if (line && widthOf(`${line} · ${segment}`) <= width) line = `${line} · ${segment}`
    else {
      if (line) lines.push(line)
      line = ''
      for (const word of segment.split(' '))
        if (line && widthOf(`${line} ${word}`) > width) {
          lines.push(line)
          line = word
        } else line = line ? `${line} ${word}` : word
    }
  return line ? [...lines, line] : lines
}

// Rows of a label and a member's columns, lined up; where that is wider than a terminal of `columns`, each row's
// label, name and level lined up on a line of their own (with the XP to the next level where it fits, else without)
// and the rest wrapped beneath the name.
function fitRows(rows: string[][], columns: number): string[] {
  const wide = lineUp(rows)
  const room = columns - REPLY_INDENT
  // An unknown width (or not a positive number) keeps every row on one line.
  if (!(columns > 0) || wide.every(line => widthOf(line) <= room)) return wide
  const withXp = lineUp(rows.map(r => r.slice(0, 4)))
  const isXpKept = withXp.every(line => widthOf(line) <= room)
  const heads = isXpKept ? withXp : lineUp(rows.map(r => r.slice(0, 3)))
  const indent = ' '.repeat(2 + Math.max(...rows.map(r => widthOf(r[0] ?? ''))) + 2)
  return rows.flatMap((r, i) => [
    heads[i] ?? '',
    ...wrapSegments(
      r.slice(4).flatMap(text => (text ? [text.replace(/^· /, '')] : [])),
      Math.max(room - indent.length, 20),
    ).map(line => indent + line),
  ])
}

// One row per member, every column lined up, for a terminal `columns` wide. `2.` stays: after the Lead row Markdown
// starts no numbered list (only a `1.` can break into a paragraph). `ready`: the ids of those waiting for
// /pokemon evolve.
export function formatParty(save: Save, columns = Infinity, ready: string[] = []): string {
  if (!save.party.length) return 'Your party is empty. /pokemon <name> picks a lead.'
  const isReady = (m: Member) => ready.includes(m.id)
  return [
    'Your party:',
    ...fitRows(
      save.party.map((m, i) => [i === 0 ? 'Lead' : `${i + 1}.`, ...memberColumns(m, isReady(m))]),
      columns,
    ),
    ...(save.party.some(isReady) ? ["/pokemon evolve <name> evolves a Pokémon that's ready."] : []),
  ].join('\n')
}

// The most PC box holders the Bag lists by name.
const BAG_BOX_HOLDERS = 10

// One tab's line of a list (`  Stones      Fire Stone ×2 · Water Stone ×1`), wrapped under its items for a terminal
// `columns` wide; an unknown width keeps it on one line.
export function tabLines(label: string, items: string[], columns = Infinity): string[] {
  const head = `  ${label.padEnd(10)}  `
  const room = columns - REPLY_INDENT - head.length
  if (!(room > 0) || widthOf(items.join(' · ')) <= room) return [`${head}${items.join(' · ')}`]
  return wrapSegments(items, Math.max(room, 20)).map((line, i) => (i ? ' '.repeat(head.length) : head) + line)
}

// The Bag by tab, the wallet, and who holds what, in the party and the PC box. `cash`: the ledgers' unfolded ₽.
export function formatBag(save: Save, cash: number, columns = Infinity): string {
  const lines = [`Bag · ${formatMoney(balanceOf(save, cash))}`]
  for (const tab of TABS) {
    const items = ITEMS.filter(i => i.tab === tab && (save.bag?.[i.id] ?? 0) > 0).sort((a, b) =>
      a.name.localeCompare(b.name),
    )
    if (items.length)
      lines.push(
        ...tabLines(
          tab,
          items.map(i => `${i.name} ×${save.bag?.[i.id]}`),
          columns,
        ),
      )
  }
  const holding = (where: string) => (m: Member) =>
    m.heldItem ? [`${displayName(m.species, m.form)}${where} holds ${withArticle(itemName(m.heldItem))}`] : []
  const boxed = (save.box ?? []).flatMap(holding(' (box)'))
  const more = boxed.length - BAG_BOX_HOLDERS
  const held = [
    ...save.party.flatMap(holding('')),
    ...boxed.slice(0, BAG_BOX_HOLDERS),
    ...(more > 0 ? [`… and ${more} more in the PC box.`] : []),
  ]
  // One a line, under the first.
  held.forEach((text, i) => lines.push(`  ${(i ? '' : 'Held').padEnd(10)}  ${text}`))
  if (lines.length === 1) lines.push('  Empty. Buy items at the PokéMart: /pokemon mart')
  return lines.join('\n')
}

// Rows on one page of /pokemon box, as many as one of the games' boxes holds.
export const BOX_PAGE = 30

// Some of the PC box: what `/pokemon box <words>` names (`at`: their places in it) under its own title.
export type BoxPick = { title: string; at: number[]; words: string }

export const boxPages = (count: number) => Math.max(1, Math.ceil(count / BOX_PAGE))

// One page of the PC box (from 1), or of `picked`, for a terminal `columns` wide; each row numbered by its place in
// the box (`#1`: Claude Code would render `1.` as a Markdown list, see members.ts), then where the next page is.
export function formatBox(save: Save, page = 1, picked?: BoxPick, columns = Infinity): string {
  const box = save.box ?? []
  if (!box.length) return 'Your PC box is empty.'
  const at = picked?.at ?? box.map((_, i) => i)
  const pages = boxPages(at.length)
  const title = picked
    ? `${picked.title} in your PC box (${at.length} of ${box.length})`
    : `Your PC box (${box.length} / ${MAX_BOX})`
  const rows = at
    .slice((page - 1) * BOX_PAGE, page * BOX_PAGE)
    .flatMap(i => (box[i] ? [[`#${i + 1}`, ...memberColumns(box[i])]] : []))
  return [
    `${title}${pages > 1 ? ` · page ${page} of ${pages}` : ''}:`,
    ...fitRows(rows, columns),
    ...(page < pages ? [`Next page: /pokemon box ${picked ? `${picked.words} ` : ''}${page + 1}`] : []),
  ].join('\n')
}

const REGION_NAME_WIDTH = Math.max(...TRAVEL_REGIONS.map(r => r.name.length))

/**
 * The Pokédex: where the player is, totals, progress per open region, shinies and the latest sightings. Counts only
 * species in the species table.
 */
export function formatDex(save: Save): string {
  const { dex, journey } = save
  const open = unlockedOf(journey)
  const current = regionById(journey.current)
  const all = TRAVEL_REGIONS.flatMap(speciesIn)
  const isShiny = (n: string): boolean => (dex[n]?.shiny ?? 0) > 0
  const isCaught = (n: string): boolean => (dex[n]?.caught ?? 0) > 0
  const shinies = all.filter(isShiny)
  const regions = TRAVEL_REGIONS.map(r => {
    const head = `${r === current ? '▶' : ' '} ${r.name.padEnd(REGION_NAME_WIDTH)}  `
    if (!open.includes(r)) return `${head}Unavailable`
    const species = speciesIn(r)
    const seen = seenIn(dex, r)
    const caught = species.filter(isCaught).length
    return `${head}${bar(caught, seen, species.length)}  ${seen}/${species.length} seen · ${caught} caught · ${species.filter(isShiny).length} shiny`
  })
  return [
    `In ${current?.name ?? ''} · ${open.length} of ${TRAVEL_REGIONS.length} regions open`,
    `Pokédex: ${all.filter(n => dex[n]).length} / ${all.length} seen · ${all.filter(isCaught).length} caught · ${shinies.length} shiny`,
    ...regions,
    `Shinies: ${shinies.length ? shinies.map(speciesName).join(', ') : 'none yet'}`,
    `Recently seen: ${save.recent.length ? save.recent.map(speciesName).join(', ') : 'nothing yet'}`,
  ].join('\n')
}

// Rows the tallest sprite may take: half size on `small`, and on `auto` when the terminal is short.
export function spriteBudget(size: Size, maxRows: number, headroomRows: number, maxSprite = 12): number {
  const isSmall = size === 'small' || (size === 'auto' && maxRows < 20)
  const room = Math.max(2, maxRows - 1 - headroomRows)
  return Math.min(isSmall ? Math.ceil(maxSprite / 2) : maxSprite, room)
}
