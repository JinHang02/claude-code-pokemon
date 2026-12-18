// The party menu in the band: a click on one of your own Pokémon opens its menu (fullscreen, no wild Pokémon out),
// each choice runs the command it stands for and toasts its answer, and the menu closes by a click elsewhere, by itself
// after a minute without input, when a prompt is sent, or when the prompt is edited (a paste).
import type { PromptEditInput } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { BUTTON, PANEL_BG } from '../hooks/dialogs'
import { MENU_IDLE_MS } from '../hooks/party-menu'
import { emptySave, xpForLevel } from '../hooks/save'
import type { Member, Save } from '../hooks/save'
import type { TextRun } from '../hooks/sprite'
import { WAKE_MS } from '../hooks/wake'
import { answerTools, bash, begin, cmd, hourAt, KIT, LIST, lv, member } from './world'
import type { Net } from './world'

const SLOW = { timeoutMs: 180_000 }
type Hit = { y: number; x0: number; x1: number; act: unknown }
type Node = {
  type?: string
  props?: Record<string, unknown> & { key?: string; props?: { lines?: TextRun[][]; hits?: Hit[]; top?: number } }
}
type Band = {
  pointer: (e: { type: 'down'; x: number; y: number; button: 'left'; in?: string }) => Promise<void>
  post: (data: unknown, scope?: { in?: string }) => Promise<void>
  key: (e: { key: string; in?: string }) => Promise<void>
  drawn: () => Promise<unknown>
  redraw: () => Promise<void>
}

// A sprite whose left half is one colour and right half another, so which way it faces shows.
const halves = (left: number, right: number) => {
  const c = (rgb: number) => `${(rgb >> 16) & 255};${(rgb >> 8) & 255};${rgb & 255}`
  const cell = (rgb: number) => `\x1b[38;2;${c(rgb)}m\x1b[48;2;${c(rgb)}m▀\x1b[0m`
  return Array.from({ length: 4 }, () => cell(left).repeat(2) + cell(right).repeat(2)).join('\n')
}
const hex = (rgb: number) => `#${rgb.toString(16).padStart(6, '0')}`
const PIKA = [0xff0000, 0xff8000] as const
const EEVEE = [0x00a000, 0x00ff00] as const
const RATTATA = [0x0000c0, 0x6060ff] as const
const CHARMANDER = [0xc000c0, 0xff60ff] as const
const SPRITE_COLORS = [...PIKA, ...EEVEE, ...RATTATA, ...CHARMANDER].map(hex)
// Noon, so no night dims the colours.
const net = (): Net => ({
  isOnline: true,
  list: JSON.stringify(LIST),
  now: hourAt(12),
  sprites: {
    pikachu: halves(...PIKA),
    eevee: halves(...EEVEE),
    rattata: halves(...RATTATA),
    charmander: halves(...CHARMANDER),
    caterpie: halves(0x30c030, 0x30c030),
  },
})

const mountAt = ($: { ui: { mount: (t: never) => Promise<unknown> } }, isFullscreen = true, maxRows = 30) =>
  $.ui.mount({
    plugin: 'pokemon',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isWorking: false, maxRows, bodyColumns: 140 },
    viewport: { columns: 140, rows: 40, isFullscreen },
  } as never) as Promise<Band>

async function layers(band: Band): Promise<Node[]> {
  await band.redraw()
  const out: Node[] = []
  const walk = (node: unknown) => {
    if (typeof node !== 'object' || node === null) return
    const n = node as Node
    if (n.type === 'Client' || n.type === 'Raster') out.push(n)
    else for (const child of Object.values(node)) walk(child)
  }
  walk(await band.drawn())
  return out
}
const keys = async (band: Band) => (await layers(band)).map(n => n.props?.key)
const isMenuOpen = async (band: Band) => (await keys(band)).some(k => /^menu\d*$/.test(k ?? ''))
// The band's text rows as one Client kind (`aim` or `menu`) draws them, strips put back together.
async function rowsOf(band: Band, kind: 'aim' | 'menu') {
  const drawn = (await layers(band)).filter(n => new RegExp(`^${kind}\\d*$`).test(n.props?.key ?? ''))
  return {
    lines: drawn.flatMap(n => n.props?.props?.lines ?? []),
    hits: drawn.flatMap(n => (n.props?.props?.hits ?? []).map(h => ({ ...h, y: h.y + (n.props?.props?.top ?? 0) }))),
  }
}
type Cell = { ch: string; fg: string; bg: string }
const cells = (lines: TextRun[][]): Cell[][] =>
  lines.map(row => row.flatMap(([t, fg, bg]) => [...t].map(ch => ({ ch, fg, bg }))))
