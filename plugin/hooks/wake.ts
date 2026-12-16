// Wake on hover: the fullscreen band is pixel art (cheap) until the pointer reaches it, then clickable text (dear)
// until WAKE_MS after the last pointer event from the band, so the party can be clicked without paying for text always.

export const WAKE_MS = 2000
// Awake for the pointer alone, the band is redrawn as text every HOVER_EVERY ticks (5 fps): half the aiming rate.
export const HOVER_EVERY = 4

export const isAwake = (lastBandEventAt: number, now: number, isMenuOpen: boolean): boolean =>
  isMenuOpen || now - lastBandEventAt < WAKE_MS
