import { backdrop } from './backdrop'
import { SCREEN_MS } from './evolution-screen'
import type { Landscape, Phase } from './backdrop'
import { BIG_BOULDER, BOULDER, BOX, CONFUSED, FLAMES, LETTER, LOGS, MOUND, PIDGEY, SQUINT, STASH_BALL } from './moments'
import { CLEAR, mirror, shrink } from './sprite'
import type { Pixels } from './sprite'
import { drawWeather } from './weather'
import type { Weather } from './weather'

export const TICK_MS = 50
// Calm scenes (nothing moving) draw one tick in this many.
export const CALM_EVERY = 4
// Pixels kept clear above the sprites for hops, stretches and floating Zs.
export const HEADROOM = 5
export const MAX_CLONES = 3

export const ticks = (ms: number) => Math.max(1, Math.round(ms / TICK_MS))
export const SLEEP_TICKS = ticks(5 * 60_000)

// Columns per tick, and how much the speed may change per tick.
const WALK = 0.25
const RUN = 0.6
const WILD = 0.18
// A fleeing wild Pokémon dashes at three times its pace.
const FLEE = WILD * 3
const ACCEL = 0.03

const SPARK = [0xffffff, 0xfff27a, 0xffd84a]
// Ready-to-evolve motes: gold as they rise, paler higher up, a white twinkle near the top.
const MOTE = [0xffdf5e, 0xfff1a8, 0xfffbe8]
const MOTES = 6
// They move every other calm frame: a ready Pokémon can wait for days, and each move is a redraw.
const MOTE_STEP = CALM_EVERY * 2
const MOTE_LIFE = ticks(3600)
const DUST = [0xb5ab99, 0x968d7e, 0x6f685e]
// A pat's heart, 5 by 4, and how far it floats up in its life.
const HEART = [0, 1, 0, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0, 0, 1, 0, 0]
const HEART_RED = 0xff5a7a
const HEART_RISE = 6
const HEART_LIFE = ticks(1200)
const ZZZ = [0xffffff, 0xdde4ff, 0xb8c2e0, 0x8c96b4]
const CONFETTI = [0xff5a5a, 0xffd23f, 0x3fd1ff, 0x7dff6a, 0xd57bff, 0xffffff]
const Z_GLYPH = [1, 1, 1, 0, 1, 0, 1, 1, 1]
// A speech bubble with a red "!", 5 by 6: 1 is the bubble, 2 the mark.
const ALERT_GLYPH = [0, 1, 1, 1, 0, 1, 1, 2, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 1, 1, 0, 1, 1, 1, 0]
const ALERT_MARK = 0xe0352b
const BUBBLE = 0xf4f4f4
const BUBBLE_DOT = 0x2a2a2a
// A thought bubble, 9 by 5; its three dots sit at columns 2, 4 and 6 of the middle row.
const BUBBLE_GLYPH = [
  0,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  0,
  ...Array<number>(9).fill(1),
  1,
  1,
  0,
  1,
  0,
  1,
  0,
  1,
  1,
  ...Array<number>(9).fill(1),
  0,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  0,
]
const BOLT = [
  [0, 0],
  [1, 1],
  [0, 2],
]

// Hop: crouch, a parabola in the air, a squashed landing; the reply animation is two, spinning mid-air.
const CROUCH = ticks(150)
const AIR = ticks(500)
const LAND = ticks(150)
const HOP = CROUCH + AIR + LAND
const SPIN_AT = HOP + CROUCH + Math.floor(AIR / 2)
// Faint, the way a Pokémon battle shows it: a shudder, sinking out of sight, then back up.
const SHAKE = ticks(400)
const SINK = ticks(700)
const GONE = ticks(600)
const RISE = ticks(500)
const BOUNCE = ticks(300)
const FAINT = SHAKE + SINK + GONE + RISE + BOUNCE
const SQUASH_IN = ticks(400)
const SPRING = ticks(900)
const EMERGE = ticks(300)
const RUSTLE = ticks(2000)
const ALERT = ticks(2500)
// The startled hop on spotting a wild Pokémon.
const STARTLE = ticks(400)
// The hop of a wild Pokémon breaking out of a Poké Ball.
const WILD_HOP = ticks(400)
// Evolution: the two forms swap as white silhouettes, ever faster, then a flash and the new form.
export const EVOLVE = ticks(4500)
// Evolution on its own screen over the whole band: everyone holds still under it.
export const EVOLVE_SCREEN = ticks(SCREEN_MS)
const EVOLVE_FLASH = ticks(500)
// A Pidgey flies a push across the band; boxes are carried after an install; a merge conflict confuses the party, a
// spin first; a boulder pushed through a long run is dusted off at its end.
const FLIGHT = ticks(3000)
const BOXES = ticks(4000)
const CONFUSE = ticks(2000)
const CONFUSE_SPIN = ticks(150)
const SPINS = 4
const DUST_OFF = ticks(600)
const HEAVE = ticks(400)
// A stash buried in front of the lead: dug in, sunk, then a heap of dirt left a moment.
const STASH = ticks(3500)
const STASH_DIG = 0.4
const STASH_SINK = 0.65
// A rebase's shimmer sweeps the band right to left, twice.
const WARP = ticks(1600)
const WARP_TINT = 0xd8c8ff
// Twinkles around the lead after a lint or type check passes.
const SPARKLE = ticks(1500)
const TWINKLE = ticks(600)
// The lead turns away, shrinks and trembles at an `rm -rf`.
const CRINGE = ticks(2000)
// The campfire of a long turn, and how far apart the party sits around it.
const FIRE_W = LOGS.width
const FLICKER = ticks(150)
const SEAT_GAP = 2

// `pace` scales a stroll's walking speed.
export type Roam = { kind: 'walk' | 'idle' | 'turn' | 'look' | 'skip'; left: number; age: number; pace?: number }

export type Scene = { x: number; v: number; facing: 1 | -1; roam: Roam; t: number; stride: number }

// `isScreen`: an evolution playing on its own screen, not in place.
export type Mood = {
  kind: 'hop' | 'cheer' | 'faint' | 'spring' | 'evolve' | 'confused' | 'cringe'
  t: number
  actor?: number
  isScreen?: true
} | null

export type Particle = {
  kind: 'dust' | 'spark' | 'z' | 'confetti' | 'twinkle' | 'heart'
  x: number
  // Pixels from the ground row (negative is up); a spark keeps a random seed here, a Z its actor, and
  // confetti and a heart count from their owner's head.
  y: number
  owner?: number
  age: number
  life: number
  vx?: number
  vy?: number
  color?: number
}

// `rustle`: ticks left of the grass shaking at its edge before it steps out. `isHeld`: stopped where it stands (a
// Poké Ball is on its way, or it's inside one); `isFleeing`: dashing for the nearest edge; `hop`: ticks left of
// the hop as it breaks free.
export type Wild = {
  x: number
  facing: 1 | -1
  stride: number
  pause: number
  hasPaused: boolean
  rustle: number
  isHeld?: true
  isFleeing?: true
  hop?: number
}

export type Placed = { img: Pixels; left: number; floor: number }