const textOf = (lines: TextRun[][]) => cells(lines).map(r => r.map(c => c.ch).join(''))
// Where `rgb` is first drawn, left to right in the first row that has it.
function find(lines: TextRun[][], rgb: number): { x: number; y: number } | null {
  const want = hex(rgb)
  const grid = cells(lines)
  for (let y = 0; y < grid.length; y++) {
    const x = (grid[y] ?? []).findIndex(c => c.fg === want || c.bg === want)
    if (x >= 0) return { x, y }
  }
  return null
}
// A cell of plain scenery: no panel, no Pokémon.
function emptyCell(lines: TextRun[][], hits: Hit[]): { x: number; y: number } {
  const grid = cells(lines)
  for (let y = grid.length - 1; y >= 0; y--)
    for (let x = 0; x < (grid[y]?.length ?? 0); x++) {
      const c = grid[y]?.[x]
      const isHit = hits.some(h => h.y === y && x >= h.x0 && x < h.x1)
      const colors = [c?.fg, c?.bg]
      if (!isHit && !colors.some(k => [PANEL_BG, BUTTON, ...SPRITE_COLORS].includes(k ?? ''))) return { x, y }
    }
  throw new Error('no empty cell')
}
async function wake(band: Band) {
  await band.post({ move: { x: 10, y: 0 } }, { in: 'edge0' })
  await band.redraw()
}
// Wakes the band and clicks the Pokémon drawn in `rgb`.
async function clickOn(band: Band, rgb: number, clock: { advance: (ms: number) => Promise<void> }) {
  await wake(band)
  let at = find((await rowsOf(band, 'aim')).lines, rgb)
  // Another may stand in front of it, and awake they all stand still: a click on empty band wakes a dozing party, then
  // the band sleeps so they walk, then look again.
  for (let i = 0; i < 20 && !at; i++) {
    const { lines, hits } = await rowsOf(band, 'aim')
    await band.post(emptyCell(lines, hits), { in: 'aim' })
    for (let t = 0; t < WAKE_MS + 4000; t += 250) await clock.advance(250)
    // Woken, a tick turns it to text.
    await wake(band)
    await clock.advance(250)
    await wake(band)
    at = find((await rowsOf(band, 'aim')).lines, rgb)
  }
  expect(at).not.toBeNull()
  await band.post({ x: at?.x ?? 0, y: at?.y ?? 0 }, { in: 'aim' })
  await band.redraw()
}
// Clicks the menu's choice labelled `label`, as the person does.
async function choose(band: Band, label: string) {
  const { lines, hits } = await rowsOf(band, 'menu')
  const rows = textOf(lines)
  const hit = hits.find(h => (rows[h.y] ?? '').slice(h.x0, h.x1).includes(label))
  expect([label, Boolean(hit)]).toEqual([label, true])
  await band.pointer({ type: 'down', x: hit?.x0 ?? 0, y: hit?.y ?? 0, button: 'left', in: 'menu' })
}
const menuText = async (band: Band) => textOf((await rowsOf(band, 'menu')).lines).join('\n')
const last = (toasts: string[]) => toasts[toasts.length - 1]

const pair = (extra: Partial<Save> = {}, a: Partial<Member> = {}) => ({
  ...emptySave(),
  party: [member('pikachu'), member('eevee', a)],
  ...extra,
})
async function setUp($: never, on: never, saved: Save, maxRows = 30) {
  const w = await begin($, on, saved, undefined, undefined, net())
  await cmd($, 'pokemon', 'party')
  return { w, band: await mountAt($ as never, true, maxRows) }
}

test('a click on your own Pokémon opens its menu; a click on empty band opens nothing', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  await wake(band)
  await band.post({ x: 3, y: 0 }, { in: 'aim' })
  expect(await isMenuOpen(band)).toBe(false)
  await clickOn(band, EEVEE[0], w.clock)
  expect(await isMenuOpen(band)).toBe(true)
  expect(await menuText(band)).toContain('What will you do with EEVEE?')
})

