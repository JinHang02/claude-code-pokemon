import { expect, test } from 'claude-code/testing'

import { act, entries, MENU_IDLE_MS, openMenu, pages } from '../hooks/party-menu'
import type { Menu, MenuData } from '../hooks/party-menu'
import { member } from './world'

const boxed = (n: number) =>
  Array.from({ length: n }, (_, i) => member(i % 2 ? 'charmander' : 'chikorita', { id: `b${i}` }))
const data = (over: Partial<MenuData> = {}): MenuData => ({
  member: member('pikachu', { id: 'p1' }),
  level: 5,
  isLead: false,
  partySize: 3,
  box: boxed(2),
  bag: [],
  evolvesNow: [],
  canEvolve: true,
  isStopped: false,
  evolves: 'Evolves with a Thunder Stone',
  summary: [],
  ...over,
})
const at = (screen: Menu['screen'], over: Partial<Menu> = {}): Menu => ({ ...openMenu('p1', 0), screen, ...over })
const labels = (m: Menu, d: MenuData, narrow = false) => entries(m, d, narrow).map(e => e.label)

test('the command list is the ten choices, with the spec rules for when each shows', () => {
  expect(labels(openMenu('p1', 0), data())).toEqual([
    'SUMMARY',
    'ITEM',
    'PET',
    'EVOLVE',
    'LEAD',
    'SWAP W/ PC',
    'NICKNAME',
    'MOVE TO PC',
    'RELEASE',
    'CANCEL',
  ])
  const bare = labels(openMenu('p1', 0), data({ isLead: true, canEvolve: false, box: [], partySize: 1 }))
  expect(bare).toEqual(['SUMMARY', 'ITEM', 'PET', 'NICKNAME', 'CANCEL'])
  expect(
    entries(openMenu('p1', 0), data({ evolvesNow: ['raichu'] }), false).find(e => e.label === 'EVOLVE')?.tone,
  ).toBe('gold')
  expect(entries(openMenu('p1', 0), data(), false).find(e => e.label === 'EVOLVE')?.tone).toBeUndefined()
})

test('the item list starts with TAKE when holding, then the bag with counts and evolving stones', () => {
  const d = data({
    member: member('pikachu', { heldItem: 'oran-berry' }),
    bag: [
      ['thunder-stone', 'Thunder Stone', 2, 'Raichu'],
      ['potion', 'Potion', 1],
    ],
  })
  const list = entries(at('items'), d, false)
  expect(list.map(e => e.label)).toEqual(['TAKE oran-berry', 'Thunder Stone ×2', 'Potion ×1', 'CANCEL'])
  expect(list[1]!.tag).toBe('→ Raichu')
  expect(act(at('items', { sel: 1 }), 'enter', d, false, 1).run).toEqual({ kind: 'give', item: 'thunder-stone' })
  expect(act(at('items'), 'enter', d, false, 1)).toEqual({ menu: null, run: { kind: 'take' } })
})

test('14 boxed make 3 pages of 6 + CANCEL, pages wrap and reset the cursor; narrow Bag pages of 4', () => {
  const d = data({ box: boxed(14) })
  const m = at('swap', { sel: 3 })
  expect(pages(m, d, false)).toBe(3)
  expect(entries(m, d, false)).toHaveLength(7)
  expect(entries(at('swap', { page: 2 }), d, false)).toHaveLength(3)
  expect(act(at('swap', { page: 2, sel: 1 }), 'next', d, false, 1).menu).toMatchObject({ page: 0, sel: 0 })
  expect(act(at('swap'), 'prev', d, false, 1).menu).toMatchObject({ page: 2, sel: 0 })
  const bag = data({ bag: Array.from({ length: 9 }, (_, i): [string, string, number] => [`i${i}`, `Item${i}`, 1]) })
  expect(pages(at('items'), bag, true)).toBe(3)
  expect(entries(at('items'), bag, true)).toHaveLength(5)
  expect(pages(at('items'), bag, false)).toBe(2)
})

test('a swap pick runs the swap for that boxed Pokémon on the page', () => {
  const d = data({ box: boxed(14) })
  expect(act(at('swap', { page: 1 }), { pick: 2 }, d, false, 1)).toEqual({
    menu: null,
    run: { kind: 'swap', boxId: 'b8' },
  })
})

