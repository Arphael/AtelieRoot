# Contract

The technical behavior every AtelieRoot Markdown backend must honor. Today there are three
implementations (Node server, File System Access in the browser, temporary IndexedDB mode);
the Tauri desktop backend (roadmap S3) must pass the same contract tests.

If you change anything in this file, the change is a breaking change: update the contract
tests first, then every backend.

## 1. Backend interface (`src/js/81-ws-backends.js`)

```
list()                       -> [{ p, t: 'f'|'d', s, m }]   paths relative, '/' separated
read(p)                      -> { text, m, s } | { missing: true }
readMany(paths)              -> [{ text, m, s } | { error: code }]   optional; up to 500 paths, same order,
                                                             each with the rules of read (opening a folder)
write(p, text, expect?)      -> { m, s }                    expect = mtime last read
mkdir(p)                     -> {}
move(from, to)               -> {}
remove(p, recursive?)        -> {}
watch(onChange)              -> unsubscribe
readBin(p) / writeBin(p, bytes) -> Uint8Array / { m, s }   images only (v2.1, see rule 4b)
absPath(p), reveal(p), openFile(p) -> absolute path / file manager / default program   optional (browser: absPath and reveal only)
```

**Several folders** (v2.1, `src/js/81-ws-multi.js`): `MultiBackend` joins open folders behind the same
interface. Paths start with the folder's label (`notas/ideas.md`). Reading `.atelieroot/state.json` joins the
state of every folder (paths get the label in front); writing it splits it again into each folder's own
`.atelieroot/state.json`, so a folder opened alone keeps its order, folds, comments and trash. Things deleted
go to the trash of their own folder. Documents (and images) move between folders by copy + remove; folders
do not. In the desktop app every command takes `r`, the index of the folder (0 if missing).

Errors are `WsError` with `code`:

| code       | Meaning                                                                         |
| ---------- | ------------------------------------------------------------------------------- |
| `conflict` | `expect` given and the file changed on disk since it was read. Nothing written. |
| `exists`   | Move destination already exists.                                                |
| `missing`  | Path does not exist.                                                            |
| `denied`   | Path outside the folder, or a kind of file the backend may not touch.           |
| `offline`  | Backend unreachable (server stopped, permission revoked).                       |
| `io`       | Any other filesystem failure.                                                   |

## 2. HTTP API (`server/atelieroot-server.js`)

Every `/api/*` request needs header `X-AtelieRoot-Token: <token>` (or `?token=`). The token is
random per server start and injected only into the served `index.html` as
`<meta name="atelieroot-token">`.

| Method + route     | Params / body                              | Success                                                                      | Errors                      |
| ------------------ | ------------------------------------------ | ---------------------------------------------------------------------------- | --------------------------- |
| `GET /api/ping`    | -                                          | `{ name, path, version, server: true }` (`path`: absolute, for «Copy path»)  |                             |
| `GET /api/events`  | -                                          | SSE stream; an event is sent when the listing signature changes (poll 1.2 s) |                             |
| `GET /api/list`    | `hidden=1` includes `.atelieroot/`        | `{ entries: [{p,t,s,m}] }` (max 50 000)                                      |                             |
| `GET /api/file`    | `p`, `optional=1`                          | `{ text, m, s }` or `{ missing: true }`                                      | 400, 403, 404               |
| `POST /api/files`  | body `{ paths: [...] }` (max 500)          | `{ files: [{ text, m, s } \| { error: denied\|missing\|io }] }`               | 400                         |
| `PUT /api/file`    | `p`, `expect`; body `{ text }` (max 25 MB) | `{ m, s }`                                                                   | 400, 403, 409 conflict, 413 |
| `DELETE /api/file` | `p`, `recursive=1`                         | `{}`                                                                         | 403                         |
| `POST /api/mkdir`  | `p`                                        | `{}`                                                                         | 400, 403                    |
| `POST /api/move`   | body `{ from, to }`                        | `{}`                                                                         | 400, 403, 404, 409 exists   |
| `GET /api/bin`     | `p` (an image)                             | the bytes, `Content-Type: image/...`                                         | 403, 404                    |
| `PUT /api/bin`     | `p` (an image); raw body (max 25 MB)       | `{ m, s }`                                                                   | 403, 413                    |
| `POST /api/reveal` | `p`                                        | `{ path }`; opens the system file manager with the item selected             | 400, 403, 404               |
| `POST /api/open`   | `p` (a `.md` document)                     | `{ path }`; opens it with the system's default program                       | 400, 403, 404               |

