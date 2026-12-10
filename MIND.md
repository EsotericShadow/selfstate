# Room 01 mind link

His mind has two layers.

- **Subconscious train of thought** (`dist/subconscious.mjs`). It runs in the page, one beat every 0.1 s of sim time, and never calls a model. Each beat, attention settles on the strongest concern that hasn't just been visited: a drive (thirst, hunger, fatigue, bladder, stress, boredom), what he is doing, something his eyes, ears or skin picked up, or the call. It leaves a short fragment. The train is saved in this browser per resident, so it carries on after a reload.
- **Foreground thoughts** (GPT-6 Luna through `serve.mjs`). These come when something warrants one: he starts something new, the call changes, his attention lands on something strong, or 40 s pass quietly. Never more than one every 6 s. The model reads the latest stretch of his train, his body signals in words, what his senses report, what he's doing and his last few thoughts.

On calls, the model writes his replies from what he senses and remembers. The simulation still decides everything he does: action requests go through the plan broker, and the local resolver still handles clarifications ("Which should I pick up?") and refusals. If the mind server isn't running, or a model call fails or times out, he falls back to the old local replies.

The thought stream stays text only and separate from the conversation. Thoughts are never added to the call transcript or to call memory.

## Run it with your key

1. Store the Room 01 project key in your Mac's Keychain once. Run this, then paste the key when it asks. The key is not shown and does not go into your shell history.
   ```
   security add-generic-password -a "$USER" -s room01-openai -w
   ```
2. Start the room with the mind server (Node 18 or later):
   ```
   cd /Volumes/T7/Room01-interface-pass
   node serve.mjs
   ```
3. Open http://127.0.0.1:8080/. The Inspector's Mind section shows whether the link is ready and how many calls and tokens have been used this run and today.

Background thoughts are on and nothing is capped by default: he thinks as often as he has thoughts, and your OpenAI account's billing settings are the only limit. Usage is counted per day in `.mind-usage.json` and shown in the inspector. To check the link with exactly one paid call first: `node tools/mind-check.mjs`.

The server reads `OPENAI_API_KEY` from the environment first, then the Keychain item `room01-openai`. The key stays inside the server process. It is never sent to the page, written to a log, or stored in this folder. Only pages served from `127.0.0.1` or `localhost` on that port can use the link; any other website is refused.

To remove the key later: `security delete-generic-password -s room01-openai`.

## Settings

| Variable | Default | What it does |
|---|---|---|
| `PORT` | 8080 | Server port |
| `ROOM01_MODEL` | `gpt-6-luna` | Model for thoughts (and replies, unless the next one is set) |
| `ROOM01_REPLY_MODEL` | same as above | Model for call replies, for example `gpt-6.1-terra` |
| `ROOM01_THOUGHTS` | on | `off` means only replies to you call the model |
| `ROOM01_MAX_CALLS` | no limit | Optional: model calls allowed per server run |
| `ROOM01_DAILY_CALLS` | no limit | Optional: model calls per day, counted across restarts |
| `ROOM01_DAILY_TOKENS` | no limit | Optional: tokens per day (in plus out, as OpenAI reports them), counted across restarts |
| `ROOM01_USAGE_FILE` | `.mind-usage.json` | Where today's count is kept (a date and two numbers) |

If you set a limit, it is checked at the moment a call is counted, so two requests arriving together can't both slip under it. A call that times out is counted at the most it could have used.

## Cost

GPT-6 Luna is listed at $0.10 per million input tokens and $0.50 per million output tokens (OpenAI model page, checked 9 Dec 2026). A thought sends roughly 700 tokens and gets back about 30, so about $0.0001 each. At the fastest rate (one every 6 s) that is about 5 cents an hour; typical use is nearer 1 to 2 cents an hour. With no limits set, the worst case is one thought every 6 seconds, about 5 cents an hour at these prices. Billing settings are not touched.

## Without a key

`node serve.mjs` still serves the room. The subconscious train runs, foreground thoughts stay off, and replies use the old local logic. The plain `python3 -m http.server` route also works, with the same limits.
