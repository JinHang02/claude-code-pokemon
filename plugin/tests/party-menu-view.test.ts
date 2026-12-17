// The party menu drawn over the band's text rows (menuView), and the dialog client's `keys` prop the menu uses.
import type { ClientElements, ClientKeyEvent, ClientSurface, JsonValue } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import Dialog from '../hooks/dialog'
import { BLUE, INK } from '../hooks/dialogs'
import type { DialogProps } from '../hooks/dialogs'
import { act, entries, menuHeight, menuView, MENU_KEYS, openMenu } from '../hooks/party-menu'
import type { Menu, MenuAct, MenuData, MenuScreen } from '../hooks/party-menu'
import type { TextRun } from '../hooks/sprite'
import { member } from './world'

const SKY = '#5b9bd0'
const band = (columns: number, rows: number): TextRun[][] =>
  Array.from({ length: rows }, () => [[' '.repeat(columns), '', SKY]])
const data = (over: Partial<MenuData> = {}): MenuData => ({
  member: member('pikachu', { id: 'p1', gender: 'male', heldItem: 'kings-rock' }),
  level: 24,
  isLead: false,
  partySize: 3,
  box: Array.from({ length: 20 }, (_, i) =>
    member(i % 2 ? 'charmander' : 'bulbasaur', {
      id: `b${i}`,
      gender: 'female',
      ...(i === 0 ? { heldItem: 'thunder-stone' } : {}),
    }),
  ),
  bag: [
    ['thunder-stone', 'Thunder Stone', 1, 'Raichu'],
    ['water-stone', 'Water Stone', 1],
    ['fire-stone', 'Fire Stone', 1],
    ['leaf-stone', 'Leaf Stone', 2],
    ['moon-stone', 'Moon Stone', 1],
    ['rare-candy', 'Rare Candy', 3],
    ['everstone', 'Everstone', 1],
  ],
  evolvesNow: ['raichu'],
  canEvolve: true,
  isStopped: false,
  evolves: 'Evolves with a Thunder Stone',
  summary: [
    'Level      Lv 24  No. 025 · Electric',
    'XP         ████████░░░░ 340/600',
    "Holds      King's Rock",
    'Together   1d 3h 8m',
    'Friendship ♥♥♥♥♥♥♥♥♥♥',
    // As long as Eevee's: a line past the panel's width wraps, or the panel would cover the clicked one.
    'Evolves with a Water Stone or with friendship by day (♥ 0%, 10h to go) or with friendship at night (♥ 0%, 10h to go)',
  ],
  ...over,
})
const at = (screen: MenuScreen, over: Partial<Menu> = {}): Menu => ({ ...openMenu('p1', 0), screen, ...over })
const SCREENS: MenuScreen[] = ['cmd', 'summary', 'items', 'evolve', 'swap', 'name', 'deposit', 'release']
const text = (p: DialogProps<unknown>) => p.lines.map(runs => runs.map(r => r[0]).join(''))
const cellsWide = (runs: TextRun[]) => runs.reduce((n, [t]) => n + [...t].length, 0)
const ANCHOR = { x: 20, width: 8 }

test('every screen fits inside a wide (140×11) and a narrow (60×9) band, rows and columns exact', () => {
  for (const [columns, rows] of [
    [140, 11],
    [60, 9],
  ] as const)
    for (const screen of SCREENS) {
      const p = menuView(at(screen), data(), band(columns, rows), ANCHOR)
      expect(p, `${screen} ${columns}x${rows}`).not.toBeNull()
      expect(p!.lines).toHaveLength(rows)
      for (const runs of p!.lines) expect(cellsWide(runs)).toBe(columns)
      for (const h of p!.hits) {
        expect(h.y >= 0 && h.y < rows && h.x0 >= 0 && h.x1 <= columns && h.x0 < h.x1).toBe(true)
      }
      const drawn = text(p!).join('\n')
      expect(drawn).toContain('┌')
      expect(drawn).toContain('┘')
    }
})

