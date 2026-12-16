import type { ClientModule, ClientPointerEvent } from 'claude-code'

import type { TextRun } from './sprite'

// `top`: the band row this strip starts on, when the band is drawn by several stacked (sprite.ts, strips).
type Props = { lines: TextRun[][]; top?: number }

// A click as the band hears it, in the band's own rows: the strip's cell, and its finer point where there is one.
export function bandClick(e: ClientPointerEvent, top: number) {
  const at = { x: e.x, y: e.y + top }
  return e.fine ? { ...at, fine: { x: e.fine.x, y: e.fine.y + top } } : at
}

// The band while a wild Pokémon can be aimed at or the pointer is over it: the scene (or a strip of it) as coloured
// text, reporting each left click and hover move in the band's own rows.
const Aim: ClientModule<Props, { top: number }> = (p, s) => {
  if (s.state === undefined) {
    const at = { top: p.top ?? 0 }
    s.onPointer(e => {
      const y = e.y + at.top
      // A hover keeps the band awake (wake.ts); Claude Code sends no `enter`, so every move is reported.
      if (e.type === 'move' && !e.button) s.post({ move: { x: e.x, y } })
      if (e.type !== 'down' || e.button !== 'left') return
      s.post(bandClick(e, at.top))
    })
    s.setState(at)
  } else s.state.top = p.top ?? 0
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

export default Aim
