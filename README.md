<div align="center">
  <img src="public/icon.svg" width="100" height="100" align="center" alt="Canvas Logo"> 
  <h1>Canvas</h1>
  <p>A local-first whiteboard built with vanilla TypeScript.</p>
  <img src="docs/canvas.png" alt="Canvas screenshot" />
</div>

## Run locally

Use Node.js 22.12 and pnpm 12.31.0.

```sh
pnpm install --frozen-lockfile
pnpm start
```

Open [Canvas](http://127.0.0.1:4173/) in a normal browser window. The production build caches the app, drawing engine, and fonts on the first visit. Once the service worker finishes installing, the same address works offline. You can install the app from browsers that offer that option.

## WebMCP

Open Canvas in a WebMCP-capable browser connected to your assistant. Use the same browser profile and address where you draw. With local storage available, Canvas registers five tools automatically. Browsers without WebMCP can still use the editor.

## Your data

Boards, embedded images, and library items live in IndexedDB. Preferences live in local storage. No account or application backend is required.

## Development

```sh
pnpm run dev
pnpm test
```

The development server uses a separate origin and skips the production offline cache. Tests build the app and run Playwright against the production preview. Set `CHROMIUM_PATH` to a browser executable or run `pnpm exec playwright install chromium` if Chromium is unavailable.
