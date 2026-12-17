// The party menu's state machine: which screen is open, what it lists, and what a key or click does next.
// Pure: it returns what to run (MenuRun) and the wiring calls the real handlers, so no party rule lives here.
// menuView draws it as a panel over the band's text rows, for dialog.tsx with MENU_KEYS.
import { BLUE, BUTTON, HINT_GREY, INK, PANEL_BG, PANEL_EDGE, RED, wrap } from './dialogs'
import type { DialogHit, DialogProps } from './dialogs'
import { itemName } from './items'
import { NICK_MAX } from './nickname'
import { callOf, displayName, level, nameOf, widthOf } from './save'
import type { Member } from './save'
import type { TextRun } from './sprite'

export type MenuScreen = 'cmd' | 'summary' | 'items' | 'evolve' | 'swap' | 'name' | 'deposit' | 'release'
// `at` is the time of the last input; `typed` is the nickname field, or the swap list's filter; `from` the command a
// screen was opened by, where the cursor goes back to.
export type Menu = {
  id: string
  screen: MenuScreen
  sel: number
  page: number
  typed: string
  at: number
  from: number
}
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
  // How it evolves, as SUMMARY says it.
  evolves: string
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
  // Typed where the menu has no text field: meant for the prompt.
  | { kind: 'prompt'; text: string }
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
const WORDS = new Set(['up', 'down', 'left', 'right', 'enter', 'close', 'prev', 'next'])
// What a menu Client posted, checked: it comes from another thread.
export function isMenuAct(a: unknown): a is MenuAct {
  if (typeof a === 'string') return WORDS.has(a)
  if (typeof a !== 'object' || a === null || Object.keys(a).length !== 1) return false
  const { typed, pick, hover } = a as Record<string, unknown>
  return typeof typed === 'string' || Number.isInteger(pick) || Number.isInteger(hover)
}
type Row = { label: string; tag?: string; tone?: 'gold' | 'red' | 'blue'; go: (m: Menu) => Result }
type Result = { menu: Menu | null; run?: MenuRun }

export const MENU_IDLE_MS = 60_000

export const openMenu = (id: string, now: number): Menu => ({
  id,
  screen: 'cmd',
  sel: 0,
  page: 0,
  typed: '',
  at: now,
  from: 0,
})

const to = (m: Menu, screen: MenuScreen, typed = ''): Result => {
  const from = m.screen === 'cmd' ? m.sel : m.from
  return { menu: { ...m, screen, sel: screen === 'cmd' ? from : 0, page: 0, typed, from } }
}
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
          ? [{ label: `TAKE ${itemName(d.member.heldItem)}`, tone: 'blue' as const, go: () => run({ kind: 'take' }) }]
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
        label: `${nameOf(b)} Lv${level(b.xp)}${b.heldItem && !narrow ? ` · ${itemName(b.heldItem)}` : ''}`,
        go: () => run({ kind: 'swap', boxId: b.id }),
      }))
    }
    case 'name':
      // The field stays open until the name is saved, so a refused one can be fixed (register.tsx closes it).
      return [{ label: 'SAVE', go: m => ({ menu: m, run: { kind: 'nickname', name: m.typed } }) }, CANCEL]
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
export const columns = (m: Menu, narrow: boolean) =>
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
      // A letter where there is no field was meant for the prompt: the menu closes, so the keys go back there too.
      if (m.screen !== 'name' && m.screen !== 'swap')
        return a.typed ? { menu: null, run: { kind: 'prompt', text: a.typed } } : { menu: m }
      if (a.typed === '' && m.typed === '') return back(m)
      // Typing moves the cursor back to SAVE, so Enter after typing never cancels.
      if (m.screen === 'name') return { menu: { ...m, typed: a.typed.slice(0, NICK_MAX), sel: 0 } }
      return { menu: { ...m, typed: a.typed, page: 0, sel: 0 } }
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

// ── The panel, drawn over the band's text rows ──

export const MENU_KEYS: Record<string, MenuAct> = {
  up: 'up',
  down: 'down',
  left: 'left',
  right: 'right',
  return: 'enter',
  x: 'close',
  '<': 'prev',
  ',': 'prev',
  '>': 'next',
  '.': 'next',
}
const without = (...keys: string[]) => Object.fromEntries(Object.entries(MENU_KEYS).filter(([k]) => !keys.includes(k)))
// A text field types every letter, x too, and '.' and ',' (a nickname or Mr. Mime may hold '.'); < > still page.
const TEXT_KEYS = without('x', ',', '.')

const EDGE = `#${PANEL_EDGE.toString(16).padStart(6, '0')}`
const GOLD_INK = '#6b4a00'
const TONE = { gold: GOLD_INK, red: RED, blue: BLUE }
const WRAP = 44
// A piece of an info line: [text, fg, bg].
type Piece = [string, string, string?]

