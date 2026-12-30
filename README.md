# Canvas

A local-first whiteboard built with vanilla TypeScript. The drawing engine uses native SVG and Pointer Events. The first visit opens an editable example. Use **Main menu → New board** for a blank canvas. Click the title to switch, rename, duplicate, or delete boards.

## Run locally

Use Node.js 22.12 or newer and pnpm 12.31.0.

```sh
pnpm install --frozen-lockfile
pnpm start
```

Open [Canvas](http://127.0.0.1:4173/) in a normal browser window. The production build caches the app, drawing engine, and fonts on the first visit. Once the service worker finishes installing, the same address works offline. You can install the app from browsers that offer that option.

## Drawing

Press **?** for shortcuts, **V** to select, **P** to draw, or hold **Space** and drag to pan. Pinch or use **Ctrl/Cmd + scroll** to zoom. Drag a selection handle to resize, use the round handle to rotate, or double-click text to edit it. Hold **Shift** to constrain a shape or add objects to a selection.

Draw an arrow to the edge of a shape to attach it. Draw a frame around objects to move them together. Use **Add to library** in the selection panel to reuse a selection on another board.

## Your data

- Boards, embedded images, and library items live in IndexedDB. Preferences live in local storage. No account or application backend is required.
- Use the same browser profile and address each time. Changing the host or port opens a different storage area. Clearing site data removes local boards.
- **Export → Editable file** downloads an `.excalidraw` backup. Use **Main menu → Import file** or drop a drawing onto the canvas to open it as a new board. PNG and SVG exports are also available. **Ctrl/Cmd + S** flushes local changes and **Ctrl/Cmd + Shift + S** opens export options.
- Concurrent edits in two tabs trigger a warning. Use **Save a copy** to keep both versions. Undo history lasts for the current editing session.

The editor reads and writes the common Excalidraw shapes, paths, arrows, text, images and frames. Keep the original file when importing complex drawings. Fonts, sketch effects, image crops and advanced connector routing can look different. Unsupported element types such as live embeds prevent import.

## Development

```sh
pnpm run dev
pnpm test
```

The development server uses a separate origin and skips the production offline cache. Tests build the app and run Playwright against the production preview. Set `CHROMIUM_PATH` to a browser executable or run `pnpm exec playwright install chromium` if Chromium is unavailable.