test('the command panel: title, prompt, ▸ on the cursor, x close in the bottom border', () => {
  const p = menuView(at('cmd', { sel: 2 }), data(), band(140, 11), ANCHOR)!
  const drawn = text(p).join('\n')
  expect(drawn).toContain(' PIKACHU ♂ Lv24 ')
  expect(drawn).toContain('What will you do with PIKACHU?')
  expect(drawn).toContain('▸ PET')
  expect(drawn).not.toContain('▸ SUMMARY')
  expect(text(p).find(l => l.includes('└'))).toContain(' x close ')
})

test('the panel never covers the clicked Pokémon on the wide band, near either edge or in the middle', () => {
  for (const x of [0, 4, 60, 100, 132]) {
    const anchor = { x, width: 8 }
    for (const screen of SCREENS) {
      const p = menuView(at(screen), data(), band(140, 11), anchor)!
      for (const runs of p.lines) {
        const row = runs.flatMap(([t, , bg]) => [...t].map(ch => [ch, bg]))
        for (let c = x; c < x + 8; c++) expect(row[c], `${screen} at ${x}`).toEqual([' ', SKY])
      }
    }
  }
})

test('each option and both pager arrows have a hit on their own text', () => {
  const p = menuView(at('swap'), data(), band(140, 11), ANCHOR)!
  const lines = text(p)
  const shown = entries(at('swap'), data(), false)
  shown.forEach((e, i) => {
    const h = p.hits.find(h => typeof h.act === 'object' && 'pick' in h.act && h.act.pick === i)
    expect(h, e.label).toBeDefined()
    expect([...lines[h!.y]!].slice(h!.x0, h!.x1).join('')).toContain(e.label)
  })
  const arrow = (act: string) => {
    const h = p.hits.find(h => h.act === act)!
    return [...lines[h.y]!].slice(h.x0, h.x1).join('')
  }
  expect(arrow('prev')).toBe(' ◂ ')
  expect(arrow('next')).toBe(' ▸ ')
  expect(lines.find(l => l.includes('└'))).toContain(' ◂ 1/4 ▸ ')
})

test('the back/close hint in the bottom border is a button that goes back', () => {
  for (const screen of ['cmd', 'items', 'swap', 'summary'] as const) {
    const p = menuView(at(screen), data(), band(140, 11), ANCHOR)!
    const h = p.hits.find(h => h.act === 'close')
    expect(h, screen).toBeDefined()
    expect([...text(p)[h!.y]!].slice(h!.x0, h!.x1).join(''), screen).toMatch(/ (x|↵\/x|⌫) (back|close) /)
  }
})

test('the hint and the pager share the bottom border at 60 columns without touching', () => {
  for (const screen of ['items', 'swap'] as const) {
    const bottom = text(menuView(at(screen), data(), band(60, 9), ANCHOR)!).find(l => l.includes('└'))!
    const pager = bottom.indexOf(' ◂ ')
    const hint = bottom.indexOf(screen === 'swap' ? ' ⌫ back ' : ' x back ')
    expect(pager).toBeGreaterThan(-1)
    expect(hint).toBeGreaterThan(pager + ' ◂ 1/9 ▸ '.length)
  }
})