export type Status = {
  // One per party member, the lead first.
  actors: Scene[]
  mood: Mood
  isWorking: boolean
  isCompacting: boolean
  compactT: number
  idleTicks: number
  agents: number
  // Tick each clone appeared, oldest first.
  clones: number[]
  // Center columns the lead passed, newest first, one per column moved: the clones' path.
  trail: number[]
  fx: Particle[]
  wild: Wild | null
  // Ticks left of the party's "!" at a wild Pokémon stepping out.
  alert: number
  t: number
  // Ticks left of a push's Pidgey crossing, and of the boxes carried after an install.
  flight?: number
  boxes?: number
  // The lead's Strength against a long test or build: ticks pushing, then ticks left of dusting off once it ended.
  strength?: { t: number; dust?: number }
  // Ticks left of a stash being buried, of a rebase's shimmer and of a passed lint's twinkles.
  stash?: number
  warp?: number
  sparkle?: number
  // A long turn's campfire: ticks it has burned, and its left column (placed on the first tick).
  camp?: { t: number; x?: number }
  // The band is awake (hovered, or a menu open): the whole party stands still, facing the viewer.
  held?: boolean
}

export type Happening =
  | 'activity'
  | 'turn-start'
  | 'turn-answer'
  | 'turn-end'
  | 'tool-error'
  | 'cheer'
  | 'compact-start'
  | 'compact-end'
  | 'push'
  | 'boxes'
  | 'confused'
  | 'boulder-start'
  | 'boulder-end'
  | 'stash'
  | 'rebase'
  | 'sparkle'
  | 'eyes'
  | 'camp-start'
  | 'camp-end'

export const newScene = (x = 0): Scene => ({
  x,
  v: 0,
  facing: -1,
  roam: { kind: 'idle', left: ticks(1000), age: 0 },
  t: 0,
  stride: 0,
})

export const initialStatus = (): Status => ({
  actors: [newScene()],
  mood: null,
  isWorking: false,
  isCompacting: false,
  compactT: 0,
  idleTicks: 0,
  agents: 0,
  clones: [],
  trail: [],
  fx: [],
  wild: null,
  alert: 0,
  t: 0,
})

const moodLength = (mood: NonNullable<Mood>) =>
  mood.kind === 'hop' || mood.kind === 'cheer'
    ? HOP * 2
    : mood.kind === 'faint'
      ? FAINT
      : mood.kind === 'evolve'
        ? mood.isScreen
          ? EVOLVE_SCREEN
          : EVOLVE
        : mood.kind === 'confused'
          ? CONFUSE
          : mood.kind === 'cringe'
            ? CRINGE
            : SPRING

// Nobody dozes off with a wild Pokémon around.
export const isAsleep = (s: Status) =>
  s.idleTicks >= SLEEP_TICKS && !s.mood && !s.isWorking && !s.isCompacting && !s.wild

// What a session event does to the Pokémon; every event wakes them. An evolution is never cut short.
export function react(s: Status, what: Happening): Status {
  const awake = { ...s, idleTicks: 0 }
  const mood = (next: NonNullable<Mood>): Mood => (s.mood?.kind === 'evolve' ? s.mood : next)
  switch (what) {
    case 'activity':
      return awake
    case 'turn-start':
      return { ...awake, isWorking: true }
    case 'turn-answer':
      return { ...awake, isWorking: false, mood: mood({ kind: 'hop', t: 0 }) }
    case 'turn-end':
      return { ...awake, isWorking: false }
    case 'tool-error':
      return { ...awake, mood: mood({ kind: 'faint', t: 0 }) }
    case 'cheer':
      return { ...awake, mood: mood({ kind: 'cheer', t: 0 }) }
    case 'compact-start':
      return { ...awake, isCompacting: true, compactT: 0 }
    case 'compact-end':
      return { ...awake, isCompacting: false, mood: mood({ kind: 'spring', t: 0 }) }
    case 'push':
      return { ...awake, flight: FLIGHT }
    case 'boxes':
      return { ...awake, boxes: BOXES }
    case 'confused':
      return { ...awake, mood: mood({ kind: 'confused', t: 0 }) }
    case 'boulder-start':
      return s.strength && s.strength.dust === undefined ? awake : { ...awake, strength: { t: 0 } }
    case 'boulder-end':
      return s.strength && s.strength.dust === undefined
        ? { ...awake, strength: { ...s.strength, dust: DUST_OFF } }
        : awake
    case 'stash':
      return { ...awake, stash: STASH }
    case 'rebase':
      return { ...awake, warp: WARP }
    case 'sparkle':
      return { ...awake, sparkle: SPARKLE }
    case 'eyes':
      return { ...awake, mood: mood({ kind: 'cringe', t: 0 }) }
    case 'camp-start':
      return s.camp ? awake : { ...awake, camp: { t: 0 } }
    case 'camp-end': {
      const { camp: _, ...rest } = awake
      const x = s.camp?.x
      if (x === undefined) return rest
      // The fire goes out in a puff of smoke.
      const smoke = [1, 3, 5].map((i, k) => ({
        kind: 'dust' as const,
        x: x + i,
        y: -2 - (k % 2),
        age: 0,
        life: ticks(700),
      }))
      return { ...rest, fx: [...rest.fx, ...smoke] }
    }
  }
}

export const evolve = (s: Status, actor: number, isScreen = false): Status => ({
  ...s,
  idleTicks: 0,
  mood: { kind: 'evolve', t: 0, actor, ...(isScreen ? { isScreen: true as const } : {}) },
})

// A pat: that one hops once, a heart floating up from its head.
export const pet = (s: Status, actor: number): Status => ({
  ...s,
  actors: s.actors.map((a, i) => (i === actor ? { ...a, roam: { kind: 'skip', left: ticks(400), age: 0 } } : a)),
  fx: [...s.fx, { kind: 'heart', x: 0, y: 0, owner: actor, age: 0, life: HEART_LIFE }],
})

// The one whose menu is open stands still facing the viewer, ending any hop it was in.
const hold = (scene: Scene): Scene => ({
  ...scene,
  v: 0,
  facing: -1,
  t: scene.t + 1,
  roam:
    scene.roam.kind === 'skip' && scene.roam.left > 1
      ? { ...scene.roam, left: scene.roam.left - 1, age: scene.roam.age + 1 }
      : { kind: 'idle', left: ticks(1000), age: 0 },
})

// A wild Pokémon waits just out of sight at a random edge, rustling the grass, before it steps out.
export const startWild = (s: Status, width: number, wildWidth: number, rand = Math.random): Status => {
  const facing = rand() < 0.5 ? 1 : -1
  const x = facing === 1 ? -wildWidth : width
  return { ...s, wild: { x, facing, stride: 0, pause: 0, hasPaused: false, rustle: RUSTLE } }
}

// A wild Pokémon still in the grass on the right steps out at the band's right edge, wherever that is now. `width`
// is the visitor's room: the whole band, the button's corner included.
export const keepRustleAtEdge = (s: Status, width: number): Status =>
  s.wild && s.wild.rustle > 0 && s.wild.facing === -1 ? { ...s, wild: { ...s.wild, x: width } } : s

// Stops a wild Pokémon where it stands, or lets it walk on.
export function holdWild(s: Status, isHeld: boolean): Status {
  if (!s.wild) return s
  const { isHeld: _, ...rest } = s.wild
  return { ...s, wild: isHeld ? { ...rest, isHeld: true } : rest }
}