test('typing in the swap list keeps names that start with it and resets the page', () => {
  const d = data({ box: boxed(14) })
  const m = act(at('swap', { page: 2, sel: 2 }), { typed: 'ch' }, d, false, 1).menu!
  expect(m).toMatchObject({ typed: 'ch', page: 0, sel: 0 })
  expect(pages(m, d, false)).toBe(3)
  const some = act(at('swap'), { typed: 'chi' }, d, false, 1).menu!
  expect(labels(some, d)).toHaveLength(7)
  expect(labels(some, d)[0]).toContain('Chikorita')
  expect(labels(act(at('swap'), { typed: 'charm' }, d, false, 1).menu!, d)).toHaveLength(7)
  expect(labels(act(at('swap'), { typed: 'zz' }, d, false, 1).menu!, d)).toEqual(['CANCEL'])
})

test('back from a screen, by x, CANCEL, NO or Enter on SUMMARY, puts the cursor on the choice that opened it', () => {
  const d = data()
  const open = (sel: number) => act(at('cmd', { sel }), 'enter', d, false, 1).menu!
  expect(act(open(7), 'close', d, false, 1).menu).toMatchObject({ screen: 'cmd', sel: 7 })
  expect(act(open(8), 'enter', d, false, 1).menu).toMatchObject({ screen: 'cmd', sel: 8 })
  expect(act(open(0), 'enter', d, false, 1).menu).toMatchObject({ screen: 'cmd', sel: 0 })
  const evolve = act(at('cmd'), { pick: 3 }, d, false, 1).menu!
  expect(act({ ...evolve, sel: 1 }, 'enter', d, false, 1).menu).toMatchObject({ screen: 'cmd', sel: 3 })
})

test('close goes back one screen, then closes; the idle limit closes too', () => {
  const d = data()
  expect(act(at('swap', { typed: 'c' }), 'close', d, false, 1).menu).toMatchObject({ screen: 'cmd', typed: '', sel: 0 })
  expect(act(openMenu('p1', 0), 'close', d, false, 1).menu).toBeNull()
  expect(act(openMenu('p1', 0), 'down', d, false, MENU_IDLE_MS + 1).menu).toBeNull()
  expect(act(openMenu('p1', 0), 'down', d, false, MENU_IDLE_MS).menu).toMatchObject({ sel: 1, at: MENU_IDLE_MS })
})

test('arrows wrap in a list, step by column in a grid, and left/right turn the page in a one-column list', () => {
  const d = data()
  expect(act(openMenu('p1', 0), 'up', d, false, 1).menu?.sel).toBe(9)
  expect(act(openMenu('p1', 0), 'right', d, false, 1).menu?.sel).toBe(5)
  expect(act(at('cmd', { sel: 5 }), 'left', d, false, 1).menu?.sel).toBe(0)
  expect(act(at('cmd', { sel: 3 }), 'right', d, true, 1).menu?.sel).toBe(7)
  expect(act(at('swap'), 'right', data({ box: boxed(14) }), false, 1).menu).toMatchObject({ page: 1, sel: 0 })
  expect(act(at('cmd'), { hover: 4 }, d, false, 1).menu?.sel).toBe(4)
  expect(act(at('cmd'), { hover: 99 }, d, false, 1).menu?.sel).toBe(0)
})

test('the command list runs or opens a screen; every run closes the menu', () => {
  const d = data()
  const pick = (i: number) => act(openMenu('p1', 0), { pick: i }, d, false, 1)
  expect(pick(0).menu?.screen).toBe('summary')
  expect(pick(1).menu?.screen).toBe('items')
  expect(pick(2)).toEqual({ menu: null, run: { kind: 'pet' } })
  expect(pick(3).menu?.screen).toBe('evolve')
  expect(pick(4)).toEqual({ menu: null, run: { kind: 'lead' } })
  expect(pick(5).menu?.screen).toBe('swap')
  expect(pick(6).menu?.screen).toBe('name')
  expect(pick(7).menu?.screen).toBe('deposit')
  expect(pick(8).menu?.screen).toBe('release')
  expect(pick(9).menu).toBeNull()
  expect(act(at('summary'), 'enter', d, false, 1).menu?.screen).toBe('cmd')
})

test('the evolve screen: evolve now, the Everstone toggle, cancel', () => {
  const d = data({ evolvesNow: ['raichu', 'raichu-alola'] })
  expect(labels(at('evolve'), d)).toEqual([
    'EVOLVE INTO RAICHU NOW',
    'EVOLVE INTO RAICHU-ALOLA NOW',
    'STOP EVOLVING',
    'CANCEL',
  ])
  expect(act(at('evolve', { sel: 1 }), 'enter', d, false, 1).run).toEqual({ kind: 'evolve', into: 'raichu-alola' })
  expect(labels(at('evolve'), data({ isStopped: true }))).toEqual(['LET IT EVOLVE AGAIN', 'CANCEL'])
  expect(act(at('evolve', { sel: 0 }), 'enter', data({ isStopped: true }), false, 1).run).toEqual({ kind: 'everstone' })
  expect(act(at('evolve', { sel: 1 }), 'enter', data({ isStopped: true }), false, 1).menu?.screen).toBe('cmd')
})

