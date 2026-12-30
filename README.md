# Canvas

A local-first whiteboard built with React, TypeScript, and the Excalidraw editor. The first visit opens an editable example. Use **Main menu → New board** for a blank canvas. Click the title to switch, rename, duplicate, or delete boards.

## Run locally

Use Node.js 22.12 or newer and npm.

```sh
npm ci
npm start
```

Open [Canvas](http://127.0.0.1:4173/) in a normal browser window. The production build caches the app, drawing engine, and fonts on the first visit. Once the service worker finishes installing, the same address works offline. You can install the app from browsers that offer that option.

## Your data

- Boards, embedded images, and library items live in IndexedDB. Preferences live in local storage. No account or application backend is required.
- Use the same browser profile and address each time. Changing the host or port opens a different storage area. Clearing site data removes local boards.
- **Export → Editable file** downloads an `.excalidraw` backup. Use **Main menu → Import file** or drop a drawing onto the canvas to open it as a new board. PNG and SVG exports are also available.
- Concurrent edits in two tabs trigger a warning. Use **Save a copy** to keep both versions. Undo history lasts for the current editing session.

## Development

```sh
npm run dev
npm test
```

The development server uses a separate origin and skips the production offline cache. Tests build the app and run Playwright against the production preview. Set `CHROMIUM_PATH` to a browser executable or run `npx playwright install chromium` if Chromium is unavailable.

Press **?** for shortcuts, **V** to select, **P** to draw, or hold **Space** and drag to pan. **Ctrl/Cmd + S** flushes local changes and **Ctrl/Cmd + Shift + S** opens export options.
