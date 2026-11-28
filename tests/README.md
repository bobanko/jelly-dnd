# Game verification scripts

Unit tests (`*.test.js`), Playwright browser checks (`browser-*.js`), and browser profiling scripts live here, separate from runtime code.

Run commands from the project root so source-file reads and generated `artifacts/` paths resolve correctly:

```sh
pnpm test
pnpm run test:https
pnpm run test:browser
pnpm run test:editor:browser
pnpm run profile:browser
```

Individual scripts can also be run from the project root:

```sh
node --experimental-vm-modules --import ./tests/setup.js --test tests/progression.test.js
node tests/browser-level-catalog.js
```

Browser checks use the existing server at `http://localhost:3000/`; they do not start one. If it is unavailable, skip browser verification. The static deployment check, `tests/browser-static-host.js`, defaults to the project root for its files and supports `STATIC_GAME_ROOT` for an unpacked release.

Dependencies are installed with pnpm (`pnpm install`, see `docs/development.md`).

`tests/setup.js` preloads campaign maps for Node tests. Gameplay tests use Node VM modules to run each game instance in an isolated context; `pnpm test` includes the required flag. Browser checks use `browser-harness.js` to inspect private module state through test-only instrumentation, without adding debug globals to the shipped game.

`pnpm run test:https` is a separate development-server integration check. It needs OpenSSL and permission to listen on temporary loopback ports; it verifies trusted TLS, certificate reuse and IP renewal, HTTP/HTTPS serving, public CA download and private-key access restrictions. It does not change system trust stores.
