# Architecture

## Stack

| Layer                   | Technology                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------- |
| UI / editor             | Vanilla JavaScript (classic scripts, no framework), CSS, `contenteditable`          |
| Syntax highlight        | Prism 1.29, vendored in `src/vendor/prism/` (no CDN)                                |
| Local server            | Node.js >= 18, single file `server/atelieroot-server.js`, zero dependencies            |
| Browser-only storage    | File System Access API (Chrome/Edge) or IndexedDB + `localStorage`                  |
| Desktop app             | Tauri v2: Rust backend in `src-tauri/`, system WebView, one portable file           |
| Build                   | `scripts/build.mjs` concatenates `src/` into `dist/` (~520 KB); no bundler          |
| Tests                   | `node --test` (server), `cargo test` (Rust), Python + Playwright (e2e)              |
| CI / release / security | GitHub Actions: `ci.yml`, `pages.yml`, `release.yml`, `codeql.yml`, `scorecard.yml` |

Runtime dependencies of the web app: none. The desktop app adds the Tauri crates (`src-tauri/Cargo.toml`).
The only npm package is `@tauri-apps/cli`, a development tool. The app never contacts the internet.

## Overview

```
 +------------------- UI (WebView or browser) -------------------+
 |  Editor and UI          src/js, src/css                       |
 |    state.tree / state.docs (HTML)                             |
 |        |                                                      |
 |  Folder core            82-ws-core.js  (queue, sync, journal) |
 |        |                                                      |
 |  Backends               81-ws-backends.js                     |
 |    +- HttpBackend  --HTTP+token-->  server/atelieroot-server.js  |---> your folder/*.md
 |    +- FsBackend    --File System Access API------------------ |---> your folder/*.md
 |    +- TauriBackend --invoke()-->    src-tauri (Rust)          |---> your folder/*.md
 |  Temporary mode         20-storage-local.js, 56-tab-sync.js   |---> IndexedDB
 +---------------------------------------------------------------+
```

At boot (`99-boot.js` -> `wsBoot()` in `83-ws-ui.js`) AtelieRoot picks one storage mode:

1. **Working folder** (normal): local server (page has `<meta name="atelieroot-token">`), a
   remembered browser folder handle, or the desktop app (`window.__TAURI__`). Every document is a `.md`.
2. **Temporary mode**: no folder and no server. IndexedDB + `localStorage`, per-document
   versions and cross-tab merge. Disabled (`Sync.ready = false`) when a folder is open.

The hook point is small: `runPersist()` and `flushNow()` in `56-tab-sync.js` divert to
`wsSchedule()` / `wsFlush()` when `Workspace.active`.

All backends obey [CONTRACT.md](CONTRACT.md).

## Distribution

| Audience               | Artifact                                                                                          | Needs     |
| ---------------------- | ------------------------------------------------------------------------------------------------- | --------- |
| End users              | Portable `AtelieRoot.exe` (and the same app as `AtelieRoot.html`) from GitHub Releases (installers `.msi`, `.dmg`, `.AppImage`/`.deb` in S4) | nothing   |
| Try without installing | GitHub Pages build (`dist/`), Chrome/Edge for folders                                             | a browser |
| Developers / headless  | Clone + `npm start` (Node server)                                                                 | Node 18+  |

The full repository lives on GitHub; users download only the executable.

## In-memory model

| Object            | What it is                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| `state.tree`      | Nodes `{ id, type:'doc'\|'folder', name, children?, open?, mod?, path? }`                             |
| `state.docs[id]`  | Internal HTML of each document (what `#ed` edits)                                                     |
|                   | With a folder open it fills lazily: each document is converted from Markdown the first time it is read (`wsLazy` in `82-ws-core.js`), the rest in the background. Ids in `Workspace.lazy` are untouched, so saving skips them. |
| `state.trash`     | `{ id, node, docIds, parentId, at, docPaths? }`                                                       |
| `state.fills[id]` | Values of `[UPPERCASE]` placeholders                                                                  |
| `Dirty`           | Docs touched in this tab                                                                              |
| `History`         | Own undo stack (`21-history.js`), snapshots of `ed.innerHTML`                                         |
| `Workspace`       | Folder state: `known` (disk `{t,m,s}` per path), `text`, `saved`, `nodes`, trash info, `q` (op queue) |