test(
  'hovered, the whole party stands still where it is; WAKE_MS after the pointer leaves, it walks on',
  KIT,
  async ($, on) => {
    const { w, band } = await setUp($ as never, on as never, pair())
    const where = async () => {
      const { lines } = await rowsOf(band, 'aim')
      return [find(lines, PIKA[0]), find(lines, EEVEE[0])]
    }
    await wake(band)
    // A tick to stop them.
    await w.clock.advance(250)
    await wake(band)
    const first = await where()
    // Hovering on: still awake, still standing.
    for (let t = 0; t < 4000; t += 250) {
      await w.clock.advance(250)
      if (t % 1000 === 0) await wake(band)
    }
    await band.redraw()
    expect(await where()).toEqual(first)
    // Let go: asleep, they walk; woken again, they stand where they got to.
    for (let t = 0; t < WAKE_MS + 6000; t += 250) await w.clock.advance(250)
    await wake(band)
    expect(await where()).not.toEqual(first)
  },
)

test('the clicked one stands still facing front while its menu is open', KIT, async ($, on) => {
  // Alone, so no one walks in front of it.
  const { w, band } = await setUp($ as never, on as never, { ...emptySave(), party: [member('eevee')] })
  await clickOn(band, EEVEE[0], w.clock)
  const where = async () => {
    const { lines } = await rowsOf(band, 'menu')
    return { left: find(lines, EEVEE[0])?.x ?? -1, right: find(lines, EEVEE[1])?.x ?? -1 }
  }
  const first = await where()
  // Unmirrored, as drawn: facing the viewer, its left half on the left.
  expect(first.left).toBeLessThan(first.right)
  for (let t = 0; t < 5000; t += 250) await w.clock.advance(250)
  expect(await where()).toEqual(first)
})

test('a click on empty band closes the menu, a click on another of yours opens its menu', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  await clickOn(band, EEVEE[0], w.clock)
  let pika = find((await rowsOf(band, 'menu')).lines, PIKA[0])
  // The panel may cover it, and awake they all stand still: close it, let them walk, and open Eevee's again.
  for (let i = 0; i < 10 && !pika; i++) {
    const { lines, hits } = await rowsOf(band, 'menu')
    await band.pointer({ type: 'down', ...emptyCell(lines, hits), button: 'left', in: 'menu' })
    for (let t = 0; t < WAKE_MS + 4000; t += 250) await w.clock.advance(250)
    await clickOn(band, EEVEE[0], w.clock)
    pika = find((await rowsOf(band, 'menu')).lines, PIKA[0])
  }
  expect(pika).not.toBeNull()
  await band.pointer({ type: 'down', x: pika?.x ?? 0, y: pika?.y ?? 0, button: 'left', in: 'menu' })
  expect(await menuText(band)).toContain('What will you do with PIKACHU?')
  const { lines, hits } = await rowsOf(band, 'menu')
  // A click on the panel itself, past its choices (one gives it the keys), keeps it open.
  const corner = textOf(lines).findIndex(r => r.includes('┌'))
  const x = textOf(lines)[corner]?.indexOf('┌') ?? 0
  await band.pointer({ type: 'down', x: x + 1, y: corner, button: 'left', in: 'menu' })
  expect(await menuText(band)).toContain('What will you do with PIKACHU?')
  const empty = emptyCell(lines, hits)
  await band.pointer({ type: 'down', x: empty.x, y: empty.y, button: 'left', in: 'menu' })
  expect(await isMenuOpen(band)).toBe(false)
  await clickOn(band, EEVEE[0], w.clock)
  await band.post({ x: 3, y: 0 }, { in: 'edge0' })
  expect(await isMenuOpen(band)).toBe(false)
})

// The sprites are sized to leave the scene taller than any panel on a band short enough for its narrow layout, so the
// band seldom has to grow; on the shortest band with strips every screen opens.
test('on the shortest band with strips every screen of the menu opens, within the band', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair({ box: [member('rattata')] }), 11)
  const height = async () =>
    (await layers(band))
      .filter(n => !['region', 'shop'].includes(n.props?.key ?? ''))
      .reduce((sum, n) => sum + Number(n.props?.height ?? n.props?.rows), 0)
  const closed = await height()
  expect(closed).toBeLessThanOrEqual(11)
  for (const screen of ['SUMMARY', 'ITEM', 'EVOLVE', 'SWAP W/ PC', 'NICKNAME', 'MOVE TO PC', 'RELEASE']) {
    await clickOn(band, EEVEE[0], w.clock)
    await choose(band, screen)
    expect([screen, await isMenuOpen(band)]).toEqual([screen, true])
    expect(await height()).toBeLessThanOrEqual(11)
    await band.post({ x: 3, y: 0 }, { in: 'edge0' })
  }
  expect(await isMenuOpen(band)).toBe(false)
  expect(await height()).toBe(closed)
})

