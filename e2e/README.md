# Browser-terminal end-to-end checks

Dev only (never shipped: it sits outside `plugin/`). `relay.py` runs `claude --plugin-dir plugin` in a pty on
`scripts/cpu-fixture.json` (the dev store is backed up and restored byte for byte, by `scripts/fixture_store.py`, the
swap `scripts/measure-cpu.py` uses too) and serves `index.html`, an xterm.js terminal wired to it. A browser test can then
click the real band at real speed and read `window.term.buffer.active`.

```bash
cd e2e && npm ci          # once: @xterm/xterm 6.0.0, the only dependency
python3 e2e/relay.py      # from the repo root; http://127.0.0.1:52700, stops after 10 minutes or on Ctrl-C
```

What a test needs to know:

- Size the browser window to at least 1300x820 so every cell of the 140x45 terminal is on screen.
- The band draws pixel art until the pointer touches it. Move over the strip row above the scene (row 24, columns 70 and 71
  alternating) and click within 2 s; the sprites walk, so try a few cells (rows 28-32) until "What will you do" shows.
- Click at real speed: mouse down, about 110 ms, mouse up.
- Keys reach an open menu only after a click inside its panel (a blank panel cell works), not straight after the click that
  opened it.
