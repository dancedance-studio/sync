# superstep Sync

superstep Sync puts the songs from your [superstep](https://dancedance.studio) library into your own StepMania game,
lined up with **your own copy of the music**. superstep makes dance steps; it never sends anyone music.

- It only adds, updates, moves or removes the songs it added itself. Your own song folders are never touched.
- It checks that your music file is the same version as the steps were made for, and lines the steps up with it.
- Addons made by the community can tell it where else your music might be.

Sync runs on the website (Chrome or Edge) and as this open-source desktop app (Windows first). Both share the
packages in this repo. How it works and what is planned: [docs/plan.md](docs/plan.md).

## Download

Get the Windows installer from [dancedance.studio/sync/about](https://dancedance.studio/sync/about) or this repo's
[releases](https://github.com/dancedance-studio/sync/releases).

- **Sync isn't code signed yet.** Windows says the installer comes from an unknown publisher: choose **More info**,
  then **Run anyway**. On a PC with Smart App Control on, Windows blocks it with no **Run anyway**; there, use Sync in
  the browser on [superstep](https://dancedance.studio) (Chrome or Edge). We plan to apply for code signing
  again. More in the [code signing policy](docs/code-signing-policy.md).
- **Check your download:** every release is built in public GitHub Actions from a tagged commit of this repo, and from
  0.1.0 on each release lists the SHA-256 of its files in `SHA256SUMS.txt`.
  [How to compare them](docs/code-signing-policy.md#check-a-download).
- **Privacy:** [what Sync sends, and where](docs/privacy.md).

## Build it

You need Node 22 or newer, and pnpm. Run `corepack enable` once to get the pnpm version this repo pins. On Windows,
that needs an admin terminal.

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
```

## Packages

| Folder | What it is |
|---|---|
| `packages/sync-core` | The sync engine: plain TypeScript, no DOM or Node APIs; everything outside goes through ports |
| `packages/sync-ui` | The Sync screens as React components, shared by the website and the desktop app |
| `apps/desktop` | The Windows app (Electron): the game's Songs folder, music folders, tray and background sync |

To see every screen with made-up data, run `pnpm --filter @dancedance/sync-ui preview` and open the address it prints.
The desktop app (`apps/desktop`) comes with task 11.

## Run the desktop app

```bash
pnpm --filter @dancedance/desktop start
```

To try it against a superstep site on your own computer, set `DANCEDANCE_SITE_URL` (for example
`http://127.0.0.1:8787`). `DANCEDANCE_USER_DATA_DIR` keeps a test run's settings apart from your real ones, and
`DANCEDANCE_LOG_STATE=1` prints one line per change (never the sign-in token), and one per step of a link job from the
website (its id and status, never the link).

## Links from the website

The website's "Open in Sync app" opens `dancedance-sync://generators/make?title=…&artist=…&wanted=…&party=…`: Sync
comes to the front on Generators › Make a song, already searching your music folders for that song (a sign-in or a
game comes first when they are missing). `wanted` (the Wanted request) and `party` (the party list) stay with the song's
job on your computer. Sync reads only this one address and these four parts, and ignores any other link. The installer
registers the scheme; to try it from a development run, start it from `apps/desktop` with the link as an argument
(`pnpm exec electron . "dancedance-sync://generators/make?title=Neon+Rain"`), or set `DANCEDANCE_REGISTER_LINKS=1` once to make
links in your browser open the development copy.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
