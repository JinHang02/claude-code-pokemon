// Wake on hover: in fullscreen the band is its pixel art between two one-row text strips that only listen for the
// pointer; a pointer on a strip turns the whole band into clickable text, which goes back to pixel art WAKE_MS after the
// last band event. A wild Pokémon that can be aimed at keeps today's click layer.
import { expect, test } from 'claude-code/testing'

import { emptySave } from '../hooks/save'
import { isAwake, WAKE_MS } from '../hooks/wake'
import { begin, cmd, KIT, member } from './world'

type Node = { type?: string; props?: Record<string, unknown> & { key?: string } }
type Band = {
  pointer: (e: { type: 'down'; x: number; y: number; button: 'left'; in?: string }) => Promise<void>
  post: (data: unknown, scope?: { in?: string }) => Promise<void>
  drawn: () => Promise<unknown>
  redraw: () => Promise<void>
}
const player = () => ({ ...emptySave(), party: [member('pikachu')] })

const mountAt = ($: { ui: { mount: (t: never) => Promise<unknown> } }, isFullscreen: boolean) =>
  $.ui.mount({
    plugin: 'pokemon',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isWorking: false, maxRows: 30, bodyColumns: 80 },
    viewport: { columns: 80, rows: 40, isFullscreen },
  } as never) as Promise<Band>

// The band's Clients and Rasters as drawn afresh, in order.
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
// The band's rows: what its layers in flow take (the pills sit over the picture).
const height = async (band: Band) =>
  (await layers(band))
    .filter(n => !['region', 'shop'].includes(n.props?.key ?? ''))
    .reduce((sum, n) => sum + Number(n.props?.height ?? n.props?.rows), 0)

test('the band is awake while a menu is open or within WAKE_MS of its last event', () => {
  expect(isAwake(1000, 1000 + WAKE_MS - 1, false)).toBe(true)
  expect(isAwake(1000, 1000 + WAKE_MS, false)).toBe(false)
  expect(isAwake(0, 1e9, true)).toBe(true)
})

test('a fullscreen band asleep is the scene Raster between two one-row text strips', KIT, async ($, on) => {
  await begin($, on, player())
  await cmd($, 'pokemon', 'party')
  const today = (await layers(await mountAt($, false))).find(n => n.props?.key === 'scene')
  const drawn = await layers(await mountAt($, true))
  expect(drawn.map(n => n.props?.key)).toEqual(['edge0', 'scene', 'edge1', 'region', 'shop'])
  expect(drawn.filter(n => /^edge/.test(n.props?.key ?? '')).map(n => n.props?.height)).toEqual([1, 1])
  expect(drawn[1]?.props?.rows).toBe(today?.props?.rows)
})

test(
  'both strips are blank, so no edge row of the scene is repeated (a second sky layer, a stretched sun or feet)',
  KIT,
  async ($, on) => {
    await begin($, on, player())
    await cmd($, 'pokemon', 'party')
    const strips = (await layers(await mountAt($, true))).filter(n => /^edge/.test(n.props?.key ?? ''))
    expect(strips).toHaveLength(2)
    for (const strip of strips) {
      const runs = (strip.props?.props as { lines: [string, string, string][][] }).lines.flat()
      expect(
        runs.every(([text, fg, bg]) => text.trim() === '' && !fg && !bg),
        strip.props?.key,
      ).toBe(true)
    }
  },
)

test(
  'a pointer move on a strip wakes the whole band as text, and it sleeps WAKE_MS after the last band event',
  KIT,
  async ($, on) => {
    const w = await begin($, on, player())
    await cmd($, 'pokemon', 'party')
    const band = await mountAt($, true)
    await band.post({ move: { x: 10, y: 0 } }, { in: 'edge0' })
    expect(await keys(band)).toEqual(['edge0', 'aim', 'edge1', 'region', 'shop'])
    await w.clock.advance(WAKE_MS - 1)
    expect(await keys(band)).toContain('aim')
    await w.clock.advance(2)
    expect(await keys(band)).toEqual(['edge0', 'scene', 'edge1', 'region', 'shop'])
  },
)

test('a pointer move or a click on the awake band keeps it awake', KIT, async ($, on) => {
  const w = await begin($, on, player())
  await cmd($, 'pokemon', 'party')
  const band = await mountAt($, true)
  await band.post({ move: { x: 10, y: 0 } }, { in: 'edge1' })
  expect(await keys(band)).toContain('aim')
  await w.clock.advance(WAKE_MS - 500)
  await band.post({ move: { x: 4, y: 2 } }, { in: 'aim' })
  await w.clock.advance(WAKE_MS - 500)
  expect(await keys(band)).toContain('aim')
  await band.post({ x: 3, y: 1 }, { in: 'aim' })
  await w.clock.advance(WAKE_MS - 1)
  expect(await keys(band)).toContain('aim')
  await w.clock.advance(2)
  expect(await keys(band)).toContain('scene')
})