export const hopWild = (s: Status): Status => (s.wild ? { ...s, wild: { ...s.wild, hop: WILD_HOP } } : s)

// It turns for the nearest edge of its room (`width`, the whole band) and dashes off.
export function fleeWild(s: Status, width: number, wildWidth: number): Status {
  if (!s.wild) return s
  const { isHeld: _, ...rest } = s.wild
  const facing = rest.x + wildWidth / 2 < width / 2 ? -1 : 1
  return { ...s, wild: { ...rest, facing, pause: 0, isFleeing: true } }
}

const between = (lo: number, hi: number, rand: () => number) => lo + Math.floor(rand() * (hi - lo + 1))
const flip = (f: 1 | -1): 1 | -1 => (f === 1 ? -1 : 1)

// A stroll of a few steps at its own pace.
const stroll = (rand: () => number): Roam => ({
  kind: 'walk',
  left: between(ticks(600), ticks(2500), rand),
  age: 0,
  pace: 0.7 + rand() * 0.5,
})

// What to do after a stroll: stop for a bit, look around, skip, or stroll on. Anything else ends in a stroll.
// While Claude works they stay busy: only brief pauses between strolls.
function nextRoam(roam: Roam, rand: () => number, isRunning = false): Roam {
  if (roam.kind !== 'walk') return stroll(rand)
  const r = rand()
  if (isRunning) return r < 0.35 ? { kind: 'idle', left: between(ticks(200), ticks(700), rand), age: 0 } : stroll(rand)
  if (r < 0.4) return { kind: 'idle', left: between(ticks(700), ticks(3000), rand), age: 0 }
  if (r < 0.55) return { kind: 'look', left: ticks(1800), age: 0 }
  if (r < 0.65) return { kind: 'skip', left: ticks(400), age: 0 }
  return stroll(rand)
}

// A change of heart mid-stroll: about once every 7 seconds of walking.
const PIVOT_ODDS = 1 / ticks(7000)
// Closer to a wall than this, a new stroll heads away from it.
const WALL_ROOM = 8

// One tick of roaming: ease toward walking (or running) speed, brake in time to stop at an edge, pause
// and turn there, stand, look about or skip in place in between.
export function advance(s: Scene, width: number, spriteWidth: number, rand = Math.random, isRunning = false): Scene {
  const max = Math.max(0, width - spriteWidth)
  let { x, v, facing, roam } = s
  roam = { ...roam, left: roam.left - 1, age: roam.age + 1 }
  // A long rest is cut short when Claude starts working.
  if (isRunning && roam.kind !== 'turn' && roam.kind !== 'walk' && roam.left > ticks(700))
    roam = { ...roam, left: ticks(700) }
  if (roam.left <= 0) {
    if (roam.kind === 'turn') {
      // A turn always ends in a stroll the new way.
      facing = flip(facing)
      roam = stroll(rand)
    } else {
      roam = nextRoam(roam, rand, isRunning)
      // A new stroll picks its direction at random, but never straight into a wall.
      const ahead = facing === 1 ? max - x : x
      if (roam.kind === 'walk' && (ahead < WALL_ROOM || rand() < 0.5))
        roam = { kind: 'turn', left: ticks(isRunning ? 120 : 250), age: 0 }
    }
  } else if (roam.kind === 'walk' && rand() < PIVOT_ODDS)
    roam = { kind: 'turn', left: ticks(isRunning ? 150 : 350), age: 0 }
  if (roam.kind === 'look' && (roam.age === ticks(600) || roam.age === ticks(1300))) facing = flip(facing)
  const accel = ACCEL * (isRunning ? 2 : 1)
  const room = facing === 1 ? max - x : x
  // Capped at the speed it can still stop from before the edge.
  const cruise = Math.min((isRunning ? RUN : WALK) * (roam.pace ?? 1), Math.sqrt(2 * accel * Math.max(0, room - 0.5)))
  const target = roam.kind === 'walk' ? cruise : 0
  v += Math.max(-accel, Math.min(accel, target - v))
  const step = Math.min(v, Math.max(0, room)) * facing
  x += step
  if (roam.kind === 'walk' && room - Math.abs(step) < 0.5 && v <= accel * 2) {
    roam = { kind: 'turn', left: ticks(isRunning ? 100 : 300), age: 0 }
    v = 0
  }
  return { x: Math.min(Math.max(0, x), max), v, facing, roam, t: s.t + 1, stride: s.stride + Math.abs(step) }
}

// A wild Pokémon strolls across the `width` of its room, stops once mid-way to look about, and leaves the other side.
function moveWild(w: Wild, width: number, wildWidth: number): Wild | null {
  if (w.rustle > 0) return { ...w, rustle: w.rustle - 1 }
  if (w.hop) w = { ...w, hop: w.hop - 1 }
  if (w.isHeld) return w
  if (w.isFleeing) {
    const x = w.x + FLEE * w.facing
    return x < -wildWidth - 1 || x > width + 1 ? null : { ...w, x, stride: w.stride + FLEE }
  }
  // Looks back over its shoulder mid-pause, then on its way again.
  const turns = w.pause === ticks(1600) || w.pause === ticks(800)
  if (w.pause > 0) return { ...w, pause: w.pause - 1, facing: turns ? flip(w.facing) : w.facing }
  const middle = (width - wildWidth) / 2
  const crosses = w.facing === 1 ? w.x < middle && w.x + WILD >= middle : w.x > middle && w.x - WILD <= middle
  if (crosses && !w.hasPaused) return { ...w, pause: ticks(2400), hasPaused: true }
  const x = w.x + WILD * w.facing
  if (x < -wildWidth - 1 || x > width + 1) return null
  return { ...w, x, stride: w.stride + WILD }
}

// The party's places after it changes from `was` to `keys`: a Pokémon found by key when the party is reordered or
// trimmed, or by slot when a new one takes the place of one that left (a new lead); only newcomers get `place`.
export function carryActors(was: string[], keys: string[], actors: Scene[], place: (i: number) => Scene): Scene[] {
  return keys.map((key, i) => {
    const same = was.indexOf(key)
    const at = same >= 0 ? same : was.length === keys.length && !keys.includes(was[i] ?? '') ? i : -1
    return actors[at] ?? place(i)
  })
}

// Where party member `i` sits around a campfire whose left column is `fire`: the lead on its left, the next on its
// right, the third behind the lead.
function seat(fire: number, i: number, w: number, width: number): number {
  const rank = Math.floor(i / 2)
  const x = i % 2 === 0 ? fire - SEAT_GAP - w - rank * (w + 1) : fire + FIRE_W + SEAT_GAP + rank * (w + 1)
  return Math.min(Math.max(0, x), Math.max(0, width - w))
}

// One tick toward a seat by the fire, running; once there it sits facing the flames.
function toSeat(scene: Scene, target: number, w: number, fireMiddle: number): Scene {
  const dx = target - scene.x
  if (Math.abs(dx) <= RUN) {
    const facing = fireMiddle > target + w / 2 ? 1 : -1
    return { ...scene, x: target, v: 0, facing, t: scene.t + 1 }
  }
  const dir = dx > 0 ? 1 : -1
  return { ...scene, x: scene.x + RUN * dir, v: RUN, facing: dir, t: scene.t + 1, stride: scene.stride + RUN }
}

