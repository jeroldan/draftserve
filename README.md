# Draft§erve

> [!IMPORTANT]
> **Beta.** Draft§erve is in beta and is in active development. Features, settings and file formats can
> change between versions. Please report problems in the
> [Issues](https://github.com/jeroldan/draftserve/issues) tab.

Draft§erve is a private spelling, grammar and punctuation checker for Firefox and Chrome, by Atømiq.

Privacy comes first: Draft§erve sends your text only to an AI server that you choose, for example a server on
your own network. Cloud AI services are an option, not a requirement.

This project is the free, open-source browser extension (Apache License 2.0).

## What works now

- **Grammar Checker:** runs in the browser, with no server. Its engine is included as a built WebAssembly
  file (`extension/packages/engine-wasm/`).
- **Spelling and AI checks:** today, these need Draft§erve Desktop, a separate program for Windows that is
  sold apart. Work is in progress so that the extension does spelling and AI checks alone, with your own AI
  server.
- **Draft§erve Desktop (optional):** when it is installed, the extension connects to it and keeps your
  dictionary, ignored findings and settings the same in all your browsers.

## Project layout

| Folder | What it has |
|---|---|
| `extension/packages/plugin/` | The extension: background, content script, toolbar panel, Settings |
| `extension/packages/page/` | The underlines and cards in the page |
| `extension/packages/engine/` | Sentence splitting and the request shapes |
| `extension/packages/engine-wasm/` | The built Grammar Checker engine (WebAssembly) |
| `extension/packages/grammar/rules/` | The Grammar Checker's rules and the Moby word list |
| `extension/scripts/` | Release and logo scripts |
| `images/logo/` | The logo designs |
| `testing/unit/` | Unit tests (Vitest) |

## Build

<div style="background-color: #f3f4f6; color: #242424; border-left: 6px solid #6b7280; padding: 16px 20px; border-radius: 8px; margin: 20px 0;">

### Build both browsers

You need Node.js and pnpm 9 (`corepack enable` gives pnpm).

1. Get the dependencies:

   ```sh
   cd extension
   pnpm install
   ```

2. Build:

   ```sh
   pnpm build:firefox   # into extension/packages/plugin/build/
   pnpm build:chrome    # into extension/packages/plugin/build-chrome/
   ```

</div>

## Load the extension

<div style="background-color: #fff3e0; color: #242424; border-left: 6px solid #ef8c00; padding: 16px 20px; border-radius: 8px; margin: 20px 0;">

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on**.
3. Select `extension/packages/plugin/build/manifest.json`.

Firefox removes a temporary add-on when it closes. For a copy that stays, the add-on must be signed by
Mozilla (`extension/scripts/sign-firefox.sh`).

</div>

<div style="background-color: #eaf4ff; color: #242424; border-left: 6px solid #4285f4; padding: 16px 20px; border-radius: 8px; margin: 20px 0;">

### Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Select the folder `extension/packages/plugin/build-chrome`.

</div>

## Your own release settings (optional)

The build reads settings that belong only to your own copies from `~/.config/draftserve/release.json`. This
file is outside the project and is never committed. Without it, the build has no update address and no
fixed Chrome ID. The fields are described in `extension/packages/plugin/localConfig.ts`.

## Test

<div style="background-color: #f3f4f6; color: #242424; border-left: 6px solid #6b7280; padding: 16px 20px; border-radius: 8px; margin: 20px 0;">

### Run the unit tests

```sh
cd testing
npm install
npm run test:unit
```

</div>

## License

Apache License 2.0. See `LICENSE` and `NOTICE`.