The editor always works in HTML. Markdown is only the file format:
`domFromMd(tidyMd(md))` on read, `mdFromDom(div)` on write (`10-markdown.js`).

## Load order and global scope

`src/js/` files are classic scripts sharing the global scope, loaded **in file-name order**
by `src/index.html`:

- A function declared in a later file does not exist yet while an earlier file's top-level
  code runs. Inside functions (run after load) there is no problem.
- Every file starts with `"use strict";`.
- `npm run build` concatenates them into one `<script>` (with hoisting): a bug that appears
  only in `dist/` or only in `src/` is usually this.
- Section headers `/* ====== N. title ====== */` keep numbers from the original single file;
  they are history, not order.

## Modules (`src/js/`)

| File                           | Contents                                                               |
| ------------------------------ | ---------------------------------------------------------------------- |
| `00-base.js`                   | Global variables and helpers (`$`, `ed`, `scroll`, `esc`...)           |
| `10-markdown.js`               | DOM -> Markdown, Markdown -> DOM, normalizer                           |
| `20-storage-local.js`          | Temporary-mode storage (IndexedDB)                                     |
| `21-history.js`                | Own undo stack                                                         |
| `22-tree.js`                   | Document tree and sidebar search                                       |
| `23-document.js`               | Open, stash and refresh documents                                      |
| `30-blocks-cursor.js`          | Blocks and caret helpers                                               |
| `31-keyboard.js`               | Keyboard handling                                                      |
| `32-toolbar.js`                | Inline formatting and toolbar                                          |
| `33-code-blocks.js`            | Code blocks, table insertion                                           |
| `34-paste.js`                  | Paste                                                                  |
| `35-copy-sort-md.js`           | Copy, sort, live Markdown view                                         |
| `36-links-images.js`           | Links and images                                                       |
| `37-export-theme.js`           | Export, backup, theme                                                  |
| `38-menus-dialogs.js`          | Menus and dialogs                                                      |
| `40-lists.js`                  | Lists: toggle and exit                                                 |
| `41-syntax-highlight.js`       | Prism highlighting, text utilities                                     |
| `42-placeholders.js`           | `[UPPERCASE]` placeholders                                             |
| `43-find-replace.js`           | Find and replace                                                       |
| `44-toolbar-menu.js`           | Toolbar block menu                                                     |
| `45-outline-focus-switcher.js` | Outline, focus mode, quick switcher                                    |
| `46-import-md.js`              | Import `.md` files                                                     |
| `47-autopair-shortcuts.js`     | Auto-closing pairs, global shortcuts                                   |
| `48-responsive-ui.js`          | Adaptive toolbar ("Más" overflow; the copy buttons never leave), small screens |
| `49-tree-ui-trash.js`          | Tree: drop, row menu, duplicate, move to; trash                        |
| `50-wikilinks.js`              | `[[name]]` links between documents                                     |
| `51-block-selection.js`        | Selection of blocks and list items, dragging                           |
| `52-folding.js`                | Fold sections                                                          |
| `53-split-view.js`             | Split view                                                             |
| `54-command-palette.js`        | Command palette                                                        |
| `55-enter-paragraphs.js`       | Enter in paragraphs                                                    |
| `56-tab-sync.js`               | Safe saving across tabs (temporary mode)                               |
| `57-scroll-position.js`        | Reading position per document                                          |
| `58-line-moves.js`             | Move one step (Alt+Up/Down, `stepThroughList`) or the whole block (Ctrl+Alt) |
| `59-enter-shortcuts.js`        | Enter shortcuts (divider, quote); inline format exit                   |
| `60-numbering.js`              | Connected numbering                                                    |
| `61-linebreak-marks.js`        | Line-break marks                                                       |
| `62-format-selection.js`       | Formatting over the whole selection                                    |
| `63-delete-line.js`            | Delete line (Shift+Del); clean browser styles on block merge           |
| `64-copy-cut-line.js`          | Copy/cut the line without selection                                    |
| `65-text-to-table.js`          | Table-shaped text -> table                                             |
| `66-inline-code.js`            | Inline code without `<code>`                                           |
| `67-sidebar-context.js`        | Sidebar context menu; toggle bullet/numbered item                      |
| `68-move-sort.js`              | Move selection, sort, nested numbering in Markdown                     |
| `69-autobackup.js`             | Automatic snapshot before an update                                    |
| `70-normalize.js`              | Single-line headings, merge adjacent lists                             |
| `71-tables.js`                 | Tables                                                                 |
| `72-hr-pipes-selection.js`     | `---` + Enter, pipe rows, block selection while scrolling              |
| `73-table-extras.js`           | Table size on insert, numeric alignment, column width, alignment scope |
| `74-outline-current.js`        | Outline highlights the current heading                                 |
| `75-slash-code.js`             | `/command` becomes inline code                                         |
| `76-links-urls.js`             | URLs become real links                                                 |
| `77-exit-inline.js`            | Inline format ends with a space after paths, commands, URLs            |
| `78-shortcuts.js`              | VS Code shortcuts (`KEYS`, the one list), `Ctrl+K` prefix, search in all documents, F2, Alt+Z |
| `79-multi-edit.js`             | Multi-edit: `Ctrl+D`, `Ctrl+Shift+L`, `Shift+Alt+I` (places painted with the Highlight API) |
| `80-enter-pushdown.js`         | Enter at the start of a format pushes it down                          |
| `81-ws-backends.js`            | Working folder: backends (HTTP, File System Access, Tauri)             |
| `81-ws-multi.js`               | Several folders at once: `MultiBackend` (joins them, one `.atelieroot/` each) |
| `82-ws-core.js`                | Working folder: load, sync, save, outside changes, journal             |
| `83-ws-ui.js`                  | Working folder: screens and boot                                       |
| `84-tools-panel.js`            | Tools panel for small screens                                          |
| `85-about.js`                  | Version (`APP_SEMVER` = package.json, checked) and «About» with the project links |
| `86-comments.js`               | Comments: `<span data-cmt>` anchors in the internal HTML, panel, orphans |
| `87-no-copy.js`                | «Do not copy» marks: `<span data-nocopy>` and `.cb[data-nocopy]` (code, whole), left out of copies (`stripNoCopy`), kept in `state.json` |
| `88-reading.js`                | Reading mode: read only, word guide (CSS Highlight API, words per minute), floating panel |
| `89-multi-ui.js`               | Several folders: tree rules (open folders stay on top, folders stay in their folder) |
| `90-images.js`                 | Images: `.atelieroot/assets/<document folders>/`, `data-md-src` + blob URL in the editor, copies give images their full path on the disk (`imgAbsText`), v2.1 `assets/` migration, unused images to `.atelieroot/trash/images/` after a save (`imgSweep`) |
| `91-keymap.js`                 | One dispatcher for the app's commands; shortcuts the person changes (`Ui.data.keys`), reserved system keys |
| `92-image-tools.js`            | Image selection, copy as it looks (`imgAsShown` in 90), delete and bar: size and alignment (`<img width align>` in the Markdown), rotate / flip / crop (a new file) |
| `93-doc-history.js`            | History per document (`.atelieroot/history/`, `hist:<id>` in temporary mode): versions kept around `wsPersist` / `wsAdoptDisk` / `IDB.putDoc`, limits, follows renames, line diff, restore of all or of ticked lines (`hvParts` / `hvBuild` / `hvMerge`), window |
| `99-boot.js`                   | Boot                                                                   |