// One tick: a mood plays on (everyone holds still for it), idle ones doze off, free ones roam (running
// while Claude works); clones, the wild visitor and particles come and go. `widths` per actor. The party keeps to
// `width` columns; the visitor roams `room` (the whole band, the button's corner included).
export function step(
  s: Status,
  width: number,
  widths: number[],
  wildWidth = 0,
  rand = Math.random,
  room = width,
): Status {
  const t = s.t + 1
  let mood = s.mood && { ...s.mood, t: s.mood.t + 1 }
  if (mood && mood.t >= moodLength(mood)) mood = null
  const isBusy = s.isWorking || s.isCompacting || s.agents > 0
  const idleTicks = isBusy ? 0 : s.idleTicks + 1
  const asleep = isAsleep({ ...s, idleTicks, mood })
  const wild = s.wild && moveWild(s.wild, room, wildWidth)
  const stepsOut = s.wild?.rustle === 1 && wild?.rustle === 0
  // The "!" goes with the visitor: gone early (the band shrank under it), so is the "!".
  const alert = stepsOut ? ALERT : wild ? Math.max(0, s.alert - 1) : 0
  const isStill = Boolean(mood) || s.isCompacting || asleep || alert > 0
  const camp = s.camp && { t: s.camp.t + 1, x: s.camp.x ?? Math.max(0, Math.round(width / 2) - Math.ceil(FIRE_W / 2)) }
  // The lead stays at its boulder or its digging, the rest roam on (or gather at the campfire).
  // Held, each stands still once clear of those before it in the party: one over another walks on, so both can be
  // clicked; the earlier one stands, or the two could walk in step for good.
  const isClear = (i: number) =>
    s.actors.every((o, j) => {
      const a = s.actors[i]!
      return j >= i || a.x + (widths[i] ?? 1) <= o.x || o.x + (widths[j] ?? 1) <= a.x
    })
  let actors = s.actors.map((scene, i) =>
    s.held && isClear(i)
      ? hold(scene)
      : isStill || (i === 0 && (s.strength || s.stash !== undefined))
        ? { ...scene, v: 0, t: scene.t + 1 }
        : camp
          ? toSeat(scene, seat(camp.x, i, widths[i] ?? 1, width), widths[i] ?? 1, camp.x + FIRE_W / 2)
          : advance(scene, width, widths[i] ?? 1, rand, s.isWorking),
  )
  // Everyone turns to look at the newcomer.
  if (alert > 0 && wild)
    actors = actors.map((a, i) => ({
      ...a,
      facing: wild.x + wildWidth / 2 < a.x + (widths[i] ?? 0) / 2 ? -1 : 1,
    }))
  // A hop of one alone (`actor`, as for joy in the rain) spins that one alone.
  if ((mood?.kind === 'hop' || mood?.kind === 'cheer') && mood.t === SPIN_AT)
    actors = actors.map((a, i) => (mood.actor === undefined || mood.actor === i ? { ...a, facing: flip(a.facing) } : a))
  if (mood?.kind === 'confused' && mood.t % CONFUSE_SPIN === 0 && mood.t <= CONFUSE_SPIN * SPINS)
    actors = actors.map(a => ({ ...a, facing: flip(a.facing) }))
  // At an `rm -rf` the lead turns away, and back once it's over.
  if (mood?.kind === 'cringe' && (mood.t === ticks(150) || mood.t === CRINGE - ticks(300)))
    actors = actors.map((a, i) => (i === 0 ? { ...a, facing: flip(a.facing) } : a))
  // A boulder needs room ahead of the lead: against a wall, it pushes the other way.
  const first = actors[0]
  if (first && s.strength?.t === 0 && s.strength.dust === undefined) {
    const ahead = first.facing === 1 ? width - first.x - (widths[0] ?? 1) : first.x
    if (ahead < BIG_BOULDER.width + 1) actors = [{ ...first, facing: flip(first.facing) }, ...actors.slice(1)]
  }
  // A stash is buried ahead of the lead: against a wall, it digs the other way.
  if (first && s.stash === STASH) {
    const ahead = first.facing === 1 ? width - first.x - (widths[0] ?? 1) : first.x
    if (ahead < STASH_BALL.width + 2) actors = [{ ...first, facing: flip(first.facing) }, ...actors.slice(1)]
  }

  const lead = actors[0] ?? newScene()
  const leadWidth = widths[0] ?? 1
  const center = Math.round(lead.x + leadWidth / 2)
  const trail = s.trail[0] === center ? s.trail : [center, ...s.trail].slice(0, 200)
  // Particles with a velocity drift and fall.
  let fx: Particle[] = s.fx
    .map(p => {
      const moved = { ...p, age: p.age + 1, x: p.x + (p.vx ?? 0), y: p.y + (p.vy ?? 0) }
      return p.vy === undefined ? moved : { ...moved, vy: p.vy + 0.06 }
    })
    .filter(p => p.age < p.life)
  let clones = s.clones
  const want = Math.min(s.agents, MAX_CLONES)
  if (clones.length < want) clones = [...clones, t]
  if (clones.length > want) {
    clones = clones.slice(0, want)
    // The puff rises where the vanishing clone walked: the first one dropped, as `frame` places it.
    const mini = Math.max(1, Math.round(leadWidth / 2))
    const back = Math.round((leadWidth + mini) / 2) + 1 + (mini + 2) * want
    const x = trail[back] ?? center - lead.facing * back
    fx = [
      ...fx,
      ...[0, 1, 2].map(i => ({ kind: 'dust' as const, x: x + i - 1, y: -1 - (i % 2), age: 0, life: ticks(450) })),
    ]
  }
  actors.forEach((a, i) => {
    const col = Math.round(a.x)
    const w = widths[i] ?? 1
    if (s.isWorking && !mood && !s.isCompacting) {
      if (rand() < 0.35 / actors.length)
        fx = [
          ...fx,
          { kind: 'spark', x: col - 2 + Math.floor(rand() * (w + 4)), y: Math.floor(rand() * 100), age: 0, life: 3 },
        ]
    }
    if (asleep && (t + i * ticks(400)) % ticks(1200) === 0)
      fx = [...fx, { kind: 'z', x: a.facing === 1 ? col + w - 2 : col - 1, y: i, age: 0, life: ticks(2400) }]
    if (mood?.kind === 'cheer' && mood.t === CROUCH + 1)
      for (let k = 0; k < 14; k++)
        fx = [
          ...fx,
          {
            kind: 'confetti',
            x: col - 2 + rand() * (w + 4),
            y: -1 - rand() * 2,
            owner: i,
            vx: (rand() - 0.5) * 0.5,
            vy: -0.3 - rand() * 0.4,
            color: CONFETTI[k % CONFETTI.length],
            age: 0,
            life: ticks(1500),
          },
        ]
  })
  // One that fled leaves a puff of dust at the edge it ran out of.
  if (s.wild?.isFleeing && !wild) {
    const edge = s.wild.facing === 1 ? room - 3 : 1
    fx = [
      ...fx,
      ...[0, 1, 2].map(i => ({ kind: 'dust' as const, x: edge + i - 1, y: -1 - (i % 2), age: 0, life: ticks(450) })),
    ]
  }
  // Dusting off: puffs all along the lead's feet.
  if (s.strength?.dust === DUST_OFF) {
    const left = Math.round(lead.x)
    const xs = [-1, Math.round(leadWidth / 3), Math.round((2 * leadWidth) / 3), leadWidth - 1]
    fx = [
      ...fx,
      ...xs.map((i, k) => ({ kind: 'dust' as const, x: left + i, y: -1 - (k % 2), age: 0, life: ticks(600) })),
    ]
  }
  // Digging: dirt kicked up behind the lead.
  if (s.stash !== undefined && 1 - s.stash / STASH < STASH_DIG && t % 4 === 0) {
    const left = Math.round(lead.x)
    const x = lead.facing === 1 ? left - 1 : left + leadWidth
    fx = [...fx, { kind: 'dust' as const, x, y: -1 - (t % 8 ? 0 : 1), age: 0, life: ticks(400) }]
  }
  // A passed lint: twinkles come and go around the lead.
  if (s.sparkle !== undefined && s.sparkle > TWINKLE / 2 && t % 3 === 0) {
    const left = Math.round(lead.x)
    fx = [
      ...fx,
      {
        kind: 'twinkle' as const,
        x: left - 2 + Math.floor(rand() * (leadWidth + 4)),
        y: Math.floor(rand() * 100),
        age: 0,
        life: TWINKLE,
      },
    ]
  }
  const compactT = s.isCompacting ? s.compactT + 1 : 0
  const out: Status = { ...s, actors, mood, idleTicks, clones, trail, fx, compactT, wild, alert, t }
  if (camp) out.camp = camp
  if (out.stash !== undefined && --out.stash <= 0) delete out.stash
  if (out.warp !== undefined && --out.warp <= 0) delete out.warp
  if (out.sparkle !== undefined && --out.sparkle <= 0) delete out.sparkle
  // A moment over leaves no key behind: the status is as calm as before it.
  if (out.flight !== undefined && --out.flight <= 0) delete out.flight
  if (out.boxes !== undefined && --out.boxes <= 0) delete out.boxes
  const { strength } = s
  if (strength?.dust === undefined) {
    if (strength) out.strength = { t: strength.t + 1 }
  } else if (strength.dust > 1) out.strength = { t: strength.t, dust: strength.dust - 1 }
  else delete out.strength
  return out
}