test('deposit and release start on NO; YES runs it', () => {
  const d = data()
  for (const [screen, kind] of [
    ['deposit', 'deposit'],
    ['release', 'release'],
  ] as const) {
    const m = at(screen)
    expect(labels(m, d)).toEqual(['NO', screen === 'deposit' ? 'YES, MOVE IT' : 'YES'])
    expect(act(m, 'enter', d, false, 1).menu?.screen).toBe('cmd')
    expect(act({ ...m, sel: 1 }, 'enter', d, false, 1)).toEqual({ menu: null, run: { kind } })
  }
  expect(entries(at('release'), d, false)[1]!.tone).toBe('red')
  expect(entries(at('deposit'), d, false)[1]!.tone).toBe('blue')
})

test('the name screen: letters (x too) fill the field up to 12, Enter saves, CANCEL or Backspace on empty goes back', () => {
  const d = data()
  const m = act(at('name'), { typed: 'x' }, d, false, 1).menu!
  expect(m).toMatchObject({ screen: 'name', typed: 'x' })
  expect(act(m, { typed: 'abcdefghijklmnop' }, d, false, 1).menu?.typed).toBe('abcdefghijkl')
  // SAVE keeps the field open: a refused name stays there to fix; a saved one closes it (register.tsx).
  expect(act(act(m, { typed: 'xy' }, d, false, 1).menu!, 'enter', d, false, 1)).toMatchObject({
    menu: { screen: 'name', typed: 'xy' },
    run: { kind: 'nickname', name: 'xy' },
  })
  expect(act(at('name'), 'enter', d, false, 1).run).toEqual({ kind: 'nickname', name: '' })
  expect(act(at('name'), { typed: '' }, d, false, 1).menu?.screen).toBe('cmd')
  expect(act(m, { typed: '' }, d, false, 1).menu).toMatchObject({ screen: 'name', typed: '' })
  const cancel = act(at('name'), 'down', d, false, 1).menu!
  expect(act(cancel, 'enter', d, false, 1).menu?.screen).toBe('cmd')
})

test('opening the name screen shows the current nickname, and typed text resets on any screen change', () => {
  const d = data({ member: member('pikachu', { nickname: 'Sparky' }) })
  const m = act(at('cmd', { sel: 6 }), 'enter', d, false, 1).menu!
  expect(m).toMatchObject({ screen: 'name', typed: 'Sparky' })
  expect(act(m, 'close', d, false, 1).menu?.typed).toBe('')
})

test('typing on the name screen moves the cursor back to SAVE, so Enter after typing saves', () => {
  const d = data()
  const onCancel = act(at('name'), 'down', d, false, 1).menu!
  const typed = act(onCancel, { typed: 'Zap' }, d, false, 1).menu!
  expect(typed.sel).toBe(0)
  expect(act(typed, 'enter', d, false, 1).run).toEqual({ kind: 'nickname', name: 'Zap' })
})

test('typing on a screen with no text field closes the menu and hands the text to the prompt', () => {
  const d = data()
  for (const screen of ['cmd', 'summary', 'items', 'evolve', 'deposit', 'release'] as const) {
    expect(act(at(screen), { typed: '/p' }, d, false, 1), screen).toEqual({
      menu: null,
      run: { kind: 'prompt', text: '/p' },
    })
    // Backspace there types nothing: the menu stays.
    expect(act(at(screen), { typed: '' }, d, false, 1).menu?.screen, screen).toBe(screen)
  }
  expect(act(at('name'), { typed: 'p' }, d, false, 1).menu).toMatchObject({ screen: 'name', typed: 'p' })
  expect(act(at('swap'), { typed: 'p' }, d, false, 1).menu).toMatchObject({ screen: 'swap', typed: 'p' })
})

test('Backspace on an empty swap filter goes back, as on the name screen', () => {
  const d = data()
  expect(act(at('swap'), { typed: '' }, d, false, 1).menu?.screen).toBe('cmd')
  expect(act(at('swap', { typed: 'c' }), { typed: '' }, d, false, 1).menu).toMatchObject({ screen: 'swap', typed: '' })
})

test('item labels name the item, not its id', () => {
  const d = data({
    member: member('pikachu', { heldItem: 'kings-rock' }),
    box: [member('eevee', { heldItem: 'thunder-stone' })],
  })
  expect(labels(at('items'), d)[0]).toBe("TAKE King's Rock")
  expect(labels(at('swap'), d)[0]).toMatch(/· Thunder Stone$/)
})
