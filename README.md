# <img src="public/icon.svg" width="40" height="40" align="center" alt=""> Canvas

A local-first whiteboard built with vanilla TypeScript. The drawing engine uses native SVG and Pointer Events. The first visit opens a blank canvas. Use **Main menu → New board** to create another board. Click the title to switch, rename, duplicate, or delete boards.

![Canvas editor showing an exploded burger diagram with hand-lettered labels and arrows pointing to each ingredient](docs/canvas.png)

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

Paste Excalidraw JSON or SVG source with **Ctrl/Cmd + V** to add it to the current board. Excalidraw drawings and SVGs with embedded Excalidraw scenes stay editable. Other SVGs appear as a single image.

## WebMCP

Open Canvas in a WebMCP-capable browser connected to your assistant. Use the same browser profile and address where you draw. With local storage available, Canvas registers five tools automatically. Browsers without WebMCP can still use the editor.

Try asking “Create a board called Release plan with three boxes labeled Build, Test, and Ship, connected by arrows.” Then ask “Change Test to Review and make its box yellow.”

- `list_boards` returns local board names, IDs, revisions and the active ID.
- `read_board` returns the active board or a supplied `boardId` without switching. It includes element IDs, text, geometry and styling. Image bytes are omitted.
- `open_board` switches to a saved board by `boardId`.
- `create_board` opens a new board with a name, optional background and optional elements.
- `edit_board` takes the active board’s `boardId` and `revision` from the last read (use the returned `id` as `boardId`). It can add, update or remove elements and change the background in one undo step. If the revision changes, read the board again before retrying.

Tools can create shapes, frames, text and paths. Positions use canvas coordinates. Paths start at `[0, 0]` and use offsets from the element’s position. Use separate text elements for labels. Canvas saves changes locally. A connected assistant can receive board content when it invokes a read tool.

## Your data

- Boards, embedded images, and library items live in IndexedDB. Preferences live in local storage. No account or application backend is required.
- Use the same browser profile and address each time. Changing the host or port opens a different storage area. Clearing site data removes local boards.
- **Export → Editable file** downloads an `.excalidraw` backup. Use **Main menu → Import file** or drop a drawing onto the canvas to open it as a new board. Choose **PNG image** or **SVG drawing** to download an image. Under **Image background**, click the color swatch to choose an export color, use **Reset** to match the canvas, or uncheck the box for transparency. These settings also apply to **Copy image** and leave the board unchanged. **Ctrl/Cmd + S** flushes local changes and **Ctrl/Cmd + Shift + S** opens export options.
- Concurrent edits in two tabs trigger a warning. Use **Save a copy** to keep both versions. Undo history lasts for the current editing session.

The editor reads and writes the common Excalidraw shapes, paths, arrows, text, images and frames. Keep the original file when importing complex drawings. Fonts, sketch effects, image crops and advanced connector routing can look different. Unsupported element types such as live embeds prevent import.

## Development

```sh
pnpm run dev
pnpm test
```

The development server uses a separate origin and skips the production offline cache. Tests build the app and run Playwright against the production preview. Set `CHROMIUM_PATH` to a browser executable or run `pnpm exec playwright install chromium` if Chromium is unavailable.