// Nothing moves but slow Zs: the band may draw at a lower rate.
export const isCalm = (s: Status) =>
  !s.mood &&
  !s.isCompacting &&
  !s.wild &&
  !s.alert &&
  s.flight === undefined &&
  s.boxes === undefined &&
  !s.strength &&
  s.stash === undefined &&
  s.warp === undefined &&
  s.sparkle === undefined &&
  !s.camp &&
  // A skip that sleep cut short stays frozen mid-air, as still as the rest.
  s.actors.every(a => a.v === 0 && (a.roam.kind !== 'skip' || isAsleep(s))) &&
  s.fx.every(p => p.kind === 'z') &&
  s.clones.every(born => s.t - born > EMERGE)

function scaleY(img: Pixels, f: number): Pixels {
  const height = Math.max(1, Math.min(img.height + HEADROOM, Math.round(img.height * f)))
  if (height === img.height) return img
  const pixels: number[] = []
  for (let y = 0; y < height; y++) {
    const src = Math.min(img.height - 1, Math.floor((y * img.height) / height))
    pixels.push(...img.pixels.slice(src * img.width, (src + 1) * img.width))
  }
  return { pixels, width: img.width, height }
}

const channel = (c: number, shift: number, k: number) => Math.min(255, Math.round(((c >> shift) & 0xff) * k)) << shift
const tint = (c: number, [r = 1, g = 1, b = 1]: number[]) => channel(c, 16, r) | channel(c, 8, g) | channel(c, 0, b)

function dim(img: Pixels, k: number): Pixels {
  if (k >= 1) return img
  return { ...img, pixels: img.pixels.map(c => (c === CLEAR ? c : tint(c, [k, k, k]))) }
}

export const silhouette = (img: Pixels): Pixels => ({
  ...img,
  pixels: img.pixels.map(c => (c === CLEAR ? c : 0xffffff)),
})

const easeOut = (p: number) => 1 - (1 - p) ** 2
const easeIn = (p: number) => p * p
export const arc = (p: number, peak: number) => Math.round(4 * peak * p * (1 - p))

// How a Pokémon shows this tick: stretched or squashed (`scale`), lifted, sunk below the grass,
// shaken sideways and dimmed.
export type Pose = { scale: number; lift: number; sink: number; shake: number; light: number }

const REST: Pose = { scale: 1, lift: 0, sink: 0, shake: 0, light: 1 }

function hopPose(t: number): Pose {
  if (t < CROUCH) return { ...REST, scale: 0.85 }
  if (t < CROUCH + AIR) {
    const p = (t - CROUCH + 1) / (AIR + 1)
    return { ...REST, lift: arc(p, HEADROOM), scale: p < 0.2 ? 1.08 : 1 }
  }
  return { ...REST, scale: t - CROUCH - AIR < LAND / 2 ? 0.85 : 0.95 }
}

function faintPose(t: number, height: number): Pose {
  if (t < SHAKE) return { ...REST, shake: t % 4 < 2 ? 1 : -1 }
  t -= SHAKE
  if (t < SINK) {
    const p = easeIn(t / SINK)
    return { ...REST, sink: Math.round(height * p), light: 1 - 0.55 * p }
  }
  t -= SINK
  if (t < GONE) return { ...REST, sink: height, light: 0.45 }
  t -= GONE
  if (t < RISE) {
    const p = easeOut(t / RISE)
    return { ...REST, sink: Math.round(height * (1 - p)), light: 0.45 + 0.55 * p }
  }
  return { ...REST, lift: arc((t - RISE + 1) / (BOUNCE + 1), 2) }
}