Errors are JSON `{ error: "<message>" }`.

## 3. Security rules (all backends)

1. Listen on `127.0.0.1` only (Node) / no network listener at all (Tauri).
2. Reject requests whose `Host` is not `localhost|127.0.0.1|[::1]:<port>` (DNS rebinding).
3. Paths: relative, `/` separated; reject `..`, `.`, `\`, NUL, absolute or drive paths,
   segments > 255 chars, and anything whose real path (symlinks resolved) leaves the root.
   v2.2.1: also segments with `:` (NTFS streams), a trailing space or dot, or a Windows device name
   (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`) before the first dot, on every system.
4. Writable: `*.md`, `*.markdown` outside hidden folders, and anything inside `.atelieroot/`.
   Nothing else is ever written or deleted.
4b. Images (v2.1): `*.png`, `*.jpg`, `*.jpeg`, `*.gif`, `*.webp` outside hidden folders may be read and
   written as bytes (`/api/bin`, `ws_read_bin` / `ws_write_bin`); never deleted by these routes.
   v2.2: also inside `.atelieroot/assets/` (no hidden folder below it). An image may be moved from a visible
   folder into `.atelieroot/assets/` (never out of it), and a visible folder named `assets` may be removed
   only when it is empty (non-recursive; otherwise 409 / `conflict`).
5. Restoring from `.atelieroot/trash/` may also move back common document/media files
   (images, PDF, office, text, audio/video); never scripts or executables.
6. Writes are atomic: temp file in the same folder, then rename.
7. Static responses carry `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
   `Referrer-Policy: no-referrer`, `Cache-Control: no-store`.
8. The app makes no internet requests (`npm run check` fails on network URLs).
9. Markdown is untrusted input: raw HTML renders as text; links/images allow only
   `http(s)`, `mailto`, `tel`, `data:image` and relative paths.
   v2.2.1: a `"` inside any attribute value is always written as `&quot;`, and pasted HTML is
   read in an inert document (`DOMParser`), never in a node of the page, so no handler in it runs.

## 4. On-disk format

| Path                                                                  | Content                                                                                                                |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `**/*.md`, `**/*.markdown`                                            | One document. File name = document name.                                                                               |
| visible folders                                                       | AtelieRoot folders (empty ones too).                                                                                  |
| `.atelieroot/state.json`                                             | What Markdown cannot store (below).                                                                                    |
| `.atelieroot/.gitignore`                                             | `trash/`, and `history/` since the first version is kept (other lines stay)                                            |
| `.atelieroot/history/<path of the .md>.json`                         | v2.4: history of that document (below). Optional: without it, or if it is broken, the document has no history.          |
| `.atelieroot/trash/<entry>/...`                                      | Deleted items with their original structure. Auto-emptied after 30 days.                                               |
| `.atelierroot/` (v1)                                                  | Renamed to `.atelieroot/` when the folder is opened (only if `.atelieroot/` does not exist yet).                      |
| anything else (`.txt`, images, `.git/`, dot folders, `node_modules/`) | Ignored and never touched, unless inside a folder you delete (it goes to the trash with it and comes back on restore). |

`.atelieroot/state.json`:

```json
{
  "v": 1,
  "order": { "": ["Intro.md", "Projects"], "Projects": ["Plan.md"] },
  "open": ["Projects"],
  "fills": { "Intro.md": { "CLIENT": "ACME" } },
  "extras": { "Intro.md": { "tw": [[30, 70]], "folds": [1] } },
  "trash": [
    {
      "id": "...",
      "at": 1730000000000,
      "parentPath": "Projects",
      "base": "Sub",
      "node": { "id": "...", "type": "folder", "name": "Sub", "children": [] },
      "docIds": ["..."],
      "docPaths": { "...": "Sub/Deep.md" }
    }
  ],
  "current": "Intro.md"
}
```