CSS lives in `src/css/01-base.css` ... `25-doc-history.css`, same ordering rule.

**Images** (v2.2): files in `.atelieroot/assets/` mirroring the document's folders; the Markdown keeps a relative path from the document (`../.atelieroot/assets/notas/x.png`). A `wsLoad` wrapper moves v2.1 `assets/` images there first (the backends allow only that move and removing an empty `assets/`). In the
editor the `<img>` keeps it in `data-md-src` and shows a `blob:` URL (`mdFromDom` writes `data-md-src`;
`stash()` stores only the path); `forOutsideHtml` puts the image itself (`data:`) in copies and exports.

**Undo** (v2.1) keeps one history per document in memory (`History.park/resume`, up to 30 documents);
`refreshEditorsFor` (a change from outside or another tab) drops it.

**Comments** never reach Markdown: `mdFromDom` ignores the anchor spans, `forOutsideHtml` removes them from
copies and exports, and `wsCapture`/`wsApply` store them per document in `.atelieroot/state.json`
(`extras[path].cmts`: block index, text offset, quoted text, thread). When the text changed outside, the
quote is searched in the whole document; if it is gone the comment is kept without text.

**Names kept from v1 on purpose** (the app was renamed from AtelierRoot in v2.0.0): the IndexedDB databases
`atelierroot` and `atelierroot-ws` and the desktop app identifier `io.github.arphael.atelierroot`. They are
not visible, and renaming them would lose the documents of the temporary mode and the remembered folder.
Everything else moved: `.atelierroot/` -> `.atelieroot/` (renamed by the Node server and the Rust backend
when a folder opens, copied by the File System Access backend) and `atelierroot.*` -> `atelieroot.*`
browser settings (`00-base.js`, before anything reads them).