export function pose(s: Status, height: number, actor = 0): Pose {
  const { mood } = s
  const scene = s.actors[actor] ?? newScene()
  if (s.isCompacting) {
    const t = s.compactT
    const scale =
      t < SQUASH_IN ? 1 - 0.55 * easeOut(t / SQUASH_IN) : 0.45 + 0.03 * Math.sin((2 * Math.PI * t) / ticks(600))
    return { ...REST, scale }
  }
  if (mood?.kind === 'spring') {
    const t = mood.t
    return { ...REST, scale: 1 - 0.55 * Math.exp(-t / ticks(150)) * Math.cos((2 * Math.PI * t) / ticks(350)) }
  }
  if (mood?.kind === 'faint') return faintPose(mood.t, height)
  if ((mood?.kind === 'hop' || mood?.kind === 'cheer') && (mood.actor === undefined || mood.actor === actor))
    return hopPose(mood.t % HOP)
  if (mood?.kind === 'cringe') return actor === 0 ? { ...REST, scale: 0.82, shake: mood.t % 4 < 2 ? 1 : 0 } : REST
  if (mood?.kind === 'evolve' || mood?.kind === 'confused') return REST
  if (actor === 0 && s.strength) {
    const { t, dust } = s.strength
    // Dusting off: a quick shake. Pushing: crouched, heaving into the boulder every so often.
    if (dust !== undefined) return { ...REST, shake: dust % 4 < 2 ? 1 : -1 }
    return { ...REST, scale: 0.92, shake: Math.floor(t / HEAVE) % 2 ? scene.facing : 0 }
  }
  // Digging: crouching down and up again, paws in the dirt.
  if (actor === 0 && s.stash !== undefined && 1 - s.stash / STASH < STASH_DIG)
    return { ...REST, scale: Math.floor(s.stash / ticks(200)) % 2 ? 0.86 : 0.95 }
  if (s.alert > ALERT - STARTLE) return { ...REST, lift: arc((ALERT - s.alert + 1) / (STARTLE + 1), 2) }
  // Sitting by the campfire.
  if (s.camp && scene.v === 0) return { ...REST, scale: 0.9 }
  if (isAsleep(s)) {
    const breath = 0.5 + 0.5 * Math.sin((2 * Math.PI * (scene.t + actor * 13)) / ticks(3000))
    return { ...REST, scale: 1 - 0.05 * breath, sink: 1, light: 0.8 }
  }
  if (scene.roam.kind === 'skip') return { ...REST, lift: arc(scene.roam.age / ticks(400), 2) }
  if (Math.abs(scene.v) > 0.05) return { ...REST, lift: Math.floor(scene.stride / 2.5) % 2 }
  return REST
}

// Which form an evolving Pokémon shows at tick `t`: the old and new silhouettes swap ever faster, then the
// new form flashes white once and stays.
export function evolveLook(t: number): { isNew: boolean; isWhite: boolean } {
  if (t >= EVOLVE - EVOLVE_FLASH) return { isNew: true, isWhite: t < EVOLVE - EVOLVE_FLASH / 2 }
  const p = t / (EVOLVE - EVOLVE_FLASH)
  const period = Math.max(2, Math.round(16 * (1 - p) ** 1.5))
  return { isNew: Math.floor(t / period) % 2 === 1, isWhite: p > 0.1 }
}

// Where a wild Pokémon's sprite goes in a band `height` pixels tall: facing its way, feet on the ground, bobbing
// as it walks and lifted while it hops.
export function wildPlacement(w: Wild, img: Pixels, height: number): Placed {
  const bob = w.pause || w.isHeld ? 0 : Math.floor(w.stride / 2.5) % 2
  const hop = w.hop ? arc(1 - w.hop / WILD_HOP, 3) : 0
  return { img: w.facing === 1 ? mirror(img) : img, left: Math.round(w.x), floor: height - 2 - bob - hop }
}

// Who covers each pixel of the frame last drawn: the wild Pokémon, or party member i as PARTY + i. A clone is no one's.
const WILD_BODY = 1
const PARTY = 2
let body = new Uint8Array(0)
let bodyWidth = 0

// Whose pixel (x, y) of the last frame is, the topmost Pokémon painted there.
export function paintedBy(x: number, y: number): 'wild' | { party: number } | null {
  if (x < 0 || x >= bodyWidth || y < 0) return null
  const who = body[y * bodyWidth + x] ?? 0
  return who === WILD_BODY ? 'wild' : who >= PARTY ? { party: who - PARTY } : null
}

// Paints `img` with its feet on row `floor`, rows below `clip` left out (sunk into the grass);
// `avoidBodies` leaves any Pokémon in the frame untouched; `who` marks what it paints as a Pokémon's, and
// anything else painted over a Pokémon (a "!", a ball) hides it there.
function paint(
  into: Pixels,
  img: Pixels,
  left: number,
  floor: number,
  clip = into.height,
  avoidBodies = false,
  who = 0,
) {
  const top = floor + 1 - img.height
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const c = img.pixels[y * img.width + x] ?? CLEAR
      const [px, py] = [left + x, top + y]
      if (c === CLEAR || px < 0 || px >= into.width || py < 0 || py >= into.height || py > clip) continue
      if (avoidBodies && body[py * into.width + px]) continue
      into.pixels[py * into.width + px] = c
      body[py * into.width + px] = who
    }
}

// The first and last columns the lower half of a picture fills: a Pokémon's body near the ground, which a boulder
// in front of it touches (its picture's own width runs on past an ear or a tail).
function reach(img: Pixels): [number, number] {
  let [first, last] = [img.width, -1]
  for (let y = Math.floor(img.height / 2); y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (img.pixels[y * img.width + x] !== CLEAR) [first, last] = [Math.min(first, x), Math.max(last, x)]
  return last < 0 ? [0, img.width - 1] : [first, last]
}

const dot = (c: number): Pixels => ({ pixels: [c], width: 1, height: 1 })
const pick = (colors: number[], p: number) =>
  colors[Math.min(colors.length - 1, Math.floor(p * colors.length))] ?? CLEAR
const glyph = (bits: number[], width: number, c: number): Pixels => ({
  pixels: bits.map(on => (on ? c : CLEAR)),
  width,
  height: bits.length / width,
})

const RUSTLE_COLUMNS = 9
const RUSTLE_GRASS = [0x8fe36a, 0x6fcf4f, 0x4fa845]

// Tall grass blades thrashing at the edge a wild Pokémon is about to step out of.
function rustle(out: Pixels, from: number, t: number) {
  const ground = out.height - 2
  const phase = Math.floor(t / 2) % 3
  for (let k = 0; k < RUSTLE_COLUMNS; k++) {
    const tall = 2 + ((k + phase) % 3)
    const lean = (k + phase) % 2 ? 1 : -1
    for (let j = 0; j < tall; j++) {
      const x = from + k + (j >= 2 ? lean : 0)
      paint(out, dot(RUSTLE_GRASS[(k + j) % 3] ?? 0), x, ground - j, ground)
    }
  }
}

// A thought bubble behind the lead's head while Claude works; its dots count up one, two, three.
function thoughtBubble(out: Pixels, lead: Scene, width: number, top: number, t: number) {
  const dots = Math.floor(t / ticks(350)) % 4
  const pixels = BUBBLE_GLYPH.map((on, i) => {
    const isDot = i >= 18 && i < 27 && [20, 22, 24].indexOf(i) >= 0
    if (isDot) return [20, 22, 24].indexOf(i) < dots ? BUBBLE_DOT : BUBBLE
    return on ? BUBBLE : CLEAR
  })
  const bubble = { pixels, width: 9, height: 5 }
  const x = Math.round(lead.x)
  const bottom = top + 4
  const left = lead.facing === 1 ? x - 10 : x + width + 1
  paint(out, bubble, left, bottom, out.height - 2, true)
  const [near, far] = lead.facing === 1 ? [left + 9, left + 10] : [left - 1, left - 2]
  paint(out, dot(BUBBLE), near, bottom + 1, out.height - 2, true)
  paint(out, dot(BUBBLE), far, bottom + 2, out.height - 2, true)
}

// Gold motes drifting up from a Pokémon's feet and twinkling out above its head: it's ready to evolve.
// They stay left of `right`, in the party's part of the band (never in the ₽ button's corner).
function motes(out: Pixels, { img, left, floor }: Placed, clip: number, t: number, seed: number, right: number) {
  const top = floor + 1 - img.height
  for (let j = 0; j < MOTES; j++) {
    const offset = Math.floor(((j * 0.618 + seed * 0.37) % 1) * MOTE_LIFE)
    const age = (t + offset) % MOTE_LIFE
    const p = age / MOTE_LIFE
    // Fading out: drawn every other step.
    if (p > 0.8 && Math.floor(t / MOTE_STEP) % 2) continue
    const cycle = Math.floor((t + offset) / MOTE_LIFE)
    const x = left + Math.floor(noise(j + seed * 31, cycle) * (img.width + 4)) - 2
    const y = floor - Math.round(p * (img.height + 4))
    const color = p > 0.55 && (t + j) % 6 < 2 ? MOTE[2] : p < 0.25 ? MOTE[0] : MOTE[1]
    if (x >= 0 && x < Math.min(right, out.width) && y >= Math.max(0, top - 6) && y <= clip)
      out.pixels[y * out.width + x] = color ?? CLEAR
  }
}

// A steady pseudo-random number in [0, 1) for a pair of numbers.
const noise = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}