test('a narrow band lays the commands out in three columns, filled down then across, as the arrows move', () => {
  const d = data()
  const p = menuView(at('cmd'), d, band(60, 9), ANCHOR)!
  const pick = (i: number) => p.hits.find(h => typeof h.act === 'object' && 'pick' in h.act && h.act.pick === i)!
  // Ten choices: columns of 4, 4 and 2.
  expect([0, 1, 2, 3].map(i => pick(i).x0)).toEqual(Array(4).fill(pick(0).x0))
  expect([4, 5, 6, 7].map(i => pick(i).x0)).toEqual(Array(4).fill(pick(4).x0))
  expect([8, 9].map(i => pick(i).x0)).toEqual(Array(2).fill(pick(8).x0))
  expect(pick(4).x0).toBeGreaterThan(pick(0).x0)
  expect(pick(8).x0).toBeGreaterThan(pick(4).x0)
  for (const [from, to] of [
    [0, 4],
    [4, 8],
    [1, 5],
    [5, 9],
  ]) {
    const moved = act(at('cmd', { sel: from }), 'right', d, true, 1).menu!.sel
    expect(moved).toBe(to)
    expect(pick(moved).y).toBe(pick(from!).y)
  }
  // From the last row of the middle column there is no neighbour to the right: the cursor stays.
  expect(act(at('cmd', { sel: 7 }), 'right', d, true, 1).menu!.sel).toBe(7)
  // Wide: two columns of five.
  const wide = menuView(at('cmd'), d, band(140, 11), ANCHOR)!
  const w = (i: number) => wide.hits.find(h => typeof h.act === 'object' && 'pick' in h.act && h.act.pick === i)!
  expect(w(5).y).toBe(w(0).y)
  expect(w(5).x0).toBeGreaterThan(w(0).x0)
})

test('labels name items, not ids: TAKE <item> in the Bag, and the swap list on a wide band', () => {
  expect(text(menuView(at('items'), data(), band(140, 11), ANCHOR)!).join('\n')).toContain("TAKE King's Rock")
  expect(text(menuView(at('swap'), data(), band(140, 11), ANCHOR)!).join('\n')).toContain('· Thunder Stone')
})

test('text-field screens let every letter type: no x in their keys, and the hint says ⌫ back', () => {
  for (const screen of ['name', 'swap'] as const) {
    const p = menuView(at(screen), data(), band(140, 11), ANCHOR)!
    expect(p.keys).toBeDefined()
    expect(Object.hasOwn(p.keys!, 'x')).toBe(false)
    expect(p.keys!.return).toBe('enter')
    expect(text(p).find(l => l.includes('└'))).toContain(' ⌫ back ')
  }
  // A nickname may hold '.' (Mr. Mime's name too), so it types in either field; < > and the arrows still page.
  for (const screen of ['name', 'swap'] as const) {
    const keys = menuView(at(screen), data(), band(140, 11), ANCHOR)!.keys!
    expect([',', '.'].filter(k => Object.hasOwn(keys, k))).toEqual([])
    expect([keys['<'], keys['>']]).toEqual(['prev', 'next'])
  }
  expect(menuView(at('cmd'), data(), band(140, 11), ANCHOR)!.keys).toEqual(MENU_KEYS)
  expect(MENU_KEYS).toEqual({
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
  })
})

test('EVOLVE with nothing ready says how it evolves, as SUMMARY does; with one ready, it does not', () => {
  const none = text(menuView(at('evolve'), data({ evolvesNow: [] }), band(140, 11), ANCHOR)!).join('\n')
  expect(none).toContain('Evolves with a Thunder Stone')
  const ready = text(menuView(at('evolve'), data(), band(140, 11), ANCHOR)!).join('\n')
  expect(ready).not.toContain('Evolves with a Thunder Stone')
})

test('the name screen shows the field with its text, and hands that text to the client as it opens', () => {
  const p = menuView(at('name', { typed: 'Sparky' }), data(), band(60, 9), ANCHOR)!
  expect(text(p).join('\n')).toContain('Sparky▏')
  expect(p.typed).toBe('Sparky')
})

test('the panel keeps off the top row, where the region and ₽ pills sit, and off the bottom row', () => {
  const long = data({ summary: Array.from({ length: 20 }, (_, i) => `line ${i}`) })
  for (const [columns, rows] of [
    [60, 9],
    [60, 11],
    [140, 11],
  ] as const)
    for (const screen of ['cmd', 'summary', 'items', 'swap'] as const) {
      const lines = text(menuView(at(screen), long, band(columns, rows), ANCHOR)!)
      const label = `${screen} at ${columns}×${rows}`
      expect(lines[0]!.trim(), label).toBe('')
      expect(lines[rows - 1]!.trim(), label).toBe('')
    }
})

