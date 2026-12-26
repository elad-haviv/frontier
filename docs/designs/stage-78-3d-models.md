# Stage 78 — 3D models in the Media library

Asked by Elad on 2026-12-26: "I want the media library to support glb files, with a player like in
the html." The html is the Menti elder page: turn the model, zoom, and switch between its animations.

Approved by Elad on 2026-12-26. Mockup: https://claude.ai/artifact/Mbg5M3h52et4osxV7RepKB

## What's wrong today

- Media refuses a `.glb` ("Frontier does not keep…").
- The only way in is an .html page with the model baked into it, one hand-made page per model.

## Proposed design

- **A new kind, "3D model"**, with its own tab between Audio and Interactive. Tags, playlists,
  rename, delete, search and publishing work as for any other file.
- **The tile** shows a still picture of the model, taken by the writer's browser as the model is
  added (or first opened) and kept by the server. Without one the tile shows a cube.
- **The player** opens in the same viewer as a film: the model on a dark stage, details beside it.
  - Drag to turn, scroll or pinch to zoom. The model is framed to fit whatever its real size.
  - A bar like the page's: pause, one button per animation, turn slowly, reset the view, full screen.
    Changing animation blends from one to the next.
  - The names come from the file ("Idle", not "Rest"). More than four animations become a menu that
    opens upward, with a slim scrollbar of its own when it is long; a model with none has only the view buttons.
  - Neutral light and a soft shadow. The page's seabed, specks and pulsing glow are not in the file,
    so they are not here.
- **In an entry**, `![[Menti Elder.glb]]` is only the model, standing on the page: no frame, no
  background, no name and no controls (Elad, 2026-12-26: "just rotate it with the mouse/sliding, no
  UI"). It is turned by dragging it and plays its first animation. The still stands in until the live
  model is ready, which happens as the reader scrolls to it.
- **A plain link** to a model opens it over the page, with the viewer's bar.
- **In a playlist**, a model waits for Next, as a picture does.
- **The AI connector** lists models, with their tags. It does not look at them.

## Phone and desktop

- Desktop: model on the left, details on the right. Phone: model on top, details under it.
- The bar fits a phone with three animations. If the names are too long for it, they become the menu.
- In an entry the model's place is as high as the model itself (at most 20rem, 17rem on a phone), so
  the text sits as close to it as to a picture. The canvas reaches over the text around it, so a model
  that moves or is turned is not cut off, and the light follows the reader so its shadow stays behind it.
- In an entry a sideways drag turns the model and an up or down swipe scrolls the page. The mouse
  wheel and a pinch stay the page's.
- iPhones do not let a page put anything but a film in full screen, so there the button makes the
  player fill the app instead.

## Empty and failing states

- No models: "No 3D models yet."
- Loading shows how much has arrived. If 3D is off in the browser: "This browser cannot show 3D here."
- A file that is not a whole .glb, or that needs parts Frontier cannot open, is refused at upload,
  with the reason.

## Keyboard

- Arrow keys turn, + and - zoom, 0 resets the view, Space pauses. They act only while the model has focus.
- With "reduce motion" set on the device, the model opens paused and does not turn by itself.

## Decisions (recommendation first)

1. **Background: dark in the viewer and on tiles**, as films have. In an entry it is transparent
   (Elad, 2026-12-26).
2. **In entries: live 3D without a press or controls** (Elad, 2026-12-26). It loads only when scrolled to.
3. **Largest file: 50 MB**, as for sound. Every version stays in the library's history. Other option:
   200 MB, as for film.

## Limits

- `.glb` only, not `.gltf` with loose files beside it.
- Meshopt-compressed, WebP and quantized models open (the Menti file needs the last two). Draco and
  KTX2 compression are refused at first, with a message saying to export without them.
- The 3D code (three.js, about 0.7 MB, 180 KB on the wire) is a file of its own. A page runs it only
  when a model is shown; the installed app fetches it with its other files, so it works offline.
- The site's security policy gains `connect-src blob:` (pictures are read out of the file) and
  `script-src 'wasm-unsafe-eval'` (the Meshopt decoder is WebAssembly). Neither lets a script be made
  from text.
- Lights that come in a file are left out: every model is lit the same.