export { phaseAt } from './backdrop'
export type { Landscape, Phase } from './backdrop'

// `overlays`: painted last, over everything (a Poké Ball and its sparkles).
// `ready`: per party member, whether it's waiting to evolve (gold motes rise around it). `moon`: the moon's shape
// tonight, 0 (new) to 7 (moon.ts), full when left out.
export type Look = {
  phase: Phase
  landscape?: Landscape
  weather?: Weather
  moon?: number
  wild?: Pixels
  evolveFrom?: Pixels
  overlays?: Placed[]
  ready?: boolean[]
}

// The landscape alone, `total` columns wide at tick `t`, the ₽ button's corner included. The sun and moon stay in
// the scene's left `scene` columns, so they never hide under the wallet nor go when the button does.
export function scenery(total: number, rows: number, look: Look, t: number, scene = total): Pixels {
  const out: Pixels = { pixels: Array<number>(total * rows * 2).fill(CLEAR), width: total, height: rows * 2 }
  const kind = backdrop(out, look.phase, look.landscape ?? 'meadow', t, 1000 / TICK_MS, scene, look.moon)
  if (look.weather) drawWeather(out, kind, look.weather, look.phase, t, 1000 / TICK_MS)
  return out
}

// Columns `from` to `from + count` of a picture.
export function slice(img: Pixels, from: number, count: number): Pixels {
  if (from === 0 && count === img.width) return img
  const pixels: number[] = []
  for (let y = 0; y < img.height; y++)
    pixels.push(...img.pixels.slice(y * img.width + from, y * img.width + from + count))
  return { pixels, width: count, height: img.height }
}