// Two of a kind: the menu acts on one, the command on the other, and both answer alike.
const twins = (extra: Partial<Save> = {}, a: Partial<Member> = {}) => {
  const [e1, e2] = [member('eevee', a), member('eevee', a)]
  return { e1, e2, saved: { ...emptySave(), party: [member('pikachu'), e1, e2], ...extra } as Save }
}
const eevees = (w: { saveNow: () => Save }) => w.saveNow().party.filter(m => m.species === 'eevee')

test('MOVE TO PC and RELEASE answer as /pokemon deposit and release do', SLOW, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, twins().saved)
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'MOVE TO PC')
  await choose(band, 'YES, MOVE IT')
  expect(eevees(w)).toHaveLength(1)
  expect(await isMenuOpen(band)).toBe(false)
  const viaMenu = last(w.toasts)
  expect(viaMenu).toBe(await cmd($, 'pokemon', `deposit id ${eevees(w)[0]?.id}`))
  expect(viaMenu).toBe('Eevee (Lv 1) went into the PC box.')
  for (const m of w.saveNow().box ?? []) await cmd($, 'pokemon', `add id ${m.id}`)
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'RELEASE')
  await choose(band, 'YES')
  expect(eevees(w)).toHaveLength(1)
  const released = last(w.toasts)
  expect(released).toBe(await cmd($, 'pokemon', `release id ${eevees(w)[0]?.id}`))
  expect(released).toBe('Bye bye, Eevee (Lv 1, party)! It went back to the wild.')
})

test('LEAD answers as /pokemon <name> does', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  const eevee = w.saveNow().party[1]
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'LEAD')
  expect(w.saveNow().party[0]?.id).toBe(eevee?.id)
  expect(last(w.toasts)).toBe(await cmd($, 'pokemon', `id ${eevee?.id}`))
})

test('ITEM gives a stone that evolves it, refuses one it cannot use, and takes what it holds', SLOW, async ($, on) => {
  answerTools(on)
  const { saved } = twins({ bag: { 'water-stone': 2, 'fire-stone': 2, 'soothe-bell': 1 } }, { gender: 'male' })
  const { w, band } = await setUp($ as never, on as never, saved)
  for (let i = 0; i < 40 && !eevees(w).every(m => m.next); i++) await w.clock.advance(250)
  // Fire first: refused, and it stays in the Bag.
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'ITEM')
  await choose(band, 'Fire Stone')
  const refused = last(w.toasts)
  expect(refused).toBe("Eevee can't use a Fire Stone.")
  expect(w.saveNow().bag?.['fire-stone']).toBe(2)
  const twin = w.saveNow().party[2]
  expect(await cmd($, 'pokemon', `give fire-stone id ${twin?.id}`)).toBe(refused)
  // A hold item, then TAKE it back.
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'ITEM')
  await choose(band, 'Soothe Bell')
  expect(last(w.toasts)).toBe('Eevee is now holding a Soothe Bell.')
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'ITEM')
  await choose(band, 'TAKE Soothe Bell')
  expect(last(w.toasts)).toBe("Eevee's Soothe Bell went back to your Bag.")
  // A Water Stone evolves it, as the command does.
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'ITEM')
  expect(await menuText(band)).toContain('→ Vaporeon')
  await choose(band, 'Water Stone')
  // The band grew for the menu, so the evolution screen plays, and its toast comes as it ends.
  const evolved = () => w.toasts.some(t => /Eevee evolved into Vaporeon!/.test(t))
  for (let i = 0; i < 80 && !evolved(); i++) await w.clock.advance(250)
  expect(w.saveNow().party.some(m => m.species === 'vaporeon')).toBe(true)
  // Told once: the animation's own toast says it, as for /pokemon give.
  expect(w.toasts.filter(t => /Eevee evolved into Vaporeon!/.test(t))).toHaveLength(1)
})

