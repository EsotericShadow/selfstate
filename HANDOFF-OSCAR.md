# Room 01 handoff for Oscar (9 Dec 2026, late)

Paste this whole file into Oscar's workspace. Project: `/Volumes/T7/Room01-interface-pass` on Gabe's Mac mini.

## What Gabe wants next
His resident runs **on the Mac mini, not in a browser tab**, and Gabe watches and talks to the same resident from his phone, anywhere, over **Tailscale** (already installed on the Mac and phone). No screen sharing, no cloud, no deploys.

## Rules
- **OpenAI key:** Mac Keychain item `room01-openai` (or the `OPENAI_API_KEY` environment variable). Never put it in chat, source, logs or browser code. Gabe stores it himself with `security add-generic-password -a "$USER" -s room01-openai -w`. It isn't stored yet: the check found no key.
- **Spending:** don't change billing. Gabe asked for no Room 01 call caps. Caps are already off by default (optional env limits remain), and background thoughts are on by default.
- **Hosting:** no Vercel and no public hosting. Work locally only.
- **Deleting:** don't delete files on the T7. The shell can't delete there anyway; overwrite in place.

## State now (all on the T7, 105 tests pass: `node --test *.test.mjs`)
- **Run:** `node serve.mjs`, then open http://127.0.0.1:8080/. `node tools/mind-check.mjs` makes exactly one real reply call to verify the key and link.
- **Body:** MakeHuman GLB (`dist/models/resident.glb`) with a 163-bone rig. `dist/resident-rig.mjs` is the single pose function, used by the renderer (`resident-model.mjs`) and by touch.
- **Touch:** `dist/body-touch.mjs` builds 3,063 receptor patches from the same GLB the renderer draws and clips the posed triangles against furniture and floor. Felt contact equals drawn contact (`touch.test.mjs`). It's registered with `useTouchBody()` in `dist/body-nerves.mjs` and costs about 0.4 ms per tick.
- **Mind:** subconscious at 10 Hz, local (`dist/subconscious.mjs`). Foreground thoughts and replies go through `serve.mjs` to the OpenAI Responses API (model `gpt-6-luna`, `store:false`).
- **The problem to solve:** the sim, senses, mind and talk pipeline all live inside `dist/embodied.mjs` (the page). So a phone only gets its own separate copy of him.

## The build: host him on the Mac
Two draft files are in `oscar-wip/`. They are written but **not wired in or tested**.

**1. `dist/runtime.mjs` (draft):** everything that changes him, moved out of `embodied.mjs` with no browser code. It covers:
- the 60 Hz tick (trained controller and stepLife), touch, senses, subconscious and thought triggers;
- the plan broker, call and talk pipeline, autonomous speech, interventions, import and reset.

Its API: `createRuntime({state, saved, weights, touch, mind})`, plus:
- `tick()` and `command(op, args)`;
- `frame()`, a compact JSON of body, objects, room and call, sent about 15 times a second;
- `summary()`, sent about once a second: action, activity text, chat, thoughts, train;
- `detail()` for the inspector;
- `save()` and `on(listener)`.

**2. `mind-host.mjs` (draft):** the model link pulled out of `serve.mjs`. `modelLink.request(kind, packet)` keeps the same rules as the HTTP endpoint, and `modelLink.mind` is the adapter `runtime.mjs` expects.

**3. Still to write in `serve.mjs`:**
- **Setup:** use `mind-host.mjs`, build the touch body from `dist/models/resident.glb` (`createTouchBody(readFileSync(...))`) and load `dist/checkpoint.json`.
- **Saving:** load and save `.room01-life.json` and `.room01-mind.json` (atomic writes every 2 s, and on SIGINT/SIGTERM).
- **Tick:** call `runtime.tick()` on a 16 ms interval.
- **`GET /api/room/live`:** Server-Sent Events carrying `frame` (15 Hz), `summary` (1 Hz) and events (`reply`, `thought`, `chat`, `call`, `beat`). `?touch=1` adds contact patches.
- **`POST /api/room/act`:** JSON `{op, ...}` for talk, call, signal, intervene, move, lungs, pause, forget, reset and import.
- **`GET /api/room/detail`:** for the inspector, at 1 Hz while it's open.
- **Request checks:** the server stays bound to `127.0.0.1`. For POSTs, allow same-origin only, where Origin equals the request's Host, including the Tailscale `*.ts.net` name. Optionally require the `Tailscale-User-Login` header on non-localhost requests.

**4. `dist/embodied.mjs` becomes a viewer:**
- **Remove** the local sim, sensors, mind and broker.
- **Keep a mirror `s`:** merge `frame` and `summary` into it, so `draw()`, `updatePresence()`, `syncCall()` and the inspector keep working on it unchanged.
- **Interpolate** body x, z, yaw and head between the last two frames, rendering about 80 ms behind, for smooth motion.
- **Send** every button, talk, call, camera signal (`feedCamera`) and move to `/api/room/act`.
- **On `reply` events:** show the chat, speak if Speak is on, and animate the mouth (`talkingUntil`).
- **First connect:** if the server reports `fresh: true` and this browser has a save (localStorage `room01.apartment.v1`, plus `room01.subconscious.v1:<id>` and `room01.thoughts.v1:<id>`), POST `op: 'import'` once. That moves his existing life to the Mac.
- **Eyes page:** keep the BroadcastChannel post from the mirror so `eyes.html` still works on that device.
- **No host reachable:** show "Start him on the Mac: node serve.mjs".

**5. Phone access** (put this in START-HERE.md for Gabe):
```
node serve.mjs                      # on the Mac; keep it running
tailscale serve --bg 8080           # once; serves https://<mac-name>.<tailnet>.ts.net to his tailnet only
```
On the phone, open the `https://...ts.net` address. It's HTTPS, so the phone's mic and camera work for calls. Keep the Mac awake with `caffeinate -dis`, or turn off sleep in System Settings. The browser no longer needs to stay in front.

**6. Tests:**
- Runtime ticks in Node and two viewers see the same step.
- Talk from one viewer appears in the other.
- Restarting the server keeps his state.
- Import works once, onto a fresh resident only.
- Cross-origin POSTs are refused.
- A phone-size screenshot (390×844).

**Data budget:** round numbers to 4 decimals and drop `body.grip`. Send objects only when they change. The target is about 10 KB/s per viewer, so cellular is fine.

## After that (Gabe's list, in order)
1. **Whole-body reach planning.** The planner checks only the arm against furniture. At the lowered-table test it crouches him at the edge, his chest grazes it, and the forearm reflex maxes out (12 cm lift) and still touches. Before committing to a posture, pose his body with `touch.poser` and reject postures where non-arm parts go into solids.
2. **Vision eye position.** In lowered stances his drawn eyes differ from the sim's eye model (crouch: drawn 0.90 m high and 32 cm forward; sim 0.87 m and 23 cm). Make `eyePose` use the rig's eyes.
3. **Old hand solver.** Fingertip pushes on the table still come from `table-physics.mjs` (procedural hand). Move it onto the GLB fingers.
4. **The house.** Gabe chose this look and scope:
   - Room in a warm realistic look: real lights, soft shadows, wood, plaster and fabric, full walls and a door, daylight moving through the window.
   - A yard with trees and dirt he can touch, and an upstairs. Both must be real places in the sim; the trained controller stays unchanged.
   - Wildlife he perceives through sight and hearing: ravens, songbirds, deer, a squirrel.

Details of every pass: `CHANGES-2026-12-09.md`. Mind and key setup: `MIND.md`.
