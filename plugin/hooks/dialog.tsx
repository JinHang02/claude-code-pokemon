// The band dialog's client module: KEYS, and Dialog (the default export).
import type { ClientModule } from 'claude-code'

import type { DialogAct, DialogHit, DialogProps } from './dialogs'
import type { MenuAct } from './party-menu'
import { isShifted, typedBy } from './typing'

export const KEYS: Record<string, DialogAct> = {
  left: 'left',
  right: 'right',
  return: 'enter',
  n: 'no',
  x: 'close',
}

const hitAt = (p: Props, x: number, y: number): DialogHit<Act> | undefined =>
  p.hits.find(h => h.y === y && x >= h.x0 && x < h.x1)

type Act = DialogAct | MenuAct
type Props = DialogProps<Act>
type State = { typed: string; hover?: number }

const keyAct = (keys: Record<string, Act>, key: string) => (Object.hasOwn(keys, key) ? keys[key] : undefined)

const Dialog: ClientModule<Props, State> = (p, s) => {
  // With keys the menu's model owns the text: it caps it and empties it on a new screen.
  let typed = p.keys ? (p.typed ?? '') : (s.state?.typed ?? '')
  let hover = s.state?.hover
  const keep = () => s.setState({ typed, ...(hover === undefined ? {} : { hover }) })
  s.onPointer(e => {
    const hit = hitAt(p, e.x, e.y)
    if (e.type === 'move') {
      const pick = hit && typeof hit.act === 'object' && 'pick' in hit.act ? hit.act.pick : undefined
      if (pick === hover) return
      hover = pick
      keep()
      if (pick !== undefined) s.post({ act: { hover: pick } })
      return
    }
    if (e.type !== 'down' || e.button !== 'left') return
    if (hit) s.post({ act: hit.act })
    // The menu's band past its panel: a click there closes it, or opens another Pokémon's menu.
    else if (p.keys) {
      const top = p.top ?? 0
      const b = p.box
      if (b && e.x >= b.x0 && e.x < b.x1 && e.y + top >= b.y0 && e.y + top < b.y1) return
      s.post(e.fine ? { x: e.x, y: e.y + top, fine: { x: e.fine.x, y: e.fine.y + top } } : { x: e.x, y: e.y + top })
    }
  })
  s.onKey(e => {
    const isChord = Boolean(e.ctrl || e.meta)
    // The menu's keys act after typing too: its text fields still need Enter and the arrows.
    const a = (typed && !p.keys) || isShifted(e) || isChord ? undefined : keyAct(p.keys ?? KEYS, e.key)
    if (a) {
      if (hover !== undefined) {
        hover = undefined
        keep()
      }
      return s.post({ act: a })
    }
    if (p.keys && e.key === 'backspace' && !isChord) {
      typed = [...typed].slice(0, -1).join('')
      return s.post({ typed })
    }
    const ch = typedBy(e)
    // A letter the field won't take is not kept either, or a Backspace after it would seem to do nothing.
    if (ch === null || [...typed].length >= (p.max ?? Infinity)) return
    typed += ch
    if (!p.keys) keep()
    s.post({ typed })
  })
  const { Box, Text } = s.elements
  return (
    <Box flexDirection="column">
      {p.lines.map((runs, y) => (
        <Text key={`r${y}`}>
          {runs.map(([text, fg, bg], i) => (
            <Text key={`c${i}`} color={fg || undefined} backgroundColor={bg || undefined}>
              {text}
            </Text>
          ))}
        </Text>
      ))}
    </Box>
  )
}

export default Dialog
