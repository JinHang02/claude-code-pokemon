// A nickname: its rules, where it shows, and how commands find it.
import { expect, test } from 'claude-code/testing'

import { isNicknamed } from '../hooks/members'
import { nicknameError } from '../hooks/nickname'
import { setNickname, swapMember } from '../hooks/register'
import { emptySave, xpForLevel } from '../hooks/save'
import type { Save } from '../hooks/save'
import { answerTools, begin, cmd, engineOver, KIT, member } from './world'

test('with the species list not loaded, a nickname is refused until it is', KIT, async () => {
  const store = new Map<string, unknown>()
  expect(await setNickname(engineOver(store), 'x', 'Bolt')).toBe(
    'Pokémon names are still loading. Try again in a moment.',
  )
})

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
    expect(await cmd($, 'pokemon', 'evolve sparky')).toBe('Sparky evolved into Charmeleon!')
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
  expect(nicknameError(w.saveNow(), a, 'a b', [])).toContain('one word')
  expect(await nick('eevee pikachu')).toBe('"pikachu" is a species name.')
  expect(await nick('eevee box')).toBe('"box" is a command word. Pick another name.')
  expect(await nick('eevee id')).toBe('"id" is a command word. Pick another name.')
  expect(await nick('eevee TAKEN')).toBe('Another of your Pokémon is already called TAKEN.')
  expect(w.saveNow().party[0]?.nickname).toBeUndefined()
  expect(await nick('eevee Bolt')).toBe('Eevee is now called Bolt.')
  expect(w.saveNow().party[0]?.nickname).toBe('Bolt')
  // A last word that names no one by itself is a name, refused, never a clear.
  expect(await nick('bolt .')).toBe('A nickname needs a letter.')
  expect(await nick('bolt')).toBe('Eevee has no nickname now.')
  expect(w.saveNow().party[0]?.nickname).toBeUndefined()
})

test(
  '/pokemon nickname on a shiny one with shiny last refuses the word, and keeps the nickname',
  KIT,
  async ($, on) => {
    const w = await begin($, on, {
      ...emptySave(),
      party: [member('eevee', { isShiny: true, nickname: 'Bolt' })],
    } as Save)
    expect(await cmd($, 'pokemon', 'nickname bolt shiny')).toBe('"shiny" is a command word. Pick another name.')
    expect(w.saveNow().party[0]?.nickname).toBe('Bolt')
  },
)

test('a nickname is one lookup word, so a command reads it back as that one', KIT, async ($, on) => {
  const a = member('eevee')
  const w = await begin($, on, { ...emptySave(), party: [a] } as Save)
  for (const bad of ['Id-Card', 'Shiny-Bolt', 'Eevee-2', '-'])
    expect(nicknameError(w.saveNow(), a, bad, ['eevee'])).toBe(
      "A nickname is one word: letters and digits, with ' or . if you like.",
    )
})

test('an old save with no nicknames loads and reads unchanged', KIT, async ($, on) => {
  const w = await begin($, on, { ...emptySave(), party: [member('pikachu')] } as Save)
  expect(await cmd($, 'pokemon', 'party')).toContain('Pikachu')
  expect(await cmd($, 'pokemon', 'party')).not.toContain('(Pikachu)')
  expect(w.saveNow().party[0]).not.toHaveProperty('nickname')
})

test('a nickname needs a letter, and cannot spell another name once punctuation is dropped', KIT, async ($, on) => {
  const [a, b] = [member('eevee'), member('pikachu')]
  const w = await begin($, on, { ...emptySave(), party: [a, b] } as Save)
  const nick = (who: string, name: string) => cmd($, 'pokemon', `nickname ${who} ${name}`)
  for (const bad of ['.', "'", '2', 'Protector'])
    expect(nicknameError(w.saveNow(), a, bad, ['eevee'])).toMatch(/needs a letter|item name/)
  expect(await nick('eevee', 'A.B')).toBe('Eevee is now called A.B.')
  expect(await nick('pikachu', 'AB')).toBe('Another of your Pokémon is already called AB.')
  expect(isNicknamed({ ...a, nickname: '.' }, [])).toBe(false)
})
