# Sparky worker

This worker gives Sparky his brain. It calls Groq with a free key. All keys and the app password stay in Cloudflare as Worker secrets. Never put them in a file.

Files in this folder:

- `index.js`: the main worker. Chat, login, memory and Build mode.
- `apps.js`: read only Gmail and GitHub helpers.
- `teach.js`: teacher lessons. Saves good answers and reuses them in chat.
- `schema.sql`: the database tables.

## Secrets

Set these in the Cloudflare dashboard (Worker sparky -> Settings -> Variables and Secrets -> Add) or with wrangler:

- GROQ_API_KEY: free key from https://console.groq.com/keys
- GITHUB_TOKEN: fine-grained token with Contents read and write on MuhammadHadi1111/sparky-builds (needed for Build mode).
- SPARKY_PASSWORD: the one password for the whole app. The page asks for it once per device.
- GITHUB_READ_TOKEN: fine-grained token with read only access for GitHub apps (see below).
- GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET: from Google Cloud (see below).

With wrangler:

```
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put SPARKY_PASSWORD
npx wrangler secret put GITHUB_READ_TOKEN
npx wrangler secret put GMAIL_CLIENT_ID
npx wrangler secret put GMAIL_CLIENT_SECRET
npx wrangler deploy
```

## Memory database (D1)

Sparky keeps small memory notes in a free Cloudflare D1 database named `sparky-db`.

1. In the Cloudflare dashboard open Storage and Databases -> D1 -> Create database. Name it `sparky-db`.
2. Open `sparky-db` -> Console. Copy the text of `worker/schema.sql`, paste it and run it. This makes the `memory`, `app_tokens` and `lessons` tables. Each block uses `CREATE TABLE IF NOT EXISTS`, so it is safe to run again. You can also run only the new blocks in the Apps and Teach sections below.
3. Open Worker `sparky` -> Settings -> Bindings -> Add -> D1 database. Set the variable name to `DB` and pick `sparky-db`. Save.
4. Run `npx wrangler deploy` again after you change a secret or a binding.

You can also make the table from the worker folder:

```
npx wrangler d1 execute sparky-db --remote --file schema.sql
```

Optional: add a Worker variable or secret named `GROQ_MODEL` to pick one model. If it is not set, the worker picks a free Groq model by itself.

## Apps: Gmail and GitHub (read only)

Sparky can read your Gmail and GitHub inside chat. He can only read. He never sends, deletes, archives or changes anything.

Ask him in chat, for example:
- "show my last 3 emails"
- "any unread mail from GitHub?"
- "list my GitHub repos"
- "show open issues on my MyGuard repo"
- "read README of sparky"

You can also use plain commands: `/gmail 3`, `/gmail unread`, `/gmail read EMAIL_ID`, `/github repos`, `/github issues MyGuard`, `/github read sparky README.md`.

### 1. GitHub read token

1. On your phone open https://github.com/settings/personal-access-tokens/new in Chrome.
2. Token name: `sparky-read`. Pick an expiration date you will remember.
3. Repository access: Only select repositories. Pick `sparky`, `MyGuard` and any other repo you want Sparky to read.
4. Permissions: Repository permissions -> Contents: Read only. Issues: Read only. Metadata: Read only (it is already on).
5. Tap Generate token and copy it.
6. In Cloudflare open Worker `sparky` -> Settings -> Variables and Secrets -> Add. Type: Secret. Key - `GITHUB_READ_TOKEN`. Value - paste the token. Save.

### 2. Gmail keys (Google Cloud)

1. On your phone open https://console.cloud.google.com in Chrome. Tap the three dots menu and turn on Desktop site.
2. Tap the project list at the top and make a new project. Name it `sparky`.
3. Open APIs and Services -> Library. Search for Gmail API and tap Enable.
4. Open APIs and Services -> OAuth consent screen. Choose External. Fill App name `Sparky` and your email. Save.
5. Add yourself as a test user: OAuth consent screen -> Audience (or Test users) -> Add users -> your Gmail address. Save.
6. Open APIs and Services -> Credentials -> Create credentials -> OAuth client ID. Application type: Web application. Name: `Sparky`.
7. In Authorized redirect URIs tap Add URI and paste exactly:
   `https://sparky.muhammadfha86.workers.dev/api/apps/gmail/callback`
8. Tap Create. Copy the Client ID and Client secret.
9. In Cloudflare open Worker `sparky` -> Settings -> Variables and Secrets -> Add. Add two Secrets, one at a time:
   - Key - `GMAIL_CLIENT_ID`. Value - the Client ID.
   - Key - `GMAIL_CLIENT_SECRET`. Value - the Client secret.
10. Deploy the worker again by hand. Cloudflare needs the new secrets.

### 3. Run the new SQL in D1

1. In Cloudflare open Storage and Databases -> D1 -> `sparky-db` -> Console.
2. Paste this one block and run it:

```sql
CREATE TABLE IF NOT EXISTS app_tokens (
  provider TEXT PRIMARY KEY,
  refresh_token TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

### 4. Connect Gmail in Sparky

1. Open https://muhammadhadi1111.github.io/sparky/ and unlock.
2. Tap Apps. Gmail shows Not connected. Tap Connect Gmail.
3. Pick your Google account and tap Allow. Wait for the page that says Gmail is connected.
4. Open Apps again and check that Gmail shows Connected.

Note: while the Google app is in Testing mode, Google can stop the token after 7 days. If Gmail stops working, open Apps and tap Connect Gmail again. To stop this, publish the app in Google Cloud (OAuth consent screen -> Publish app). Do not pay for anything.

### 5. Test

In chat send `/github repos`. You should see your repo names. Then send `/gmail 3`. You should see your last 3 emails.

The Gmail refresh token is stored in the `app_tokens` table. It never goes to the page. The build token `GITHUB_TOKEN` is not used for these reads. Sparky only calls Gmail and GitHub with GET requests.

### Not included

- Sparky cannot send, delete, archive or change email or GitHub data. Read only.
- Sparky does not download attachments.
- Instagram and other apps come later.

## Teach: save good answers

Sparky can learn from a good answer you copied from Claude, ChatGPT or Void. You paste the question and the answer. Sparky saves it as a lesson. Later, when you chat in chat, code help or lessons mode, Sparky finds the most relevant saved lessons with a simple keyword match on your question and adds the top 3 to his instructions.

1. In Cloudflare open Storage and Databases -> D1 -> `sparky-db` -> Console.
2. Paste this block and run it:

```sql
CREATE TABLE IF NOT EXISTS lessons (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  created_at TEXT NOT NULL
);
```

3. Deploy the worker again by hand. Cloudflare needs the new `teach.js` file.
4. Open https://muhammadhadi1111.github.io/sparky/ and unlock. Open the page once online so the new files load.
5. Tap Teach.
6. Write the question you asked in the first box.
7. Paste the good answer in the big box.
8. Tap Save lesson. The lesson shows in the list above.
9. To remove a lesson, tap Delete next to it.
10. Go back to Chat and ask a similar question. Sparky uses the lesson when it fits.

Limits: question up to 500 characters, answer up to 6000 characters, up to 100 lessons. Private details like passwords, keys and phone numbers are blocked before saving. Lessons stay in your own D1 database. No other service is used.

## Build mode

In Build mode Sparky writes small web apps to `MuhammadHadi1111/sparky-builds` (or the repo in the optional Worker variable `GITHUB_BUILD_REPO`, branch `GITHUB_BUILD_BRANCH`, default `main`).

- A new idea makes a new folder `<name>-<4 chars>` and a new live link.
- To change an existing build, name it in your message, for example "add touch controls to space-shooter" or "change the colors of my tip calculator". Sparky loads that folder's files, changes only the changed files in the same folder, and keeps the same link.
- If the build is not clear, Sparky asks which one you mean and lists the folder names and titles. It does not guess.
- One build request has a time budget of about 130 seconds. The page waits about 150 seconds. If time runs out, the worker sends a plain message and the page says the build may still finish in the cloud.
- Optional Worker variable `BUILD_BUDGET_MS` can lower the build time budget (500 to 135000 ms). Do not raise it above 135000 ms.

## Routes

- GET /health: open. Shows ok, keySet, buildReady, gmailSet, githubReadSet and passwordSet.
- POST /api/login: body {"passwordHash": "<sha-256 hex of sparky-login-v1:password>"}. Returns a signed token.
- POST /api/chat: needs header X-Sparky-Token. Body {mode, messages}.
- GET /api/memory: needs header X-Sparky-Token. Lists notes.
- POST /api/memory: needs header X-Sparky-Token. Body {title, text}.
- DELETE /api/memory?id=...: needs header X-Sparky-Token. Deletes one note.
- GET /api/apps/status: needs header X-Sparky-Token. Shows if Gmail and GitHub are connected.
- GET /api/apps/gmail/start: needs header X-Sparky-Token. Returns the Google sign in link.
- GET /api/apps/gmail/callback: called by Google. It needs no app header. It is guarded by a signed state that only the worker can make, and it only lasts 10 minutes.
- GET /api/teach: needs header X-Sparky-Token. Lists saved lessons.
- POST /api/teach: needs header X-Sparky-Token. Body {question, answer}. Saves one lesson.
- DELETE /api/teach/:id: needs header X-Sparky-Token. Deletes one lesson.

The page talks to `https://sparky.muhammadfha86.workers.dev`.

## Page files and offline cache

The page lives in the repo root: `index.html`, `style.css`, `history.js`, `app.js`, `manifest.webmanifest`, `sw.js` and the icons.

- `sw.js` is the service worker. It caches the page files so Sparky opens with no internet. Answers still need the internet.
- Change `CACHE_NAME` in `sw.js` (for example `sparky-v3`) when you change a page file. The browser then loads the new files.
- Chat history is saved on the device in localStorage under `sparky_history`, one list per mode, newest 60 messages each. The Clear chat button wipes it after one confirm.
- The password token stays in memory only and is lost when the app closes, so the lock shows on every open. The password itself is never saved on the device.
