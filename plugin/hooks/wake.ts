// Wake on hover: the fullscreen band is pixel art (cheap) until the pointer reaches it, then clickable text (dear)
// until WAKE_MS after the last pointer event from the band, so the party can be clicked without paying for text always.

export const WAKE_MS = 1000
// Awake for the pointer alone (or a menu open), the band is redrawn as text every HOVER_EVERY ticks (2.5 fps), a
// quarter of the aiming rate: each frame costs Claude Code a layout of the whole text tree, which 5 fps doubled.
export const HOVER_EVERY = 8

export const isAwake = (lastBandEventAt: number, now: number, isMenuOpen: boolean): boolean =>
  isMenuOpen || now - lastBandEventAt < WAKE_MS
