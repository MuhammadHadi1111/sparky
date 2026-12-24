# Sparky worker

This worker gives Sparky his brain. It calls Groq with a free key. The key stays in Cloudflare as a Worker secret. Never put the key in a file.

1. Make a free key at https://console.groq.com/keys
2. Open this `worker` folder and run these 2 commands. When the first command asks for the value, paste the key.

```
npx wrangler secret put GROQ_API_KEY
npx wrangler deploy
```

The page talks to `https://sparky.muhammadfha86.workers.dev/api/chat`.

Optional: add a Worker variable or secret named `GROQ_MODEL` to pick one model. If it is not set, the worker picks a free Groq model by itself.