test('a band too short for the panel even at the starter rows gives null, and menuHeight says what it needs', () => {
  expect(menuView(at('cmd'), data(), band(140, 3), ANCHOR)).toBeNull()
  expect(menuView(at('cmd'), data(), band(20, 11), ANCHOR)).toBeNull()
  const need = menuHeight(at('cmd'), data(), 140, 11)
  expect(need).toBe(10)
  expect(menuView(at('cmd'), data(), band(140, need), ANCHOR)).not.toBeNull()
  // A long summary is cut to the band rather than closing the menu.
  const long = data({ summary: Array.from({ length: 20 }, (_, i) => `line ${i}`) })
  expect(menuHeight(at('summary'), long, 140, 11)).toBe(24)
  expect(menuView(at('summary'), long, band(140, 11), ANCHOR)).not.toBeNull()
})

test("on a band too narrow for either side, the panel covers at most the Pokémon's last column", () => {
  const p = menuView(at('cmd'), data(), band(60, 9), { x: 10, width: 8 })!
  for (const runs of p.lines) {
    const row = runs.flatMap(([t, , bg]) => [...t].map(ch => [ch, bg]))
    for (let c = 10; c < 17; c++) expect(row[c]).toEqual([' ', SKY])
  }
})

test('a selected row in a tone is drawn in ink on the cursor colour, for contrast; unselected keeps its tone', () => {
  const fgOf = (p: DialogProps<unknown>, label: string) => p.lines.flat().find(([t]) => t.includes(label))?.[1]
  const d = data()
  expect(fgOf(menuView(at('deposit', { sel: 1 }), d, band(140, 11), ANCHOR)!, 'YES, MOVE IT')).toBe(INK)
  expect(fgOf(menuView(at('deposit', { sel: 0 }), d, band(140, 11), ANCHOR)!, 'YES, MOVE IT')).toBe(BLUE)
  expect(fgOf(menuView(at('release', { sel: 1 }), d, band(140, 11), ANCHOR)!, ' YES')).toBe(INK)
})

test('resizing re-clamps the panel inside the band, even when the Pokémon is now past its edge', () => {
  for (const columns of [140, 90, 60]) {
    const p = menuView(at('cmd'), data(), band(columns, 11), { x: 130, width: 8 })!
    const lines = text(p)
    const top = lines.find(l => l.includes('┌'))!
    expect(top.indexOf('┐')).toBeGreaterThan(top.indexOf('┌'))
    expect(top.indexOf('┐')).toBeLessThan(columns)
    expect(lines.filter(l => l.includes('│')).every(l => l.split('│').length === 3)).toBe(true)
  }
})

test('a shiny name takes two cells for ✨, so the border still lines up', () => {
  const shiny = data({ member: member('pikachu', { id: 'p1', isShiny: true, gender: 'male' }) })
  const p = menuView(at('cmd'), shiny, band(140, 11), ANCHOR)!
  const wide = (t: string) => [...t].reduce((n, ch) => n + (ch === '✨' ? 2 : ch === '' ? 0 : 1), 0)
  for (const runs of p.lines) expect(runs.reduce((n, [t]) => n + wide(t), 0)).toBe(140)
})

// ── The dialog client with the menu's keys ──

type Typed = { typed: string }
// `onPost`: the host's answer to a post, which may redraw the client with new props.
function mount(first: DialogProps<MenuAct>, onPost: (data: JsonValue) => void = () => {}) {
  let props = first
  const posts: JsonValue[] = []
  let onKey: ((e: ClientKeyEvent) => void) | null = null
  const s = {
    ...{ beneath: [], isWindowFocused: true, isMotionReduced: false },
    elements: { Box: (p: unknown) => p, Text: (p: unknown) => p } as unknown as ClientElements,
    state: undefined as Typed | undefined,
    setState: (next: Typed) => void (s.state = next),
    columns: 10,
    rows: 1,
    every: () => () => {},
    onPointer: () => () => {},
    onKey: (fn: (e: ClientKeyEvent) => void) => {
      onKey = fn
      return () => (onKey = null)
    },
    post: (data: JsonValue) => {
      posts.push(data)
      onPost(data)
    },
  }
  const draw = () => Dialog(props, s as unknown as ClientSurface<Typed>)
  draw()
  return {
    posts,
    redraw: (next: DialogProps<MenuAct>) => {
      props = next
      draw()
    },
    key: (e: ClientKeyEvent) => {
      onKey?.(e)
      draw()
    },
  }
}
const LINES: DialogProps['lines'] = [[[' ', '', '']]]

