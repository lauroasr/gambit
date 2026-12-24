# Gambit

Start with `README.md`. This file holds only what the project cannot show you.

**Keep it that way:** add a line only if it is critical and either cannot be found by looking or takes many turns to work out. Be brief, and delete what stops being true.

- **Live at https://lauroasr.github.io/gambit/.** A push to `main` publishes it, so ask the user first. The repo is public: no personal details in files or commits.
- **Raise `version` in `package.json` with each publish.** Players see it in the menu.
- **Players keep old versions.** Tabs stay open, games are saved on devices, and brokers hold snapshots for 3 days. New code must still read old saves (`gambit.save`) and old online snapshots.
- **To see or drive the game,** use Playwright with `window.gambit` (the running `App`). The board is one canvas, so find squares with `stage.squareOnScreen`. `e2e/table.ts` has ready helpers.
- **`npm run e2e` takes about 5 minutes.** Run parts with `-g`. It reuses whatever is on port 4179 without rebuilding, so stop old servers first. Set `GAMBIT_URL` to the live address to test the published site.
- **Code rules:** a concise JSDoc on methods, for what the signature does not say. Never `any` or `eslint-disable`. Run lint and unit tests before calling work done.
- **Known gaps:** the board has no keyboard or screen reader support. Battery-saver mode, waking from sleep and iPhone sound were only simulated, never tried on a real phone.