test('the Bag turns its pages with the band at one height, and no item shows on two pages', KIT, async ($, on) => {
  const ids = ['fire-stone', 'water-stone', 'thunder-stone', 'leaf-stone', 'ice-stone', 'moon-stone', 'sun-stone']
  const { w, band } = await setUp($ as never, on as never, pair({ bag: Object.fromEntries(ids.map(i => [i, 1])) }))
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'ITEM')
  const seen: string[] = []
  const heights = new Set<number>()
  for (let page = 0; page < 4; page++) {
    const { lines, hits } = await rowsOf(band, 'menu')
    heights.add(lines.length)
    const text = textOf(lines)
    seen.push(
      ...hits
        .filter(h => typeof h.act === 'object' && h.act !== null && 'pick' in h.act)
        .map(h =>
          (text[h.y] ?? '')
            .slice(h.x0, h.x1)
            .replace(/[▸×\d]/g, '')
            .trim(),
        )
        .filter(l => /Stone/.test(l)),
    )
    const next = hits.find(h => h.act === 'next')
    if (!next || /◂ (\d+)\/\1 ▸/.test(text.join('\n'))) break
    await band.pointer({ type: 'down', x: next.x0 + 1, y: next.y, button: 'left', in: 'menu' })
  }
  expect(heights.size).toBe(1)
  expect(seen.length).toBe(new Set(seen).size)
  expect(new Set(seen).size).toBe(ids.length)
})

test('EVOLVE stops and restarts evolving as /pokemon everstone does', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair({ evolution: 'manual' }))
  for (let i = 0; i < 40 && !w.saveNow().party[1]?.next; i++) await w.clock.advance(250)
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'EVOLVE')
  await choose(band, 'STOP EVOLVING')
  expect(last(w.toasts)).toBe("Eevee holds an everstone: it won't evolve.")
  expect(w.saveNow().party[1]?.heldItem).toBe('everstone')
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'EVOLVE')
  await choose(band, 'LET IT EVOLVE AGAIN')
  expect(last(w.toasts)).toBe('Eevee dropped its everstone and can evolve again.')
})

test('EVOLVE INTO … NOW evolves one that is ready, even one whose id reads like a level', SLOW, async ($, on) => {
  answerTools(on)
  const ready = member('charmander', { id: 'lv123456', xp: xpForLevel(16) })
  const saved = { ...emptySave(), evolution: 'manual', party: [member('pikachu'), ready] } as Save
  const { w, band } = await setUp($ as never, on as never, saved)
  for (let i = 0; i < 80 && !w.toasts.some(t => /ready to evolve/.test(t)); i++) await w.clock.advance(250)
  await clickOn(band, CHARMANDER[0], w.clock)
  await choose(band, 'EVOLVE')
  await choose(band, 'EVOLVE INTO CHARMELEON NOW')
  for (let i = 0; i < 40 && w.saveNow().party[1]?.species !== 'charmeleon'; i++) await w.clock.advance(250)
  expect(w.saveNow().party[1]?.species).toBe('charmeleon')
  expect(w.toasts.filter(t => /Charmander evolved into Charmeleon!/.test(t))).toHaveLength(1)
})

test('SWAP W/ PC swaps it for a boxed one, and the band draws the new one', KIT, async ($, on) => {
  const boxed = member('rattata')
  const { w, band } = await setUp($ as never, on as never, pair({ box: [boxed] }))
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'SWAP W/ PC')
  await choose(band, 'Rattata')
  expect(last(w.toasts)).toBe('Eevee went to the PC box, and Rattata joined the party!')
  expect(w.saveNow().party[1]?.id).toBe(boxed.id)
  expect(await isMenuOpen(band)).toBe(false)
  const { lines } = await rowsOf(band, 'aim')
  expect(find(lines, RATTATA[0])).not.toBeNull()
  expect(find(lines, EEVEE[0])).toBeNull()
})

test(
  'a letter past the nickname limit is not taken, so Backspace then takes off a letter shown',
  KIT,
  async ($, on) => {
    const { w, band } = await setUp($ as never, on as never, pair())
    await clickOn(band, EEVEE[0], w.clock)
    await choose(band, 'NICKNAME')
    for (const key of [...'abcdefghijklm']) await band.key({ key, in: 'menu' })
    expect(await menuText(band)).toContain('abcdefghijkl▏')
    await band.key({ key: 'backspace', in: 'menu' })
    expect(await menuText(band)).toContain('abcdefghijk▏')
  },
)

test('NICKNAME names it as /pokemon nickname does', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'NICKNAME')
  for (const key of ['S', 'p', 'a', 'r', 'k', 'y']) await band.key({ key, in: 'menu' })
  expect(await menuText(band)).toContain('Sparky')
  await band.key({ key: 'return', in: 'menu' })
  expect(last(w.toasts)).toBe('Eevee is now called Sparky.')
  expect(w.saveNow().party[1]?.nickname).toBe('Sparky')
})

