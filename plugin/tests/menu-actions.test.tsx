// The party menu runs the typed commands aimed at one member by id, and swaps one with the PC box in a step.
import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { memberQuery } from '../hooks/members'
import { swapMember } from '../hooks/register'
import { emptySave, MAX_BOX, xpForLevel } from '../hooks/save'
import type { Save } from '../hooks/save'
import { answerTools, begin, cmd, KIT, member } from './world'

// An engine over a plain map, for the exported actions: the store works, the clock reads zero, the rest does nothing.
const engineOver = (store: Map<string, unknown>) => {
  const part = (known: object) =>
    new Proxy(known, { get: (t, k) => (k in t ? t[k as keyof typeof t] : async () => undefined) })
  return new Proxy(
    {
      store: part({
        keys: async () => [],
        get: async (k: string) => store.get(k),
        set: async (k: string, v: unknown) => void store.set(k, v),
      }),
      state: part({
        get: async () => ({ value: undefined, version: 0 }),
        set: async () => ({ isSet: true, version: 1 }),
      }),
      clock: part({ now: async () => 0 }),
    },
    { get: (t, k) => (k in t ? t[k as keyof typeof t] : part({})) },
  ) as unknown as EngineInterface
}

const twins = () => {
  const [a, b] = [member('eevee'), member('eevee')]
  return { a, b, s: { ...emptySave(), party: [member('pikachu'), a, b] } as Save }
}

test('deposit, release and lead by id act on that twin only', KIT, async ($, on) => {
  const { a, b, s } = twins()
  const w = await begin($, on, s)
  expect(await cmd($, 'pokemon', `deposit ${memberQuery(b)}`)).toBe('Eevee (Lv 1) went into the PC box.')
  expect(w.saveNow().party.map(m => m.id)).toEqual([s.party[0]?.id, a.id])
  expect(w.saveNow().box?.map(m => m.id)).toEqual([b.id])
  expect(await cmd($, 'pokemon', `release ${memberQuery(b)}`)).toContain('Eevee')
  expect(w.saveNow().box ?? []).toEqual([])
  await cmd($, 'pokemon', memberQuery(a))
  expect(w.saveNow().party[0]?.id).toBe(a.id)
})

test('everstone, give and take by id act on that twin only', KIT, async ($, on) => {
  const { b, s } = twins()
  const w = await begin($, on, { ...s, bag: { 'oran-berry': 1 } } as Save)
  await cmd($, 'pokemon', `everstone ${memberQuery(b)}`)
  expect(w.saveNow().party.map(m => m.heldItem)).toEqual([undefined, undefined, 'everstone'])
  await cmd($, 'pokemon', `take ${memberQuery(b)}`)
  expect(w.saveNow().party[2]?.heldItem).toBeUndefined()
  expect(await cmd($, 'pokemon', `give everstone ${memberQuery(b)}`)).toContain('Eevee')
  expect(w.saveNow().party.map(m => m.heldItem)).toEqual([undefined, undefined, 'everstone'])
})

test('evolve by id evolves that twin only', KIT, async ($, on) => {
  answerTools(on)
  const [a, b] = [member('charmander', { xp: xpForLevel(16) }), member('charmander', { xp: xpForLevel(16) })]
  const w = await begin($, on, { ...emptySave(), evolution: 'manual', party: [a, b] })
  expect(await cmd($, 'pokemon', `evolve ${memberQuery(b)}`)).toBe('Charmander evolved into Charmeleon!')
  expect(w.saveNow().party.map(m => m.species)).toEqual(['charmander', 'charmeleon'])
})

test('an id that is gone says so', KIT, async ($, on) => {
  await begin($, on, twins().s)
  expect(await cmd($, 'pokemon', 'deposit id zzzzzzzz')).toContain('No Pokémon with that id in your party.')
})

test('swap keeps the slot, lead included, even with a full box', KIT, async ($, on) => {
  const [lead, other, boxed] = [member('pikachu'), member('eevee'), member('mew')]
  const full = Array.from({ length: MAX_BOX - 1 }, () => member('rattata'))
  const w = await begin($, on, { ...emptySave(), party: [lead, other], box: [boxed, ...full] } as Save)
  expect(await swapMember(engineOver(w.store), lead.id, boxed.id)).toBe(
    'Pikachu went to the PC box, and Mew joined the party!',
  )
  expect(w.saveNow().party.map(m => m.id)).toEqual([boxed.id, other.id])
  expect(w.saveNow().box?.map(m => m.id)).toContain(lead.id)
  expect(w.saveNow().box).toHaveLength(MAX_BOX)
})

test('swap with a box member gone changes nothing', KIT, async ($, on) => {
  const s = twins().s
  const w = await begin($, on, s)
  expect(await swapMember(engineOver(w.store), s.party[0]?.id ?? '', 'zzzzzzzz')).toBe(
    'That Pokémon is no longer there.',
  )
  expect(w.saveNow().party).toEqual(s.party)
  expect(w.saveNow().box ?? []).toEqual([])
})

test('swap while resting changes nothing', KIT, async ($, on) => {
  const [lead, boxed] = [member('pikachu'), member('mew')]
  const w = await begin($, on, { ...emptySave(), isOff: true, party: [lead], box: [boxed] } as Save)
  expect(await swapMember(engineOver(w.store), lead.id, boxed.id)).toBe(
    'Your Pokémon are resting. /pokemon on brings them back.',
  )
  expect(w.saveNow().party.map(m => m.id)).toEqual([lead.id])
  expect(w.saveNow().box?.map(m => m.id)).toEqual([boxed.id])
})

test('an id that reads as a level still names its member', KIT, async ($, on) => {
  const odd = member('eevee', { id: 'lv123456' })
  const w = await begin($, on, { ...emptySave(), party: [member('pikachu'), odd] } as Save)
  await cmd($, 'pokemon', `deposit ${memberQuery(odd)}`)
  expect(w.saveNow().box?.map(m => m.id)).toEqual(['lv123456'])
})
