# Roadmap

Sprints from cleanup to a public, multi-platform release. Each sprint ends with
`npm test` and `npm run test:dist` green. Weights: Light < Medium < Heavy.

| Sprint | Goal                                            | Weight | Status      |
| ------ | ----------------------------------------------- | ------ | ----------- |
| S0     | Cleanup and documentation                       | Medium | Done        |
| S1     | Public repository, CI, security, community docs | Medium | Done        |
| S2     | Interface in English and Spanish                | Heavy  | Done        |
| S3     | Desktop app with Tauri (moved ahead of S2)      | Heavy  | Done        |
| S4     | Multi-platform releases                         | Medium | Skipped     |
| S5     | Quality and browser coverage                    | Heavy  | Done        |
| S7     | VS Code shortcuts, comments, rename (v2.0.0)    | Heavy  | Done        |
| S8     | Reading mode, images, several folders (v2.1.0)  | Heavy  | Done        |
| S13    | Delete images, history (v2.4.0)                 | Medium | Done        |
| S6     | New features                                    | Medium | Backlog     |

## S0 - Cleanup and documentation (done)

- [x] Neutral welcome document (no artifact-era seed).
- [x] Portable `python` in npm scripts (Windows has no `python3`).
- [x] `.gitignore`: `release/`, `.env*`, local AI tooling, Tauri `target/`.
- [x] `package.json`: name `atelieroot`, author, private.
- [x] `docs/ARCHITECTURE.md`, `docs/CONTRACT.md`, `docs/ROADMAP.md`, `CONTRIBUTING.md`.
- [x] README in English + `README.es.md`, trademark notice.

## S1 - Public repository and CI