test('a refused nickname keeps the field open with its text, and says why', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'NICKNAME')
  // The field's keys (x a letter) reach the client with its next drawing.
  await band.redraw()
  for (const key of ['b', 'o', 'x']) await band.key({ key, in: 'menu' })
  await band.key({ key: 'return', in: 'menu' })
  expect(last(w.toasts)).toBe('"box" is a command word. Pick another name.')
  expect(await menuText(band)).toContain('box▏')
  await band.key({ key: 'y', in: 'menu' })
  await band.key({ key: 'return', in: 'menu' })
  expect(last(w.toasts)).toBe('Eevee is now called boxy.')
  expect(await isMenuOpen(band)).toBe(false)
})

test(
  'typing a prompt into the open Bag closes the menu and puts it in the prompt; nothing is given',
  KIT,
  async ($, on) => {
    const box = { text: '' }
    on('prompt.fill', async (_$, e) => {
      box.text = e.mode === 'replace' ? e.text : box.text + e.text
      return { isFilled: true }
    })
    const saved = pair({ bag: { 'fire-stone': 1 } })
    const { w, band } = await setUp($ as never, on as never, saved)
    await clickOn(band, EEVEE[0], w.clock)
    await choose(band, 'ITEM')
    await band.redraw()
    // A key that reaches the client before it is gone follows the first one there.
    for (const key of ['/', 'p']) await band.key({ key, in: 'menu' })
    expect(box.text).toBe('/p')
    expect(await isMenuOpen(band)).toBe(false)
    expect(w.saveNow().bag?.['fire-stone']).toBe(1)
    expect(w.saveNow().party[1]?.species).toBe('eevee')
  },
)

// Claude Code delivers one post per frame: a later one replaces one not yet sent, so a letter and Enter in one frame
// arrive as the Enter alone, carrying the text typed before it.
test(
  'a letter and Enter in one frame on the Bag: the letter goes to the prompt and nothing is given',
  KIT,
  async ($, on) => {
    const box = { text: '' }
    on('prompt.fill', async (_$, e) => {
      box.text = e.mode === 'replace' ? e.text : box.text + e.text
      return { isFilled: true }
    })
    const { w, band } = await setUp($ as never, on as never, pair({ bag: { 'fire-stone': 1 } }))
    await clickOn(band, EEVEE[0], w.clock)
    await choose(band, 'ITEM')
    await band.post({ act: 'enter', typed: 'y', field: 'items' }, { in: 'menu' })
    expect(box.text).toBe('y')
    expect(await isMenuOpen(band)).toBe(false)
    expect(w.saveNow().bag?.['fire-stone']).toBe(1)
    expect(w.saveNow().party[1]?.species).toBe('eevee')
  },
)

test('the last letter and Enter in one frame in NICKNAME: the whole name is saved', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'NICKNAME')
  for (const typed of ['S', 'Sp', 'Spa', 'Spar', 'Spark', 'Sparky']) await band.post({ typed }, { in: 'menu' })
  await band.post({ act: 'enter', typed: 'Sparky2', field: 'name' }, { in: 'menu' })
  expect(w.saveNow().party[1]?.nickname).toBe('Sparky2')
})

test(
  "a key sent before the client saw the screen change carries the old field's text, which is ignored",
  KIT,
  async ($, on) => {
    const { w, band } = await setUp($ as never, on as never, pair())
    await clickOn(band, EEVEE[0], w.clock)
    await choose(band, 'NICKNAME')
    await band.post({ typed: 'Sparky' }, { in: 'menu' })
    await choose(band, 'CANCEL')
    await band.post({ act: 'down', typed: 'Sparky', field: 'name' }, { in: 'menu' })
    expect(await isMenuOpen(band)).toBe(true)
    expect(await menuText(band)).toContain('SUMMARY')
  },
)

test('SUMMARY shows the Pokédex number without waiting for the species list', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'SUMMARY')
  expect(await menuText(band)).toContain('#133 · Eevee · Normal')
})

test("SUMMARY names a nicknamed one's species", KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair({}, { nickname: 'Sparky' }))
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'SUMMARY')
  const text = await menuText(band)
  expect(text).toContain('SUMMARY SPARKY')
  expect(text).toContain('#133 · Eevee · Normal')
})

test('PET makes it happy and writes nothing', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  const before = JSON.stringify(w.saveNow())
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'PET')
  expect(last(w.toasts)).toBe('Eevee looks happy!')
  expect(JSON.stringify(w.saveNow())).toBe(before)
  expect(await isMenuOpen(band)).toBe(false)
})

