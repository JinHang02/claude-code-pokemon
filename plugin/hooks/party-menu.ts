// The party menu's state machine: which screen is open, what it lists, and what a key or click does next.
// Pure: it returns what to run (MenuRun) and the wiring calls the real handlers, so no party rule lives here.
import { NICK_MAX } from './nickname'
import { callOf, displayName, level, nameOf } from './save'
import type { Member } from './save'

export type MenuScreen = 'cmd' | 'summary' | 'items' | 'evolve' | 'swap' | 'name' | 'deposit' | 'release'
// `at` is the time of the last input; `typed` is the nickname field, or the swap list's filter.
export type Menu = { id: string; screen: MenuScreen; sel: number; page: number; typed: string; at: number }
export type MenuData = {
  member: Member
  level: number
  isLead: boolean
  partySize: number
  box: Member[]
  bag: [itemId: string, name: string, count: number, evolvesInto?: string][]
  evolvesNow: string[]
  canEvolve: boolean
  isStopped: boolean
  summary: string[]
}
export type MenuRun =
  | { kind: 'pet' }
  | { kind: 'lead' }
  | { kind: 'give'; item: string }
  | { kind: 'take' }
  | { kind: 'evolve'; into: string }
  | { kind: 'everstone' }
  | { kind: 'swap'; boxId: string }
  | { kind: 'nickname'; name: string }
  | { kind: 'deposit' }
  | { kind: 'release' }
// `typed` is the whole new text of the field, so Backspace on an empty field arrives as '' again.
export type MenuAct =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'enter'
  | 'close'
  | 'prev'
  | 'next'
  | { pick: number }
  | { hover: number }
  | { typed: string }
type Row = { label: string; tag?: string; tone?: 'gold' | 'red' | 'blue'; go: (m: Menu) => Result }
type Result = { menu: Menu | null; run?: MenuRun }

export const MENU_IDLE_MS = 60_000

export const openMenu = (id: string, now: number): Menu => ({ id, screen: 'cmd', sel: 0, page: 0, typed: '', at: now })

const to = (m: Menu, screen: MenuScreen, typed = ''): Result => ({ menu: { ...m, screen, sel: 0, page: 0, typed } })
const run = (r: MenuRun): Result => ({ menu: null, run: r })
const back = (m: Menu): Result => (m.screen === 'cmd' ? { menu: null } : to(m, 'cmd'))
const CANCEL: Row = { label: 'CANCEL', go: back }

// Every row of a screen, all pages: only a list screen (Bag, swap) is cut into pages after this.
function rows(m: Menu, d: MenuData, narrow: boolean): Row[] {
  switch (m.screen) {
    case 'cmd':
      return [
        { label: 'SUMMARY', go: m => to(m, 'summary') },
        { label: 'ITEM', go: m => to(m, 'items') },
        { label: 'PET', go: () => run({ kind: 'pet' }) },
        ...(d.canEvolve
          ? [
              {
                label: 'EVOLVE',
                tone: d.evolvesNow.length ? ('gold' as const) : undefined,
                go: (m: Menu) => to(m, 'evolve'),
              },
            ]
          : []),
        ...(d.isLead ? [] : [{ label: 'LEAD', go: () => run({ kind: 'lead' }) }]),
        ...(d.box.length ? [{ label: 'SWAP W/ PC', go: (m: Menu) => to(m, 'swap') }] : []),
        { label: 'NICKNAME', go: m => to(m, 'name', d.member.nickname ?? '') },
        ...(d.partySize > 1
          ? [
              { label: 'MOVE TO PC', go: (m: Menu) => to(m, 'deposit') },
              { label: 'RELEASE', tone: 'red' as const, go: (m: Menu) => to(m, 'release') },
            ]
          : []),
        CANCEL,
      ]
    case 'summary':
      return []
    case 'items':
      return [
        ...(d.member.heldItem
          ? [{ label: `TAKE ${d.member.heldItem}`, tone: 'blue' as const, go: () => run({ kind: 'take' }) }]
          : []),
        ...d.bag.map(([item, label, count, into]): Row => ({
          label: `${label} ×${count}`,
          tag: into && `→ ${into}`,
          go: () => run({ kind: 'give', item }),
        })),
      ]
    case 'evolve':
      return [
        ...d.evolvesNow.map((into): Row => ({
          label: `EVOLVE INTO ${into.toUpperCase()} NOW`,
          tone: 'gold',
          go: () => run({ kind: 'evolve', into }),
        })),
        { label: d.isStopped ? 'LET IT EVOLVE AGAIN' : 'STOP EVOLVING', go: () => run({ kind: 'everstone' }) },
        CANCEL,
      ]
    case 'swap': {
      const want = m.typed.toLowerCase()
      // Match the nickname or the species, as `/pokemon box eevee` does.
      const hit = (b: Member) => [callOf(b), displayName(b.species, b.form)].some(n => n.toLowerCase().startsWith(want))
      return d.box.filter(hit).map((b): Row => ({
        label: `${nameOf(b)} Lv${level(b.xp)}${b.heldItem && !narrow ? ` · ${b.heldItem}` : ''}`,
        go: () => run({ kind: 'swap', boxId: b.id }),
      }))
    }
    case 'name':
      return [{ label: 'SAVE', go: m => run({ kind: 'nickname', name: m.typed }) }, CANCEL]
    case 'deposit':
    case 'release':
      return [
        { label: 'NO', go: m => to(m, 'cmd') },
        m.screen === 'deposit'
          ? { label: 'YES, MOVE IT', tone: 'blue', go: () => run({ kind: 'deposit' }) }
          : { label: 'YES', tone: 'red', go: () => run({ kind: 'release' }) },
      ]
  }
}

