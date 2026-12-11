# Map speed (stage 59)

Times the map page on made-up worlds, to see what a change to drawing does to its speed.

1. `npm run build`, then for readable profiles `cd apps/web && npx vite build --minify false`.
2. Start the browser-test server: `PORT=4100 node apps/web/e2e/server.mjs` (it empties its data
   folder at every start, so run step 3 after each restart).
3. `SIZES=empty,light,medium,heavy node scripts/map-speed/setup.mjs` logs in and makes a globe map
   and a flat map of each size (see `SIZES` in gen.mjs).
4. `node scripts/map-speed/measure.mjs [filter]` opens each map (globe maps in all three globe
   views) and times a pan, a wheel zoom and a hover. `PROFILE=1` adds a CPU profile summed by
   function; `STEPS=5 ZOOMS=2` keeps the heavy maps' run short; `THROTTLE=4` slows the CPU; `GL=on` or `GL=off` draws zones and paths with WebGL or
   without it, whatever the graphics (WebGL is otherwise off where it is drawn in software).

Results go to `scripts/map-speed/.out/results.json` (or `$SPEED_DIR`). The numbers before and
after stage 59 are in docs/designs/stage-59-map-speed.md.
