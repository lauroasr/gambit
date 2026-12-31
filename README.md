# Gambit

3D chess for phones and desktops. Play the computer at three levels, invite a friend with a link, or share one device. In English and Brazilian Portuguese.

**[Play it now](https://lauroasr.github.io/gambit/)**

<img src="docs/gambit.webp" width="100%" alt="Half a minute of Gambit: a dragon breathes fire, a witch casts a spell, and the pieces fight on the board">

![A game in the witchcraft style, with a dragon flying around the board](docs/witchcraft.jpg)

Whoever creates a game sets the rules:

- **Time for each player**, for the whole game.
- **Time for each turn**, from 15 seconds to 5 minutes, alone or together with the other limit. Whoever runs out of either one loses. This is an old idea in chess: correspondence games allow a number of days for each move, and "ten seconds a move" is a classic club format.
- **Danger tips**, on or off.

There are two looks: classic, and a witchcraft style with dragons, wizards and spells. A friend you invite starts with your witchcraft, and can change it in the settings.

| Classic | On a phone |
| --- | --- |
| ![The classic gold and black set](docs/classic.jpg) | ![The witchcraft style on a phone](docs/phone.jpg) |

In the witchcraft style, pawns are cauldrons, knights are dragons, bishops are wizards, rooks are enchanted towers, the queen is a witch and the king is a sorcerer. Now and then the dragon that circles the table breathes fire, and the witch casts a spell, flies a loop or cackles.

![The witchcraft pieces in both colours](docs/pieces.jpg)

| The dragon | The witch |
| --- | --- |
| ![The dragon breathing fire](docs/dragon.jpg) | ![The witch casting a spell](docs/witch.jpg) |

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

The menu and the settings show the version from `package.json`. Raise it with each release: `npm version minor --no-git-tag-version` (or `patch`).

## How it works

- `src/game`: rules (chess.js), clocks, and the plain-language explanations.
- `src/ai`: a small alpha-beta engine that runs in a Web Worker. Levels are set in `LEVELS` in `search.ts`.
- `src/scene`: the three.js board, pieces, animation and tap handling. Every model and texture is generated in code. `pieces.ts` holds the classic set, `enchanted.ts` the witchcraft one, and `ambience.ts` what flies around it (`dragon.ts`, `witch.ts`).
- `src/net`: online play.
- `src/i18n.ts`: every text, in both languages.

### Online play

There is no game server. The invite link carries a random secret after the `#`. Both phones derive a channel name and an AES-GCM key from it, and exchange encrypted snapshots of the game through two public MQTT brokers (EMQX and HiveMQ). Either broker alone is enough. A third person who opens the link watches. If the friend is away for a while, the host is asked whether that visitor may take the seat, which also covers a friend who comes back in another browser.

Each phone measures its own player's moves and sends the times along, so clocks need not agree. A player whose time runs out, for the game or for a turn, says so; if they are gone, the other side claims the win after ten more seconds, and gives it back if a move made in time still arrives.

The brokers are free public services with no uptime promise. To use your own, change `BROKERS` in `src/net/relay.ts`.

Anyone with the link can read the game, and the first person to open it takes the seat, so send it only to the person you want to play. Everyone with the link shares one key, so a watcher with a modified client could pose as a player; that would need signing keys per player.

## License

[MIT](LICENSE): use it as you like, and keep the copyright notice.