const isList = (m: Menu) => m.screen === 'items' || m.screen === 'swap'
const size = (m: Menu, narrow: boolean) => (m.screen === 'items' && narrow ? 4 : 6)

export const pages = (m: Menu, d: MenuData, narrow: boolean) =>
  isList(m) ? Math.max(1, Math.ceil(rows(m, d, narrow).length / size(m, narrow))) : 1

// The rows on screen: one page of a list, then CANCEL.
function shown(m: Menu, d: MenuData, narrow: boolean): Row[] {
  const all = rows(m, d, narrow)
  if (!isList(m)) return all
  const n = size(m, narrow)
  return [...all.slice(m.page * n, m.page * n + n), CANCEL]
}

export const entries = (m: Menu, d: MenuData, narrow: boolean) =>
  shown(m, d, narrow).map(({ label, tag, tone }) => ({ label, tag, tone }))

// Columns, filled top to bottom then left to right.
const columns = (m: Menu, narrow: boolean) =>
  m.screen === 'cmd'
    ? narrow
      ? 3
      : 2
    : m.screen === 'swap'
      ? narrow
        ? 2
        : 1
      : m.screen === 'deposit' || m.screen === 'release'
        ? 2
        : 1

export function act(m: Menu, a: MenuAct, d: MenuData, narrow: boolean, now: number): Result {
  if (now - m.at > MENU_IDLE_MS) return { menu: null }
  m = { ...m, at: now }
  const list = shown(m, d, narrow)
  const n = list.length
  const turn = (by: number): Result => {
    const p = pages(m, d, narrow)
    return { menu: p > 1 ? { ...m, page: (m.page + by + p) % p, sel: 0 } : m }
  }
  if (typeof a === 'object') {
    if ('typed' in a) {
      if (m.screen === 'name')
        return a.typed === '' && m.typed === '' ? back(m) : { menu: { ...m, typed: a.typed.slice(0, NICK_MAX) } }
      return { menu: m.screen === 'swap' ? { ...m, typed: a.typed, page: 0, sel: 0 } : m }
    }
    const i = 'pick' in a ? a.pick : a.hover
    if (!(i >= 0 && i < n)) return { menu: m }
    return 'pick' in a ? list[i]!.go({ ...m, sel: i }) : { menu: { ...m, sel: i } }
  }
  switch (a) {
    case 'prev':
      return turn(-1)
    case 'next':
      return turn(1)
    case 'close':
      return back(m)
    case 'enter':
      return n ? list[Math.min(m.sel, n - 1)]!.go(m) : to(m, 'cmd')
    case 'up':
    case 'down':
      return { menu: n ? { ...m, sel: (m.sel + (a === 'up' ? -1 : 1) + n) % n } : m }
    default: {
      const cols = columns(m, narrow)
      // In a one-column list, ← → turn the page, as there is nothing to move across.
      if (cols === 1) return turn(a === 'left' ? -1 : 1)
      const j = m.sel + (a === 'left' ? -1 : 1) * Math.ceil(n / cols)
      return { menu: j >= 0 && j < n ? { ...m, sel: j } : m }
    }
  }
}