## Interface language (i18n)

- `src/js/05-i18n.js` loads right after `00-base.js`. Every interface text lives in `STR` as
  `'key': [spanish, english]`; code calls `T('key', { var })` (`T`, not `t`: many modules use `t` as a local name).
- Static HTML carries `data-i18n` (own text, icons kept), `data-i18n-title`, `data-i18n-aria`, `data-i18n-ph`.
  HTML built in code that stays on screen (code-block buttons, tree buttons) carries the same attributes.
- `I18n.set(lang)` saves the choice in `atelieroot.ui`, repaints those attributes and fires `langchange`;
  modules that paint text themselves (status bar, block-type button, backup note, folder chip) listen to it.
  Dialogs, menus and toasts are built on open, so they already use the current language.
- Language: `?lang=es|en` in the URL (this load only, used by tests) > saved choice > system language
  (`es*` -> Spanish, anything else -> English).
- Documents and `.atelieroot/` are never translated. New names that the app creates (conflict copies,
  "Untitled", the welcome document) use the active language. Backend errors are shown by code (`WsError`).
- `npm run check` rejects a literal text in `toast`/`dialog`/`confirmBox`/`askName`/`flag` and any
  `data-i18n*` key missing from the dictionary.

## Desktop app (`src-tauri/`)

| File                        | Role                                                                                                                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.rs`               | Window, commands `ws_root`, `ws_roots`, `ws_pick`, `ws_add`, `ws_drop`, `ws_clear`, `ws_list`, `ws_read`, `ws_read_many`, `ws_read_bin`, `ws_write_bin`, `ws_abs`, `ws_reveal`, `ws_write`, `ws_mkdir`, `ws_move`, `ws_remove` (each takes `r`, the open folder; several can be open), `open_link` (only `https://github.com/Arphael/` and `https://arphael.github.io/`, opened in the system browser); remembered folder in the app config dir (`settings.json`); change poller (1.2 s) emitting `ws-changed` |
| `src/fsops.rs`              | The contract rules in Rust (path validation, writable rules, atomic write, `expect` conflict, trash restore) and their unit tests                                                                                               |
| `tauri.conf.json`           | Frontend = `dist/` (built by `beforeBuildCommand`), strict CSP, no bundling for the portable build                                                                                                                              |
| `capabilities/default.json` | Only `core:default`: the page gets no generic filesystem, shell or network permission                                                                                                                                           |

- `TauriBackend` in `81-ws-backends.js` is chosen when `window.__TAURI__` exists; errors arrive as `code:message`.
- `tests/e2e/test_workspace_tauri.py` checks the frontend wiring against a simulated `window.__TAURI__`; `cargo test` checks the Rust rules.

## Tests

- `server/test/` - `node --test`: API and every security rule.
- `tests/e2e/` - Python + Playwright. `browser.py` sets URL and browser; `ws_common.py` holds
  folder scenarios run against both backends via an abstract disk (`Disk` = real folder,
  `OpfsDisk` = OPFS).
- `tests/e2e/golden/` - reference values (`UPDATE_GOLDEN=1` regenerates; review the diff).
- `tests/run.py` - runs everything; `--dist` against the build.
