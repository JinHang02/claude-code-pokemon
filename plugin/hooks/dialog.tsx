// The band dialog's client module: KEYS, and Dialog (the default export).
import type { ClientModule } from 'claude-code'

import { bandClick } from './aim'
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
type State = { typed: string; hover?: number; field?: string }

const keyAct = (keys: Record<string, Act>, key: string) => (Object.hasOwn(keys, key) ? keys[key] : undefined)

const Dialog: ClientModule<Props, State> = (p, s) => {
  // On one field the text is the client's own: keys come faster than the props that answer them. A new field starts
  // from the model's text (empty, or the nickname it holds).
  const kept = s.state?.field === p.field ? s.state : undefined
  let typed = kept ? kept.typed : (p.typed ?? '')
  let hover = s.state?.hover
  const keep = () =>
    s.setState({
      typed,
      ...(hover === undefined ? {} : { hover }),
      ...(p.field === undefined ? {} : { field: p.field }),
    })
  // Noted now, or a screen left and come back to with no key between would still show the old text.
  if (!kept && p.field !== undefined) keep()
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
      s.post(bandClick(e, top))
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
      // A later post in the same frame replaces an undelivered one: the menu's act carries the text typed before it.
      return s.post(p.keys ? { act: a, typed, field: p.field ?? '' } : { act: a })
    }
    if (p.keys && e.key === 'backspace' && !isChord) {
      typed = [...typed].slice(0, -1).join('')
      keep()
      return s.post({ typed })
    }
    const ch = typedBy(e)
    // A letter the field won't take is not kept either, or a Backspace after it would seem to do nothing.
    if (ch === null || [...typed].length >= (p.max ?? Infinity)) return
    // A run typed fast or pasted comes as one key: cut it at the field's end, as the model would.
    typed = [...(typed + ch)].slice(0, p.max).join('')
    keep()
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