test('a click on the Pokémon whose menu is open leaves the menu as it is', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, { ...emptySave(), party: [member('eevee')] })
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'SUMMARY')
  const at = find((await rowsOf(band, 'menu')).lines, EEVEE[0])
  await band.pointer({ type: 'down', x: at?.x ?? 0, y: at?.y ?? 0, button: 'left', in: 'menu' })
  expect(await menuText(band)).toContain('SUMMARY EEVEE')
})

test(
  'the open menu closes, naming who left, once this window learns another released its Pokémon',
  KIT,
  async ($, on) => {
    on('turn.complete', async () => ({ text: '' }))
    const { w, band } = await setUp($ as never, on as never, pair())
    await clickOn(band, EEVEE[0], w.clock)
    const s = w.saveNow()
    w.store.set('save', { ...s, party: s.party.slice(0, 1) })
    // An answer earns XP: the write reads the other window's save.
    await $.turn.complete({ reason: 'answer', answer: 'ok', durationMs: 1, turnId: 'm1' } as never)
    await w.clock.advance(100)
    await band.redraw()
    expect(await isMenuOpen(band)).toBe(false)
    expect(w.toasts).toContain('Eevee left the party, so the menu closed.')
  },
)

test('a slash command sent closes the menu, its own answer the only word on it', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  await clickOn(band, EEVEE[0], w.clock)
  expect(await cmd($ as never, 'pokemon', 'party')).toContain('Eevee')
  expect(await isMenuOpen(band)).toBe(false)
  await clickOn(band, EEVEE[0], w.clock)
  expect(await cmd($ as never, 'pokemon', 'deposit eevee')).toContain('went into the PC box')
  await band.redraw()
  expect(await isMenuOpen(band)).toBe(false)
  expect(w.toasts.filter(t => /left the party|No Pokémon/.test(t))).toEqual([])
})

test('a Pokémon another window released answers not found, and the menu closes', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  await clickOn(band, EEVEE[0], w.clock)
  await choose(band, 'MOVE TO PC')
  const s = w.saveNow()
  w.store.set('save', { ...s, party: s.party.slice(0, 1) })
  await choose(band, 'YES, MOVE IT')
  expect(last(w.toasts)).toBe('No Pokémon with that id in your party.')
  expect(await isMenuOpen(band)).toBe(false)
})

test('with a wild Pokémon out a click throws a ball and opens no menu', KIT, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  expect(await cmd($, 'pokemon-play', 'wild caterpie')).toMatch(/wanders by/)
  let isAimable = false
  for (let i = 0; i < 300 && !isAimable; i++) {
    await w.clock.advance(50)
    isAimable = (await keys(band)).includes('aim')
  }
  expect(isAimable).toBe(true)
  const at = find((await rowsOf(band, 'aim')).lines, EEVEE[0])
  await band.post({ x: at?.x ?? 0, y: at?.y ?? 0 }, { in: 'aim' })
  // A ball in flight: the band is pixel art until it lands.
  expect(await keys(band)).toEqual(['edge0', 'scene', 'edge1'])
})

test('a minute without input closes the menu, and the band sleeps WAKE_MS later', SLOW, async ($, on) => {
  const { w, band } = await setUp($ as never, on as never, pair())
  await clickOn(band, EEVEE[0], w.clock)
  for (let t = 0; t < MENU_IDLE_MS - 1000; t += 1000) await w.clock.advance(1000)
  expect(await isMenuOpen(band)).toBe(true)
  for (let t = 0; t < 2000 && (await isMenuOpen(band)); t += 250) await w.clock.advance(250)
  expect(await isMenuOpen(band)).toBe(false)
  expect(await keys(band)).toContain('aim')
  for (let t = 0; t < WAKE_MS + 250; t += 250) await w.clock.advance(250)
  expect(await keys(band)).toContain('scene')
})

test('a prompt sent closes the menu', KIT, async ($, on) => {
  on('prompt.submit', async (_$, e) => ({ text: e.text }))
  const { w, band } = await setUp($ as never, on as never, pair())
  await clickOn(band, EEVEE[0], w.clock)
  await $.prompt.submit({ text: 'hi' } as never)
  expect(await isMenuOpen(band)).toBe(false)
})