- [x] First commit and push to GitHub repo [`Arphael/AtelieRoot`](https://github.com/Arphael/AtelieRoot).
- [x] Product renamed to AtelieRoot everywhere (hidden folder `.atelieroot/`, app id `io.github.arphael.atelieroot`).
- [x] `repository`/`homepage` in `package.json`; real clone URL in both READMEs.
- [x] CI matrix: `ubuntu-latest`, `windows-latest`, `macos-latest`; server + e2e against `src/` and `dist/` on all three.
- [x] CI green on the 3 OSes (`504468a`): path-to-code regressions, UTF-8 output on Windows, Cmd+click on macOS and 8.3 short paths in the dev server fixed along the way.
- [x] Dependabot PRs #1-#5 (GitHub Actions) applied on `main` in one commit; the PRs close themselves.
- [x] Dependabot alert #1 (moderate, GHSA-wrw7-89jp-8q8g, `glib` < 0.20): reviewed. `glib` 0.18 comes only from Tauri's Linux stack (gtk3 / webkit2gtk) and is not compiled into the Windows executable; it cannot be bumped until Tauri moves off gtk 0.18. Dismissed as "vulnerable code is not used"; revisit with S4 (Linux builds) or the next Tauri release.
- [x] Pages enabled; `pages.yml` deploys to <https://arphael.github.io/AtelieRoot/>.
- [x] `CHANGELOG.md` (Keep a Changelog + SemVer), issue/PR templates, Dependabot for `github-actions`.
- [x] `SECURITY.md` (how to report vulnerabilities).
- [x] Security in the repo: CodeQL, OpenSSF Scorecard, actions pinned by commit SHA, least-privilege workflow permissions, Content-Security-Policy on the local server.
- [x] Community docs: `CODE_OF_CONDUCT.md`, `SUPPORT.md`, issue template config, `docs/README.md`, `USER_GUIDE.md`, `FAQ.md`, `BUILDING.md`, ADRs.
- [x] GitHub settings after the push: private vulnerability reporting, Dependabot alerts and security updates, secret scanning with push protection, code scanning, ruleset on `main`, read-only default `GITHUB_TOKEN`.

Done when: CI green on 3 OSes, Pages URL works, repo public, security settings on.

## S2 - Interface in English and Spanish (done, v1.1.0)

- [x] Test first: e2e switches language and asserts toolbar, sidebar, dialogs and palette change without reload; documents unchanged.
- [x] `src/js/05-i18n.js`: dictionaries, `T()`, `applyI18n()`, language detection, persistence in `atelieroot.ui`.
- [x] Replace hard-coded strings in `src/index.html` (`data-i18n*`) and in every `src/js/*.js` (`T()`), including toasts, `title`/`aria-label`, placeholders, command palette, `83-ws-ui.js` screens, server messages shown in UI.
- [x] Language selector in the UI and in the command palette.
- [x] `<html lang>` and export template follow the language.
- [x] Conflict copy names localized (`name (disk version hh:mm)` / `name (versión del disco hh:mm)`).
- [x] `npm run check` rule: no UI literal outside dictionaries (best effort).
- [x] Tools panel for small screens: right-hand tools, view tools and status bar move to a panel that slides in from the right when they do not fit.
- [x] File names with a known extension (`Fix.prompt.md`, `.gitignore`) become inline code after a space.

Done when: whole interface switches live; e2e green in both languages.

## S3 - Desktop app with Tauri (done, v1.1.0)

Moved ahead of S2 so a portable executable (`AtelieRoot.exe`, one file) can be tested before the first public release.

- [x] Contract tests: `tests/contract/scenarios.json` (24 cases) run by the Node server (`server/test/contract.test.mjs`) and the desktop backend (`src-tauri/src/contract_tests.rs`); it found that Node accepted `:` inside names (an NTFS stream on Windows), now refused like in Rust.
- [x] `src-tauri/` (Tauri v2), frontend = `dist/`, strict CSP, no remote URLs; portable `AtelieRoot.exe` (~3.4 MB).
- [x] Rust commands implementing [CONTRACT.md](CONTRACT.md) (path validation, writable rules, atomic write, `expect` conflict).
- [x] Outside changes detected by a 1.2 s poll that emits `ws-changed` (a `notify` watcher can replace it later).
- [x] `TauriBackend` in `81-ws-backends.js`; choose folder via dialog; remember last folder.
- [x] Rust unit tests for path safety (mirrors `server/test/server.test.mjs`), run in CI.
- [x] App icon and metadata (name "AtelieRoot"); the browser tab uses the same logo.
- [x] Dependabot for `cargo`.
- [x] The executable and `AtelieRoot.html` are built from the same `dist/index.html`, so they always behave the same.

Done when: the desktop app opens a folder, edits, autosaves and reloads external changes on Windows (verified live), and the shared contract runner exists.

## S4 - Multi-platform releases (skipped for now)

Skipped: the downloads stay `AtelieRoot.exe` (Windows) and `AtelieRoot.html`, and the web version
(<https://arphael.github.io/AtelieRoot/>) covers macOS and Linux in Chrome, Edge or Brave. Native macOS/Linux
builds need code signing to open without warnings, and an update checker would be the app's first internet access.

- [x] First release [`v1.0.0`](https://github.com/Arphael/AtelieRoot/releases/tag/v1.0.0) with `AtelieRoot.exe` + `AtelieRoot.html` attached.
- [x] Release text from the CHANGELOG section of each version (`scripts/release-notes.mjs`).
- [x] Release assets: `AtelieRoot.exe` + `AtelieRoot.html` (the Node ZIP was dropped; the server is for development only).
- [x] Unsigned builds: the release text and the FAQ explain the SmartScreen warning.
- Not planned now: installers (`.msi`, `.dmg`, `.AppImage`/`.deb`), code signing, automatic updates.

## S5 - Quality and browser coverage (done, v1.2.0)

- [x] Firefox and WebKit (Safari's engine) in the browser tests: `python tests/run.py --browser firefox|webkit`, own CI job on Linux. Tests that need Chromium-only APIs (folder access, DevTools protocol) declare `ENGINES`; Firefox differences (synthetic paste events, Enter at the end of a quote, a correction inside bold) are listed in the FAQ.
- [x] Fix: typing `[ ] ` key by key left a stray `]` in the new task (fixed in v1.0.1).
- [x] Writing assistant extensions: the editor accepts their corrections (Markdown, autosave, undo; e2e test). They load only on `http`/`https`, so the docs point to the web version for them.
- [x] Pinned actions moved to their Node 24 releases: `checkout` v7.0.1, `setup-node` v7.1.0, `upload-pages-artifact` v5.0.0.
- [x] Unit tests (`npm run test:unit`, `tests/unit/`) for pure functions: `urlAllowed`, `isCodeLike` / `isFileName`, `tidyMd`, `wsSafeName`, `wsHash` (`domFromMd` stays covered by the browser tests).
- [x] ESLint minimal (`npm run lint`: `no-undef`, `no-unused-vars`), part of `npm test`; it found one unused variable.
- [x] Large folders: 5 000 documents open in about 1.5-2 s (they took 10 s). Documents are read in batches (`POST /api/files`, `ws_read_many`, 500 per call) and converted to HTML the first time they are used, the rest in the background; `tests/e2e/test_large_folder.py` keeps the time and checks that an early edit is saved.
- [x] Fix: the word counter counted the zero-width space (`\u200b`) as a word.
- [x] Screenshot of the editor in the README.

## S7 - VS Code shortcuts, comments, version, rename (done, v2.0.0)

- [x] VS Code shortcuts: `Ctrl+D`, `Ctrl+Shift+L`, `Shift+Alt+I` (multi-edit, emulated: a browser editor has one cursor), `Ctrl+L`, `Shift+Alt+Up/Down`, `Ctrl+Shift+K`, `Alt+Z`, `F2`; `Ctrl+K` as a prefix (`C`, `U`, `Z`, `S`). Focus mode moved to `Ctrl+K Z`.
- [x] Search in all documents (`Ctrl+Shift+F`), the "search across all documents" of the backlog.
- [x] Keyboard shortcuts list (toolbar button, `Ctrl+K Ctrl+S`, palette) from one table (`KEYS` in `78-shortcuts.js`).
- [x] Version next to «Saved»; the version and the app name open «About» with the repository link (audited: a direct jump to GitHub from the title would take people out of the editor by accident).
- [x] Comments only in the app (anchors in the internal HTML, panel with replies, edit, resolve, delete; stored in `.atelieroot/state.json`). Audited by tests: Markdown, copies, exports and the live Markdown never contain them; reloads, outside edits, deleted text (orphan) and undo keep them.
- [x] Renamed AtelierRoot -> AtelieRoot: code, downloads, docs, repository and web address; `.atelierroot/` and browser settings migrated by themselves. Kept on purpose: IndexedDB names and the desktop app identifier (renaming them would lose data).

## S9 - Shortcuts that can be changed, text in the middle, full paths (done, v2.2.0)

- [x] One dispatcher for the app's commands (`91-keymap.js`): defaults plus the person's changes (`Ui.data.keys`), changed from the shortcut list; system and browser shortcuts (`KM_RESERVED`) and basic editing are refused, and a test checks no default uses a reserved one.
- [x] Reading mode leaves `Ctrl+Shift+V` (paste as plain text) to the system; the word guide can be turned off.
- [x] Reading and focus mode keep the text in the middle, with half a screen of blank page above and below only in these modes.
- [x] Full path without quotes also in the browser (the folder's place is asked once); «Open with its program» (`/api/open`, `ws_open`, only `.md`); «Show in Explorer» in the browser copies the folder's path.
- [x] Fix round: the guide only hides the mark; the folder's place in the browser kept apart (`atelieroot.fsbase`); wider shortcut list; copies give each image its full path (text only: a chat keeps only the image when it gets both); image tools (`92-image-tools.js`); images in `.atelieroot/assets/` with the v2.1 `assets/` migration; unused images go to `.atelieroot/trash/images/` (`imgSweep`) and come back if an undo needs them.

## S8 - Reading mode, images, several folders, copy protection (done, v2.1.0)

- [x] Several folders at once: `MultiBackend` (`81-ws-multi.js`) joins the open folders with the same interface, so the save core did not change; each folder keeps its own `.atelieroot/` (joined on read, split on write), deleted things go to the trash of their own folder. Desktop app: commands take the folder index `r`; `ws_roots`, `ws_add`, `ws_drop`.
- [x] Reading mode (`Ctrl+K R`; `Ctrl+Shift+V` until v2.2.0): read only, panels hidden, same scroll as the editor; word guide in words per minute that the page follows slowly (scrolling by hand moves it); by paragraph, text size and width, progress and time left.
- [x] Images as files in `assets/` next to the `.md` (the backlog item): paste, drop, button; `GET/PUT /api/bin`, `ws_read_bin`/`ws_write_bin` (raw bytes), only PNG/JPG/GIF/WebP and never in hidden folders; copies and exports carry the image.
- [x] «Do not copy» marks on selected text (copies leave it out; cut and exports keep it); «Show in Explorer», «Copy path», «Copy relative path»; full names as tooltips; click below the end adds a paragraph; undo per document; the outline follows the scroll; logo without background.
- [x] Fix: a task among nested bullets took the bullet away from the others; such a task is written `- [ ] x`.

## S10 - Security review (done, v2.2.1)

- [x] Whole-project review: server, desktop commands, Markdown rendering, paste, CI, dependencies and git history (no secrets; only the first commit carries an email).
- [x] Fix: pasted HTML ran `<img onerror>`; quotes in addresses and code block languages added event attributes.
- [x] Names Windows cannot handle (trailing space or dot, `CON`, `NUL`...) refused by the server and the desktop app.
- [x] Dependabot updates (Tauri, ESLint, Tauri CLI, CodeQL v4, Scorecard).

## S11 - Reading mode and images that follow their document (done, v2.2.2)

- [x] Reading mode: short titles and lines light up while scrolling by hand.
- [x] A duplicate is a new file (moving it no longer moves the original).
- [x] Images go to the folder the document is in now; moving, renaming or duplicating takes them along and rewrites the links.

## S12 - Lock from the green selection, step moves, steady toolbar (done, v2.3.0)

- [x] "Do not copy" in the menu of the green selection and on whole code blocks; its copies respect the marks.
- [x] The green selection works on single list items.
- [x] `Alt+Up/Down` one step at a time, also a paragraph through a list; `Ctrl+Alt+Up/Down` the whole block.
- [x] The copy buttons always stay in the toolbar.

## S13 - Delete images, one folder indicator, history (done, v2.4.0)

- [x] A click selects an image; `Delete`, `Backspace` or the bin of its bar delete it.
- [x] One folder indicator, next to "Saved"; on phones, a button in the Tools panel.
- [x] Small history per document in `.atelieroot/history/`: compare, restore all or only some lines, name, save by hand, delete.
- [x] Images are copied as they look (size, rotate, flip, crop).
- [x] Fix: with several folders open, images in use in the first folder went to the trash.

## S6 - New features (backlog, by priority)

| Feature                                       | Complexity | Notes                                    |
| --------------------------------------------- | ---------- | ---------------------------------------- |
| Backlinks                                     | Low        | `[[name]]` already exists                |
| Export to PDF                                 | Low        | `window.print()` with a print stylesheet |
| PWA installable / offline                     | Low        | `manifest` + service worker over `dist/` |
| Git status in tree                            | Medium     | Read-only                                |
| ES modules + esbuild                          | High       | Gradual, leaves first                    |
| Collaborative editing                         | High       | CRDT; last                               |

## Known unverified areas

1. macOS and Linux desktop builds (not produced); Firefox and Safari are covered by automated tests only.
2. Real remembered `showDirectoryPicker` handle across browser restarts.
3. Folders with tens of thousands of files and network drives.
4. Sync tools (OneDrive, Dropbox, iCloud) rewriting files.
5. Browsers without folder access: Brave needs `brave://flags/#file-system-access-api`; Electron hosts (VS Code's integrated browser) are detected by user agent only.