test('with keys, mapped keys still act after typing, and Backspace edits the text', () => {
  const d = mount({
    lines: LINES,
    hits: [],
    keys: { return: 'enter', down: 'down', '>': 'next' },
    typed: 'Spa',
    field: 'name',
  })
  d.key({ key: 'x' })
  d.key({ key: 'return' })
  d.key({ key: 'down' })
  d.key({ key: '>' })
  d.key({ key: 'backspace' })
  // Each act carries the text typed before it: a post in the same frame replaces the letter's.
  const at = (act: string) => ({ act, typed: 'Spax', field: 'name' })
  expect(d.posts).toEqual([{ typed: 'Spax' }, at('enter'), at('down'), at('next'), { typed: 'Spa' }])
})

// The client and the model together, as the band runs them: each post acts on the menu, which redraws the client.
function hosted(first: Menu, d: MenuData) {
  let m = first
  const view = () => menuView(m, d, band(140, 11), ANCHOR)!
  const c = mount(view(), data => {
    const a = (typeof data === 'object' && data !== null && 'act' in data ? data.act : data) as MenuAct
    m = act(m, a, d, false, 1).menu ?? m
    c.redraw(view())
  })
  return { c, menu: () => m }
}

test('with keys, the model owns the text: its 12-letter cap holds, and a new screen starts empty', () => {
  const d = data()
  const h = hosted(at('name'), d)
  for (const ch of 'abcdefghijklmno') h.c.key({ key: ch })
  h.c.key({ key: 'backspace' })
  expect(h.menu().typed).toBe('abcdefghijk')
  // The name field opened from the command screen is empty, with no re-keying.
  const cmd = hosted(at('cmd', { sel: 6 }), d)
  cmd.c.key({ key: 'return' })
  expect(cmd.menu().screen).toBe('name')
  cmd.c.key({ key: 'q' })
  expect(cmd.menu().typed).toBe('q')
})

test('letters typed faster than the menu redraws all arrive, in order; a new screen starts from its own text', () => {
  const name = { lines: LINES, hits: [], keys: MENU_KEYS, typed: '', field: 'name', max: 12 }
  // The host hasn't answered yet: each key redraws the client with the props it had.
  const d = mount(name)
  for (const ch of 'Sparky2') d.key({ key: ch })
  d.key({ key: 'backspace' })
  expect(d.posts.at(-2)).toEqual({ typed: 'Sparky2' })
  expect(d.posts.at(-1)).toEqual({ typed: 'Sparky' })
  d.redraw({ ...name, field: 'cmd' })
  d.redraw({ ...name, typed: 'Pre' })
  d.key({ key: 'z' })
  expect(d.posts.at(-1)).toEqual({ typed: 'Prez' })
})

test('a full field takes no more letters: Backspace after one takes off a letter shown, redrawn or not', () => {
  const d = mount({ lines: LINES, hits: [], keys: { return: 'enter' }, typed: 'abcdefghijkl', max: 12 })
  d.key({ key: 'm' })
  d.key({ key: 'backspace' })
  expect(d.posts).toEqual([{ typed: 'abcdefghijk' }])
})

test('with keys, Backspace on an empty field still posts the empty text, so the menu can go back', () => {
  const d = mount({ lines: LINES, hits: [], keys: MENU_KEYS })
  d.key({ key: 'backspace' })
  d.key({ key: 'x' })
  expect(d.posts).toEqual([{ typed: '' }, { act: 'close', typed: '', field: '' }])
})