test(
  'awake, the pills are drawn over the text band at its top corners, and the wallet still opens the Mart',
  KIT,
  async ($, on) => {
    await begin($, on, player())
    await cmd($, 'pokemon', 'party')
    const band = await mountAt($, true)
    await band.post({ move: { x: 10, y: 0 } }, { in: 'edge0' })
    await band.redraw()
    // Drawn after the text band and laid over it, the pills are what a click on their cells reaches.
    const tree = JSON.stringify(await band.drawn())
    expect(tree.indexOf('"key":"aim"')).toBeLessThan(tree.indexOf('"key":"region"'))
    expect(tree).toMatch(/"position":"absolute","top":1,"left":0[^]*"key":"region"/)
    expect(tree).toMatch(/"position":"absolute","top":1,"right":0[^]*"key":"shop"/)
    await band.pointer({ type: 'down', x: 3, y: 0, button: 'left', in: 'shop' })
    expect(await keys(band)).toEqual(['mart'])
  },
)

test(
  "in fullscreen the Mart takes the strips' rows too: the band keeps its height as it opens and closes",
  KIT,
  async ($, on) => {
    await begin($, on, player())
    await cmd($, 'pokemon', 'party')
    const band = await mountAt($, true)
    const closed = await height(band)
    await band.pointer({ type: 'down', x: 3, y: 0, button: 'left', in: 'shop' })
    expect(await keys(band)).toEqual(['mart'])
    expect(await height(band)).toBe(closed)
    await band.post({ act: 'close' }, { in: 'mart' })
    expect(await keys(band)).toEqual(['edge0', 'scene', 'edge1', 'region', 'shop'])
    expect(await height(band)).toBe(closed)
  },
)

test("in fullscreen an evolution screen takes the strips' rows too", KIT, async ($, on) => {
  // 12 rows of pixels make a band of 9 rows, room for the screen.
  const art = Array.from({ length: 12 }, () => '\x1b[38;2;1;2;3m\x1b[48;2;1;2;3m▀\x1b[0m'.repeat(12)).join('\n')
  const w = await begin($, on, player(), art)
  await cmd($, 'pokemon', 'party')
  const band = await mountAt($, true)
  const closed = await height(band)
  expect(await cmd($, 'pokemon-play', 'evolve')).toMatch(/^Previewing/)
  await w.clock.advance(800)
  expect(await keys(band)).toEqual(['scene'])
  expect(await height(band)).toBe(closed)
})

test("outside fullscreen the band is today's Raster with no strips", KIT, async ($, on) => {
  await begin($, on, player())
  await cmd($, 'pokemon', 'party')
  expect(await keys(await mountAt($, false))).toEqual(['scene', 'region', 'shop'])
})

test("a wild Pokémon out keeps today's aim path at its own rate, four times the hover rate", KIT, async ($, on) => {
  const w = await begin($, on, player())
  await cmd($, 'pokemon', 'party')
  const band = await mountAt($, true)
  // Redraws asked for in `ms` of clock, 50 at a time.
  const redraws = async (ms: number) => {
    const from = w.band.invalidated
    for (let t = 0; t < ms; t += 50) await w.clock.advance(50)
    return w.band.invalidated - from
  }
  // Awake for hover only, kept awake through the count.
  let hover = 0
  for (let i = 0; i < 8; i++) {
    await band.post({ move: { x: 10, y: 0 } }, { in: 'edge0' })
    hover += await redraws(500)
  }
  expect(await cmd($, 'pokemon-play', 'wild caterpie')).toMatch(/wanders by/)
  let isAiming = false
  for (let i = 0; i < 300 && !isAiming; i++) {
    await w.clock.advance(50)
    isAiming = (await keys(band)).includes('aim')
  }
  expect(isAiming).toBe(true)
  // Hovering costs Claude Code a text layout per frame: 2.5 a second at most, a click's wake redraw aside.
  expect(hover).toBeLessThanOrEqual(4 * 2.5 + 1)
  const aim = await redraws(4000)
  // A calm party draws no faster than HOVER_EVERY anyway, so the hover count alone can't tell the two rates apart.
  expect(aim).toBeGreaterThan(1.75 * hover)
})