function screenOf(m: Menu, d: MenuData, narrow: boolean, room: number) {
  const name = callOf(d.member).toUpperCase()
  const say = (text: string, fg = INK): Piece[][] => wrap(text, room).map(l => [[l, fg]])
  const at = { hint: 'x back', edge: EDGE, lines: [] as Piece[][] }
  switch (m.screen) {
    case 'cmd':
      return {
        ...at,
        title: `${nameOf(d.member).toUpperCase()} Lv${d.level}`,
        hint: 'x close',
        lines: say(`What will you do with ${name}?`),
      }
    case 'summary':
      return { ...at, title: `SUMMARY ${name}`, hint: '↵/x back', lines: d.summary.flatMap(l => say(l)) }
    case 'items': {
      const isEmpty = entries(m, d, narrow).length === 1
      return { ...at, title: `BAG: give to ${name}`, lines: isEmpty ? say('Nothing to give or take.', HINT_GREY) : [] }
    }
    case 'evolve':
      return { ...at, title: `EVOLVE ${name}`, lines: d.evolvesNow.length ? [] : say(d.evolves, HINT_GREY) }
    case 'swap': {
      const find: Piece[][] = [
        [
          ['Find: ', HINT_GREY],
          [`${m.typed}▏`, INK],
        ],
      ]
      return {
        ...at,
        title: `SWAP ${name} WITH…`,
        hint: '⌫ back',
        lines: m.typed ? find : say('Pick one, or type a name to find it.', HINT_GREY),
      }
    }
    case 'name':
      return {
        ...at,
        title: 'NICKNAME',
        hint: '⌫ back',
        lines: [
          [[`Nickname for ${displayName(d.member.species, d.member.form)}:`, INK]],
          [[` ${`${m.typed}▏`.padEnd(NICK_MAX + 1)} `, INK, BUTTON]],
          ...say(`Up to ${NICK_MAX} letters. Empty: its own name.`, HINT_GREY),
        ] as Piece[][],
      }
    case 'deposit':
      return {
        ...at,
        title: `MOVE ${name} TO THE PC?`,
        edge: BLUE,
        lines: say(
          'It keeps its level, XP and item, but earns no XP or friendship in the box. /pokemon add brings it back.',
        ),
      }
    case 'release':
      return {
        ...at,
        title: 'RELEASE',
        edge: RED,
        lines: [...say(`Release ${name} back to the wild?`, RED), ...say("This can't be undone.")],
      }
  }
}

// The panel's parts and full size on a band `bandWidth` wide; `narrow`: the band is under 11 rows.
function layout(m: Menu, d: MenuData, bandWidth: number, narrow: boolean) {
  const s = screenOf(m, d, narrow, Math.max(1, Math.min(WRAP, bandWidth - 4)))
  const opts = entries(m, d, narrow)
  const cols = columns(m, narrow)
  const down = Math.ceil(opts.length / cols)
  const colW = Math.max(0, ...opts.map(o => widthOf(o.label) + (o.tag ? widthOf(o.tag) + 1 : 0))) + 3
  const p = pages(m, d, narrow)
  const pager = p > 1 ? ` ◂ ${m.page + 1}/${p} ▸ ` : ''
  const lineW = Math.max(0, ...s.lines.map(l => widthOf(l.map(([t]) => t).join(''))))
  const hintW = widthOf(s.hint) + 4 + (pager ? widthOf(pager) + 2 : 0)
  const w = 4 + Math.max(lineW, colW * cols, widthOf(s.title) + 4, hintW)
  return { ...s, opts, cols, down, colW, pager, w, h: s.lines.length + down + 2 }
}

// The band's rows for the panel, `columns` wide, laid out compact when the scene alone is under 11 rows: its own, and
// the top row (the region and ₽ pills) and bottom row it keeps clear. Measured on the first page, the fullest, so a page
// turn keeps the band's height.
export const menuHeight = (m: Menu, d: MenuData, columns: number, rows: number) =>
  layout({ ...m, page: 0 }, d, columns, rows < 11).h + 2

/**
 * The band's text rows with the menu's panel drawn over them, beside the clicked Pokémon.
 * @param anchor the clicked Pokémon's columns on the band.
 * @param narrow the compact layout; give the one `act` and `menuHeight` were given, or pages and height disagree.
 * @returns null when the band can't hold the panel's border and choices: the menu closes.
 */