test(
  'a paste or an edit in the prompt closes the menu, so Enter sends the prompt and picks nothing',
  KIT,
  async ($, on) => {
    on('prompt.edit', async (_$, e) => ({ text: e.text + e.inputText, cursor: e.text.length + e.inputText.length }))
    const { w, band } = await setUp($ as never, on as never, pair())
    // The engine raises prompt.edit as the person edits; the test's `$` calls it the same way, untyped here.
    const prompt = ($ as unknown as { prompt: { edit: (e: PromptEditInput) => Promise<unknown> } }).prompt
    const edit = (inputText: string, text = '') =>
      prompt.edit({
        origin: { kind: 'composer' },
        text,
        cursor: text.length,
        start: text.length,
        end: text.length,
        inputText,
      })
    await clickOn(band, EEVEE[0], w.clock)
    await edit('a pasted line')
    await band.redraw()
    expect(await isMenuOpen(band)).toBe(false)
    // A bare cursor move edits nothing: the menu stays.
    await clickOn(band, EEVEE[0], w.clock)
    await edit('', 'hi')
    await band.redraw()
    expect(await isMenuOpen(band)).toBe(true)
  },
)

test('no wild visitor comes while a menu is open', SLOW, async ($, on) => {
  on('turn.start', async (_$, e) => ({ turnId: (e as { turnId: string }).turnId }))
  const { w, band } = await setUp($ as never, on as never, pair())
  const appeared = () => w.toasts.filter(t => /A wild .+ appeared!$/.test(t))
  // Claude at work keeps the party from dozing off, which would hold visitors back too.
  await $.turn.start({ text: 'hi', turnId: 'm1' } as never)
  await clickOn(band, EEVEE[0], w.clock)
  // Past the first visitor's time, the menu kept open by the pointer.
  for (let t = 0; t < 11 * 60_000; t += 30_000) {
    await band.post({ act: { hover: 0 } }, { in: 'menu' })
    await w.clock.advance(30_000)
  }
  expect(await isMenuOpen(band)).toBe(true)
  expect(appeared()).toEqual([])
  await choose(band, 'CANCEL')
  for (let i = 0; i < 40 && !appeared().length; i++) await w.clock.advance(250)
  expect(appeared()).toHaveLength(1)
})

test('an evolution screen that starts mid-turn closes the open menu', SLOW, async ($, on) => {
  answerTools(on)
  const charmander = member('charmander', { xp: xpForLevel(16) - 5, next: [lv('charmeleon', 16)] })
  const saved = { ...emptySave(), evolution: 'auto', party: [member('pikachu'), charmander] } as Save
  // Tall enough for the evolution screen, which needs 8 rows.
  const tall = [halves(...CHARMANDER), halves(...CHARMANDER)].join('\n')
  const sprites = { ...net().sprites, charmander: tall, charmeleon: tall }
  const w = await begin($ as never, on as never, saved, undefined, undefined, { ...net(), sprites })
  await cmd($, 'pokemon', 'party')
  const band = await mountAt($ as never)
  await clickOn(band, PIKA[0], w.clock)
  expect(await isMenuOpen(band)).toBe(true)
  await $.tool.call(bash('git commit -m x') as never)
  // The screen draws alone; the evolution is told once it has played, and the band comes back with no menu.
  for (let i = 0; i < 40 && (await keys(band)).includes('edge0'); i++) await w.clock.advance(100)
  expect(await keys(band)).toEqual(['scene'])
  const told = () => w.toasts.some(t => t.includes('evolved into Charmeleon'))
  for (let i = 0; i < 150 && !told(); i++) await w.clock.advance(100)
  expect(told()).toBe(true)
  expect(await isMenuOpen(band)).toBe(false)
})

test('a click on a dozing Pokémon wakes the party as any click does, and opens its menu', KIT, async ($, on) => {
  // Eevee alone: asleep nobody moves, so another dozing in front of it would hide it for good.
  const { w, band } = await setUp($ as never, on as never, { ...emptySave(), party: [member('eevee')] })
  expect(await cmd($, 'pokemon-play', 'sleep')).toBeDefined()
  await w.clock.advance(500)
  await wake(band)
  // Asleep, it is drawn dimmer.
  const DOZING = 0x008000
  const lines = async () => (await rowsOf(band, (await isMenuOpen(band)) ? 'menu' : 'aim')).lines
  const at = find(await lines(), DOZING)
  expect(at).not.toBeNull()
  expect(find(await lines(), EEVEE[0])).toBeNull()
  await band.post({ x: at?.x ?? 0, y: at?.y ?? 0 }, { in: 'aim' })
  await w.clock.advance(500)
  expect(await isMenuOpen(band)).toBe(true)
  expect(find(await lines(), EEVEE[0])).not.toBeNull()
})
