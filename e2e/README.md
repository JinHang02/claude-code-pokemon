# Browser-terminal end-to-end checks

Dev only (never shipped: it sits outside `plugin/`). `relay.py` runs `claude --plugin-dir plugin` in a pty on
`e2e/fixture.json` (a full Bag and PC box for the party menu's paging, SWAP, ITEM and EVOLVE; `--fixture PATH` picks another; the dev store is backed up and restored byte for byte, by `scripts/fixture_store.py`, the
swap `scripts/measure-cpu.py` uses too) and serves `index.html`, an xterm.js terminal wired to it. A browser test can then
click the real band at real speed and read `window.term.buffer.active`.

```bash
cd e2e && npm ci          # once: @xterm/xterm 6.0.0, the only dependency
python3 e2e/relay.py      # from the repo root; add --port N, --cols N, --rows N
```

It prints `http://127.0.0.1:52700/?t=<token>`: open exactly that URL (`/in` and `/out` refuse anything without the token or
with another Host, so no web page or other local user can type into claude). The token is the only guard, and claude
runs there with your own permission mode (auto mode included): keep the URL to yourself and stop the relay when done. It stops after 10 minutes, or stop it with
Ctrl-C or `kill -INT <pid>` so it restores your save; never `kill -9`. After a crash, kill the leftover `claude` and run
the relay again: it restores the backup first.

The fixture's party is Eevee (Lv 14; the Bag holds its stones), Charmander at Lv 16 (ready: EVOLVE INTO CHARMELEON NOW) and
Squirtle (holding an Everstone). A party holds 3 (`MAX_PARTY`), so Pikachu and Bulbasaur start in the box: the save loads
any member past the third into the box.

It refuses to start while your own `claude --plugin-dir` is running (it would swap the store under it).

What a test needs to know:

- One page at a time, and don't reload it: a reload replays the whole output and xterm answers claude's old terminal queries
  again.
- Size the browser window to at least 1300x820 so every cell of the 140x45 terminal is on screen. A 1-based (col, row)
  cell is at pixel `x = box.x + (col - 0.5) * box.width / cols`, `y = box.y + (row - 0.5) * box.height / rows`, with `box`
  the bounding box of `.xterm-screen`.
- The band draws pixel art until the pointer touches it. Move over the strip row above the scene (row 24, columns 70 and 71
  alternating) and click within 1 s; the sprites walk, so try a few cells (rows 28-32) until "What will you do" shows.
- Click at real speed: mouse down, about 110 ms, mouse up.
- Keys reach an open menu only after a click inside its panel (a blank panel cell works), not straight after the click that
  opened it.