export function menuView(
  menu: Menu,
  d: MenuData,
  band: TextRun[][],
  anchor: { x: number; width: number },
  narrow = band.length < 11,
): DialogProps<MenuAct> | null {
  const cells = band.map(row => row.flatMap(([t, fg, bg]) => [...t].map((ch): TextRun => [ch, fg, bg])))
  const rows = cells.length
  const bandWidth = cells[0]?.length ?? 0
  const at = layout(menu, d, bandWidth, narrow)
  // Info lines give way to a short band, keeping its top row (the pills) and bottom row clear; the border and the
  // choices can't.
  const lines = at.lines.slice(0, Math.max(0, rows - at.down - 4))
  const h = lines.length + at.down + 2
  if (h > rows || at.colW * at.cols + 2 > bandWidth) return null
  const w = Math.min(at.w, bandWidth)
  const right = anchor.x + anchor.width + 1
  const x = Math.max(
    0,
    Math.min(bandWidth - w, right + w <= bandWidth || bandWidth - right >= anchor.x ? right : anchor.x - w - 1),
  )
  const y = Math.max(0, rows - 1 - h)
  const inner = x + w - 1
  const hits: DialogHit<MenuAct>[] = []
  const put = (cx: number, cy: number, text: string, fg: string, bg = PANEL_BG, limit = x + w) => {
    const row = cells[cy]!
    for (const ch of text) {
      const n = widthOf(ch)
      if (cx + n > limit) return
      row[cx] = [ch, fg, bg]
      if (n === 2) row[cx + 1] = ['', fg, bg]
      cx += n
    }
  }
  const bar = (l: string, r: string, fill: string) => `${l}${fill.repeat(w - 2)}${r}`
  for (let r = 0; r < h; r++)
    put(x, y + r, r === 0 ? bar('┌', '┐', '─') : r === h - 1 ? bar('└', '┘', '─') : bar('│', '│', ' '), at.edge)
  put(x + 2, y, ` ${at.title} `, at.edge, PANEL_BG, inner)
  const hx = Math.max(x + 1, x + w - 3 - widthOf(at.hint))
  put(hx, y + h - 1, ` ${at.hint} `, at.edge, PANEL_BG, inner)
  // The hint reads like a button, so clicking it does what `x` does.
  hits.push({ y: y + h - 1, x0: hx, x1: Math.min(hx + widthOf(at.hint) + 2, inner), act: 'close' })
  if (at.pager) {
    // Each arrow takes its spaces with it: a target 3 cells wide.
    const end = x + 2 + widthOf(at.pager)
    put(x + 2, y + h - 1, at.pager, at.edge, PANEL_BG, inner)
    put(x + 2, y + h - 1, ' ◂ ', BLUE, PANEL_BG, inner)
    put(end - 3, y + h - 1, ' ▸ ', BLUE, PANEL_BG, inner)
    hits.push({ y: y + h - 1, x0: x + 2, x1: x + 5, act: 'prev' }, { y: y + h - 1, x0: end - 3, x1: end, act: 'next' })
  }
  lines.forEach((l, i) => {
    let cx = x + 2
    for (const [t, fg, bg] of l) {
      put(cx, y + 1 + i, t, fg, bg, inner - 1)
      cx += widthOf(t)
    }
  })
  at.opts.forEach((o, i) => {
    const bg = i === menu.sel ? BUTTON : PANEL_BG
    // Ink on the cursor's colour: blue and red on it fall short of WCAG AA.
    const fg = o.tone && i !== menu.sel ? TONE[o.tone] : INK
    // Column-major, as `act` moves the cursor: down a column, then across.
    const ox = x + 1 + Math.floor(i / at.down) * at.colW
    const oy = y + 1 + lines.length + (i % at.down)
    put(ox, oy, ' '.repeat(at.colW), fg, bg, inner)
    put(ox + 1, oy, `${i === menu.sel ? '▸' : ' '} ${o.label}`, fg, bg, inner)
    if (o.tag) put(ox + 4 + widthOf(o.label), oy, o.tag, GOLD_INK, bg, inner)
    hits.push({ y: oy, x0: ox, x1: Math.min(ox + at.colW, inner), act: { pick: i } })
  })
  const out = cells.map(row => {
    const runs: TextRun[] = []
    for (const [t, fg, bg] of row) {
      const last = runs[runs.length - 1]
      if (last && last[1] === fg && last[2] === bg) last[0] += t
      else runs.push([t, fg, bg])
    }
    return runs
  })
  const keys = menu.screen === 'name' || menu.screen === 'swap' ? TEXT_KEYS : MENU_KEYS
  const box = { x0: x, y0: y, x1: x + w, y1: y + h }
  return {
    lines: out,
    hits,
    keys,
    typed: menu.typed,
    field: menu.screen,
    box,
    ...(menu.screen === 'name' ? { max: NICK_MAX } : {}),
  }
}