// The band's picture: the meadow, clones trailing the lead, a wild visitor, the party in their poses with
// feet in the grass (lead in front, but an evolving Pokémon in front of all), then dust, sparks, confetti and Zs. `lefts`: the party facing left.
// `total`: how wide the whole picture is: the party keeps to the left `width` columns, the landscape (and a wild
// visitor, who may use the button's corner while it is out) beyond.
export function frame(
  s: Status,
  lefts: Pixels[],
  width: number,
  rows: number,
  look: Look = { phase: 'day' },
  total = width,
): Pixels {
  const land = scenery(total, rows, look, s.t, width)
  const out = slice(land, 0, total)
  const ground = out.height - 2
  body = new Uint8Array(total * out.height)
  bodyWidth = total
  if (s.wild && s.wild.rustle > 0) rustle(out, s.wild.facing === 1 ? 0 : total - RUSTLE_COLUMNS, s.t)
  const night = look.phase === 'night' ? 0.85 : 1
  const lead = s.actors[0] ?? newScene()
  const leadLeft = lefts[0]

  if (s.clones.length && leadLeft) {
    const mini = shrink(leadLeft, 2)
    const flipped = mirror(mini)
    const center = Math.round(lead.x) + Math.round(leadLeft.width / 2)
    s.clones.forEach((born, i) => {
      const back = Math.round((leadLeft.width + mini.width) / 2) + 1 + (mini.width + 2) * i
      const at = s.trail[back] ?? center - lead.facing * back
      const ahead = s.trail[back - 1] ?? at
      const dir = ahead === at ? lead.facing : ahead > at ? 1 : -1
      const rise = Math.min(1, (s.t - born) / EMERGE)
      const sink = Math.round(mini.height * (1 - easeOut(rise)))
      const lift = Math.floor((lead.stride + i * 1.3) / 2) % 2
      paint(out, dim(dir === 1 ? flipped : mini, night), at - Math.round(mini.width / 2), ground + sink - lift, ground)
    })
  }

  if (s.wild && look.wild) {
    const p = wildPlacement(s.wild, look.wild, out.height)
    paint(out, dim(p.img, night), p.left, p.floor, ground, false, WILD_BODY)
  }

  // The boulder the lead pushes, on the ground a column ahead of its body (gone while it dusts off); a tall
  // Pokémon pushes a bigger one.
  if (s.strength && s.strength.dust === undefined && leadLeft) {
    const rock = leadLeft.height >= 20 ? BIG_BOULDER : BOULDER
    const [first, last] = reach(lead.facing === 1 ? mirror(leadLeft) : leadLeft)
    const left = Math.round(lead.x)
    const stone = lead.facing === 1 ? left + last + 2 : left + first - 1 - rock.width
    paint(out, dim(rock, night), stone, ground, ground)
  }

  // The campfire: logs that dim at night like the rest, flames that never do.
  if (s.camp?.x !== undefined) {
    const x = s.camp.x
    paint(out, dim(LOGS, night), x, ground, ground)
    const flame = FLAMES[Math.floor(s.t / FLICKER) % FLAMES.length] ?? LOGS
    paint(out, flame, x + 1, ground - 1, ground)
  }

  const tops: number[] = []
  const ready: (Placed & { seed: number })[] = []
  // Last over the lead, so a Pokémon standing behind it never evolves out of sight.
  const evolving = s.mood?.kind === 'evolve' ? s.mood.actor : undefined
  const order = s.actors.map((_, i) => s.actors.length - 1 - i).filter(i => i !== evolving)
  if (evolving !== undefined && evolving < s.actors.length) order.push(evolving)
  for (const i of order) {
    const a = s.actors[i]
    let left = lefts[i]
    if (!a || !left) continue
    let isWhite = false
    if (s.mood?.kind === 'evolve' && s.mood.actor === i && look.evolveFrom) {
      const seen = evolveLook(s.mood.t)
      if (!seen.isNew) left = look.evolveFrom
      isWhite = seen.isWhite
    }
    const facing = a.facing === 1 ? mirror(left) : left
    const p = pose(s, facing.height, i)
    let sprite = dim(scaleY(facing, p.scale), p.light * night)
    if (isWhite) sprite = silhouette(sprite)
    const at: Placed = { img: sprite, left: Math.round(a.x) + p.shake, floor: ground - p.lift + p.sink }
    if (look.ready?.[i] && !isWhite) ready.push({ ...at, seed: i })
    paint(out, sprite, at.left, at.floor, ground, false, PARTY + i)
    tops[i] = ground + 1 - sprite.height - p.lift + p.sink
  }

  // Hidden while the party's "!" is up; back afterwards if Claude is still working.
  if (s.isWorking && !s.mood && !s.isCompacting && !s.alert && leadLeft && tops[0] !== undefined)
    thoughtBubble(out, lead, leadLeft.width, tops[0], s.t)
  if (s.alert > 0)
    s.actors.forEach((a, i) => {
      const top = tops[i]
      const w = lefts[i]?.width ?? 0
      const mark = { pixels: ALERT_GLYPH.map(v => (v === 2 ? ALERT_MARK : v ? BUBBLE : CLEAR)), width: 5, height: 6 }
      // Resting on the head; for the tallest Pokémon in its startled hop that would be above the band, so it sinks
      // onto the head instead (its bottom row is never above the glyph's height).
      if (top !== undefined) paint(out, mark, Math.round(a.x + w / 2) - 2, Math.max(mark.height - 1, top))
    })
  // A box held over each head after an install, bobbing as they walk; a "?!" over the lead at a merge conflict.
  if (s.boxes !== undefined)
    s.actors.forEach((a, i) => {
      const top = tops[i]
      const w = lefts[i]?.width ?? 0
      if (top !== undefined) paint(out, dim(BOX, night), Math.round(a.x + w / 2) - 2, Math.max(BOX.height - 1, top - 1))
    })
  // A stash ahead of the lead, in front of the party: a Poké Ball on the ground, then sinking out of sight, then a heap of dirt over it.
  if (s.stash !== undefined && leadLeft) {
    const p = 1 - s.stash / STASH
    const [first, last] = reach(lead.facing === 1 ? mirror(leadLeft) : leadLeft)
    const left = Math.round(lead.x)
    const spot = lead.facing === 1 ? left + last + 2 : left + first - 1 - STASH_BALL.width
    if (p < STASH_SINK) {
      const sunk = p < STASH_DIG ? 0 : Math.round(((p - STASH_DIG) / (STASH_SINK - STASH_DIG)) * STASH_BALL.height)
      paint(out, dim(STASH_BALL, night), spot, ground + sunk, ground)
    } else paint(out, dim(MOUND, night), spot, ground, ground)
  }
  if (s.mood?.kind === 'confused' && tops[0] !== undefined && leadLeft)
    paint(out, CONFUSED, Math.round(lead.x + leadLeft.width / 2) - 3, Math.max(CONFUSED.height - 1, tops[0] - 1))
  if (s.mood?.kind === 'cringe' && tops[0] !== undefined && leadLeft)
    paint(out, SQUINT, Math.round(lead.x + leadLeft.width / 2) - 3, Math.max(SQUINT.height - 1, tops[0] - 1))

  for (const fx of s.fx) {
    const age = fx.age / fx.life
    if (fx.kind === 'dust') {
      const puff = { pixels: [pick(DUST, age), pick(DUST, age)], width: 2, height: 1 }
      paint(out, puff, Math.round(fx.x), ground + fx.y - Math.floor(age * 2), ground, true)
    }
    if (fx.kind === 'confetti') {
      const head = ground + 1 - (lefts[fx.owner ?? 0]?.height ?? 0)
      paint(out, dot(fx.color ?? 0xffffff), Math.round(fx.x), head + Math.round(fx.y), ground, true)
    }
    if (fx.kind === 'spark') {
      const owner = Math.max(
        0,
        s.actors.findIndex((a, i) => Math.abs(a.x + (lefts[i]?.width ?? 0) / 2 - fx.x) < (lefts[i]?.width ?? 0)),
      )
      const top = tops[owner] ?? ground
      const half = Math.max(1, Math.ceil((lefts[owner]?.height ?? 2) / 2))
      for (const [dx, dy] of BOLT)
        paint(out, dot(pick(SPARK, age)), fx.x + (dx ?? 0), top + (fx.y % half) + (dy ?? 0), ground, true)
    }
    // A twinkle: a dot that opens into a four-pointed star and closes again.
    if (fx.kind === 'twinkle') {
      const top = tops[0] ?? ground
      const half = Math.max(2, Math.ceil((leadLeft?.height ?? 4) / 2))
      const [x, y] = [fx.x, top - 2 + (fx.y % (half + 2))]
      paint(out, dot(0xffffff), x, y, ground, true)
      if (age > 0.25 && age < 0.75)
        for (const [dx, dy] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ])
          paint(out, dot(SPARK[1] ?? 0xffffff), x + (dx ?? 0), y + (dy ?? 0), ground, true)
    }
    if (fx.kind === 'heart') {
      const a = s.actors[fx.owner ?? 0] ?? lead
      const w = lefts[fx.owner ?? 0]?.width ?? 0
      const rise = Math.floor(age * HEART_RISE)
      paint(out, glyph(HEART, 5, HEART_RED), Math.round(a.x + w / 2) - 2, (tops[fx.owner ?? 0] ?? ground) - 1 - rise)
    }
    if (fx.kind === 'z') {
      const actor = s.actors[fx.y] ?? lead
      const rise = Math.floor(fx.age / ticks(300))
      const drift = Math.floor(fx.age / ticks(500)) * actor.facing
      paint(out, glyph(Z_GLYPH, 3, pick(ZZZ, age)), fx.x + drift, (tops[fx.y] ?? ground) + 2 - rise, ground, true)
    }
  }
  // Not while one evolves: everyone watches it, and nothing is painted over it.
  if (s.mood?.kind !== 'evolve') for (const r of ready) motes(out, r, ground, s.t - (s.t % MOTE_STEP), r.seed, width)
  // A push's Pidgey crosses the whole band, high up, flapping, its letter hanging below it.
  if (s.flight !== undefined) {
    const p = 1 - s.flight / FLIGHT
    const bird = Math.floor(s.flight / 3) % 2 ? PIDGEY[1] : PIDGEY[0]
    const left = Math.round(-bird.width + p * (total + bird.width))
    const floor = bird.height + Math.round(Math.sin(p * Math.PI * 4))
    paint(out, dim(bird, night), left, floor)
    paint(out, dim(LETTER, night), left + 3, floor + LETTER.height)
  }
  if (s.warp !== undefined) shimmer(out, 1 - s.warp / WARP)
  for (const o of look.overlays ?? []) paint(out, dim(o.img, night), o.left, o.floor)
  return out
}

// A rebase rewinding time: a band of pale light sweeps right to left, twice, over a faint lavender wash.
function shimmer(out: Pixels, p: number) {
  const sweep = (p * 2) % 1
  const band = 10
  const at = Math.round(out.width - sweep * (out.width + band))
  const wash = 0.18 * Math.sin(p * Math.PI)
  for (let y = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++) {
      const i = y * out.width + x
      const c = out.pixels[i] ?? CLEAR
      if (c === CLEAR) continue
      const d = x - at
      const k = wash + (d >= 0 && d < band ? 0.55 * Math.sin((Math.PI * (d + 0.5)) / band) : 0)
      if (k > 0) out.pixels[i] = blend(c, WARP_TINT, Math.min(1, k))
    }
}

const blend = (a: number, b: number, k: number) =>
  [16, 8, 0].reduce((c, sh) => c | (Math.round(((a >> sh) & 0xff) * (1 - k) + ((b >> sh) & 0xff) * k) << sh), 0)
