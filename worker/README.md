# Sparky worker

This worker gives Sparky his brain. It calls Groq with a free key. All keys and the app password stay in Cloudflare as Worker secrets. Never put them in a file.

## Secrets

Set these in the Cloudflare dashboard (Worker sparky -> Settings -> Variables and Secrets -> Add) or with wrangler:

- GROQ_API_KEY: free key from https://console.groq.com/keys
- GITHUB_TOKEN: fine-grained token with Contents read and write on MuhammadHadi1111/sparky-builds (needed for Build mode).
- SPARKY_PASSWORD: the one password for the whole app. The page asks for it once per device.

With wrangler:

```
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put SPARKY_PASSWORD
npx wrangler deploy
```

## Memory database (D1)

Sparky keeps small memory notes in a free Cloudflare D1 database named `sparky-db`.

1. In the Cloudflare dashboard open Storage and Databases -> D1 -> Create database. Name it `sparky-db`.
2. Open `sparky-db` -> Console. Copy the text of `worker/schema.sql`, paste it and run it. This makes the `memory` table.
3. Open Worker `sparky` -> Settings -> Bindings -> Add -> D1 database. Set the variable name to `DB` and pick `sparky-db`. Save.
4. Run `npx wrangler deploy` again after you change a secret or a binding.

You can also make the table from the worker folder:

```
npx wrangler d1 execute sparky-db --remote --file schema.sql
```

Optional: add a Worker variable or secret named `GROQ_MODEL` to pick one model. If it is not set, the worker picks a free Groq model by itself.

## Routes

- GET /health: open. Shows ok, keySet, buildReady and passwordSet.
- POST /api/login: body {"password": "..."}. Returns a signed token.
- POST /api/chat: needs header X-Sparky-Token. Body {mode, messages}.
- GET /api/memory: needs header X-Sparky-Token. Lists notes.
- POST /api/memory: needs header X-Sparky-Token. Body {title, text}.
- DELETE /api/memory?id=...: needs header X-Sparky-Token. Deletes one note.

The page talks to `https://sparky.muhammadfha86.workers.dev`.

## Page files and offline cache

The page lives in the repo root: `index.html`, `style.css`, `history.js`, `app.js`, `manifest.webmanifest`, `sw.js` and the icons.

- `sw.js` is the service worker. It caches the page files so Sparky opens with no internet. Answers still need the internet.
- Change `CACHE_NAME` in `sw.js` (for example `sparky-v2`) when you change a page file. The browser then loads the new files.
- Chat history is saved on the device in localStorage under `sparky_history`, one list per mode, newest 60 messages each. The Clear chat button wipes it after one confirm.
- The password token stays in localStorage under `sparky_token`. The password itself is never saved on the device.