`.atelieroot/history/<path>.md.json` (v2.4), oldest first:

```json
{ "v": 1, "items": [{ "at": 1730000000000, "md": "# Text\n", "why": "edit", "name": "Draft", "ex": { "folds": [1] } }] }
```

- `why`: `edit`, `outside`, `restore` or `manual`. `name` and `ex` (same shape as `extras` in `state.json`) are optional.
- At most 20 versions, 30 days and 1 MB per document; versions with a name (10 at most) do not expire.
- The file moves with its document. A failure with the history never stops saving the document.
- With several folders open, each folder keeps the history of its own documents.

`state.json`:

- Keys are relative paths. Entries missing from `order` go last, alphabetically.
- Missing or corrupt `state.json` is not an error: alphabetical order, then regenerated.
- Document id = `'w' + hash(path)` at load time; stable for the session even across renames.

File names (`wsSafeName`): `\ / : * ? " < > |` and control chars become `-`; no leading dot,
no trailing dots/spaces; Windows reserved names (`CON`, `NUL`, `COM1`...) get a `_`; max 120
chars. Case-insensitive sibling clashes become `name (2)`.

## 5. Autosave and sync rules

Pipeline (`src/js/82-ws-core.js`), always serialized in one queue:
`wsSyncTree()` (declarative tree diff -> create/move/trash) -> `wsFlushDocs()` (only docs whose
Markdown changed, with `expect`) -> `wsWriteMeta()` (`state.json` if changed).

| Situation                                 | Result                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------- |
| Open a document without editing           | Nothing is written.                                                                 |
| Edit it                                   | Normalized Markdown is written. HTML change without Markdown change writes nothing. |
| File changes outside, no local edits      | Reloaded (editor refreshed if open).                                                |
| File changes outside, local unsaved edits | Local version kept; disk version saved as `name (versión del disco hh:mm)`.         |
| Save hits `conflict`                      | Local version saved as `name (mi versión hh:mm)`; document adopts disk content.     |
| File deleted outside                      | Removed from tree; if it had unsaved edits it is recreated with them.               |
| New `.md`/folder outside                  | Added at the end of the tree.                                                       |
| Tab hidden/closed with unsaved work       | Journaled to `localStorage`, recovered on next open.                                |

Copy labels are generated in Spanish today; S2 localizes them with the interface language.

External changes: SSE (server) or 3 s polling (browser folder).
Temporary mode (no folder): IndexedDB + `localStorage` with per-document versions and
cross-tab merge (`src/js/56-tab-sync.js`).

Markdown fidelity: `wsMdText(wsHtml(md))` is stable (round-trip changes nothing), but the
**first edit normalizes the whole file** (`*` -> `-`, aligned tables, numeric columns
right-aligned).

## 6. UI language

- Supported: `es`, `en`. Default: system language (`navigator.language`: `es*` -> Spanish, anything else -> English);
  `?lang=es|en` in the URL forces one for that load.
- Switching is live (no reload) and persisted in `localStorage` `atelieroot.ui`.
- Changing the language never changes documents, file names or `state.json`. Names the app creates from then on
  (conflict copies, "Untitled") use the active language. Backend errors are shown by code (section 1).

## 7. Contract tests (both backends)

The rules above are checked by one set of scenarios that both backends run:

- `tests/contract/scenarios.json`: a fixture folder and cases made of steps (`list`, `read`, `write`, `mkdir`,
  `move`, `delete`) with the expected result: `ok`, an error code (`denied` = refused, `missing`, `exists`,
  `conflict`), a text, or the sorted entries.
- Node server: `server/test/contract.test.mjs` (part of `npm test` / `npm run test:server`).
- Desktop app: `src-tauri/src/contract_tests.rs` (part of `cargo test`).

A rule change goes in the scenarios first; both runners must stay green. What depends on the OS or the
transport (symlinks and junctions; token, Host, CSP and events of the HTTP server) stays in each backend's own tests.
