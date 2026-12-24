# Gambit

3D chess for phones and desktops. Play the computer at three levels, invite a friend with a link, or share one device. In English and Brazilian Portuguese.

## Run it

```bash
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run build` | Type-checks and builds to `dist/` |
| `npm run lint` | Lints |
| `npm test` | Unit tests: rules, AI, translations, online protocol |
| `npm run e2e` | Browser tests, including a real online game (`npx playwright install chromium` first) |
| `npm run tournament -- medium hard 6` | Plays two AI levels against each other, after changing the engine |

Every push to `main` is checked and published by `.github/workflows/deploy.yml`.

## How it works

- `src/game`: rules (chess.js) and the plain-language explanations.
- `src/ai`: a small alpha-beta engine that runs in a Web Worker. Levels are set in `LEVELS` in `search.ts`.
- `src/scene`: the three.js board, pieces, animation and tap handling. Every model and texture is generated in code.
- `src/net`: online play.
- `src/i18n.ts`: every text, in both languages.

### Online play

There is no game server. The invite link carries a random secret after the `#`. Both phones derive a channel name and an AES-GCM key from it, and exchange encrypted snapshots of the game through two public MQTT brokers (EMQX and HiveMQ). Either broker alone is enough. A third person who opens the link watches. If the friend is away for a while, the host is asked whether that visitor may take the seat, which also covers a friend who comes back in another browser.

The brokers are free public services with no uptime promise. To use your own, change `BROKERS` in `src/net/relay.ts`.

Anyone with the link can read the game, and the first person to open it takes the seat, so send it only to the person you want to play. Everyone with the link shares one key, so a watcher with a modified client could pose as a player; that would need signing keys per player.
