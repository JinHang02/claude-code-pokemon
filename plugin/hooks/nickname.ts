// A Pokémon's nickname: what the rules allow, and why one is refused.
import { POKEMON } from './commands'
import { itemById } from './items'
import { slug } from './lookup'
import type { Member, Save } from './save'

export const NICK_MAX = 12

// Words a query reads before any name (`id <id>`, `shiny`, `lv 30`) and the help words, so a nickname never hides one.
const QUERY_WORDS = ['id', 'shiny', 'help', '-h', '--help']
const SUBCOMMANDS = new Set([...POKEMON.map(s => s.word), ...QUERY_WORDS])
const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')

// Why `name` can't be `target`'s nickname, or null when it can; an empty name clears it. `species`: every species name.
export function nicknameError(s: Save, target: Member, name: string, species: string[]): string | null {
  if (!name) return null
  if (name.length > NICK_MAX) return `A nickname is at most ${NICK_MAX} characters.`
  // No hyphen or space: a lookup splits on them, so a name must read back as the one word it is.
  if (!/^[A-Za-z0-9'.]+$/.test(name)) return "A nickname is one word: letters and digits, with ' or . if you like."
  if (!/[A-Za-z]/.test(name)) return 'A nickname needs a letter.'
  const key = name.toLowerCase()
  if (SUBCOMMANDS.has(key) || /^(?:lv|level)\.?\d*$/.test(key)) return `"${name}" is a command word. Pick another name.`
  if (itemById(slug(name))) return `"${name}" is an item name.`
  if (species.some(n => plain(n) === plain(name))) return `"${name}" is a species name.`
  const taken = [...s.party, ...(s.box ?? [])].some(
    m => m.id !== target.id && m.nickname && plain(m.nickname) === plain(name),
  )
  return taken ? `Another of your Pokémon is already called ${name}.` : null
}
