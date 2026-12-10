# Room 01: Claude desktop handoff

This is the exact static app from the private Room 01 v12 playtest, plus its tests and Gabriel’s original Kaizen Agent OS Anti Slop and Visual Auditor skills. Room 01 is separate from SelfState and ELSEWÆR. No personal saves, credentials, hosting metadata or deployment config are included.

## First instruction for Claude
Work with Gabriel in this folder. Open and apply the bundled `.claude/skills/anti-slop/SKILL.md` and `.claude/skills/visual-auditor/SKILL.md`. Keep the existing resident and simulation; this is an interface pass, not a rewrite. Make it feel like you’re visiting a room with a person in it, not monitoring an AI dashboard. The room is the main view. Make calling and listening easy to find. Keep camera and microphone permission explicit, make current call/audio status clear, and move tick counters, confidence, workspace maps and scope traces behind a clearly labeled inspector. Use restrained typography and real app states instead of cards, pills, or filler. Show Gabriel the first before/after locally before widening the redesign. Record what you changed and the rationale.

## Run and verify
- With Python 3, run `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist`, then open http://127.0.0.1:8080/. Do not open index.html as a file; the modules use HTTP.
- With Node.js, run `node --test *.test.mjs`. 80 passed on the delivered baseline. No package install or paid API is required.
- Capture matching before/after screenshots of the main room, answered call and opened inspector in desktop and mobile layouts. Try Mac keyboard/focus, room audio, pause/resume and Continue. Keep phone playback distinct from desktop/mobile emulation.
- Preserve the unified simulation clock with separate sample rates, separate gaze inspector, stereo room monitor, body/reach proof, opt-in devices and saves. Do not send raw world states in place of decoded sensory estimates. Do not imply that the legacy planner is fully isolated. Live model dialogue is not wired; current responses are local. No uploads, key requests, external installs, or deployments as part of this interface task.
- App entry: `dist/index.html`, `dist/embodied.css`, `dist/embodied.mjs`. The playback and stream modules are `dist/room-monitor.mjs` and `dist/sensory-stream.mjs`. `evidence/` contains a simulation trace, not browser or phone screenshots.
- If Gabriel already has a newer Room 01 checkout, compare it read-only before editing and apply the UI pass to that copy. Do not overwrite it with this snapshot or merge the two blindly.

Private playtest source revision: dfd38c27c30d346da629a4d4af8f3deb53f6fda0.
