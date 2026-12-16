// A nickname: its rules, where it shows, and how commands find it.
import { expect, test } from 'claude-code/testing'

import { setNickname, swapMember } from '../hooks/register'
import { emptySave, xpForLevel } from '../hooks/save'
import type { Save } from '../hooks/save'
import { answerTools, begin, cmd, engineOver, KIT, member } from './world'

test(
  'a nickname shows in /pokemon party as Sparky (Pikachu) and survives evolving, deposit and swap',
  KIT,
  async ($, on) => {
    answerTools(on)
    const sparky = member('charmander', { nickname: 'Sparky', xp: xpForLevel(16) })
    const boxed = member('mew')
    const w = await begin($, on, {
      ...emptySave(),
      evolution: 'manual',
      party: [member('pikachu'), sparky],
      box: [boxed],
    } as Save)
    expect(await cmd($, 'pokemon', 'party')).toContain('Sparky (Charmander)')
    expect(await cmd($, 'pokemon', 'evolve sparky')).toBe('Charmander evolved into Charmeleon!')
    expect(await cmd($, 'pokemon', 'party')).toContain('Sparky (Charmeleon)')
    expect(await cmd($, 'pokemon', 'deposit sparky')).toBe('Sparky (Lv 16) went into the PC box.')
    expect(await cmd($, 'pokemon', 'box')).toContain('Sparky (Charmeleon)')
    expect(await swapMember(engineOver(w.store), w.saveNow().party[0]?.id ?? '', sparky.id)).toContain('Sparky joined')
    expect(w.saveNow().party[0]?.nickname).toBe('Sparky')
  },
)

test('/pokemon sparky leads the nicknamed one, and its species name still finds it', KIT, async ($, on) => {
  const [a, sparky] = [member('eevee'), member('pikachu', { nickname: 'Sparky' })]
  const w = await begin($, on, { ...emptySave(), party: [a, sparky] } as Save)
  await cmd($, 'pokemon', 'sparky')
  expect(w.saveNow().party[0]?.id).toBe(sparky.id)
  await cmd($, 'pokemon', 'eevee')
  await cmd($, 'pokemon', 'pikachu')
  expect(w.saveNow().party.map(m => m.id)).toEqual([sparky.id, a.id])
})

test('/pokemon nickname sets, refuses with a reason, and clears', KIT, async ($, on) => {
  const [a, b] = [member('eevee'), member('pikachu', { nickname: 'Taken' })]
  const w = await begin($, on, { ...emptySave(), party: [a, b] } as Save)
  const nick = (args: string) => cmd($, 'pokemon', `nickname ${args}`)
  expect(await nick('eevee Abcdefghijklm')).toBe('A nickname is at most 12 characters.')
  expect(await setNickname(engineOver(w.store), a.id, 'a b')).toContain('no spaces')
  expect(await nick('eevee pikachu')).toBe('"pikachu" is a species name.')
  expect(await nick('eevee box')).toBe('"box" is a word /pokemon reads itself.')
  expect(await nick('eevee id')).toBe('"id" is a word /pokemon reads itself.')
  expect(await nick('eevee TAKEN')).toBe('Another of your Pokémon is already called TAKEN.')
  expect(w.saveNow().party[0]?.nickname).toBeUndefined()
  expect(await nick('eevee Bolt')).toBe('Eevee is now called Bolt.')
  expect(w.saveNow().party[0]?.nickname).toBe('Bolt')
  expect(await nick('bolt')).toBe('Eevee has no nickname now.')
  expect(w.saveNow().party[0]?.nickname).toBeUndefined()
})

test('an old save with no nicknames loads and reads unchanged', KIT, async ($, on) => {
  const w = await begin($, on, { ...emptySave(), party: [member('pikachu')] } as Save)
  expect(await cmd($, 'pokemon', 'party')).toContain('Pikachu')
  expect(await cmd($, 'pokemon', 'party')).not.toContain('(Pikachu)')
  expect(w.saveNow().party[0]).not.toHaveProperty('nickname')
})
