# FAQ and troubleshooting

## General

**Does AtelieRoot send my documents anywhere?**
No. There is no account, no cloud and no telemetry. The app makes no network requests at all.

**Can I keep using VS Code, Obsidian or git on the same folder?**
Yes. Files are plain `.md`. AtelieRoot reloads outside changes and never overwrites a file that changed
on disk without keeping your version as a copy.

**Why did my file change when I edited it?**
The first edit saves normalized Markdown (`*` -> `-`, aligned tables...). Opening without editing
never rewrites a file. If you do not want that for a file, do not edit it in AtelieRoot.

**How do I change the interface language?**
Press **EN/ES** in the toolbar, or search "Language" in the command palette (`Ctrl+Shift+P`). The choice
is remembered. A link can force a language for one visit: add `?lang=en` or `?lang=es` to the address.

**Are images stored as files?**
Yes. With a folder open, each image is a file in `.atelieroot/assets/`. In temporary mode there is no folder, so
they stay in the browser.

**Does it work with OneDrive, Dropbox or iCloud folders?**
It should (changes are detected by date and size), but it has not been measured yet. Keep backups.

**AtelierRoot became AtelieRoot. What changed for me?**
Only the name (v2.0.0). The web version is now at <https://arphael.github.io/AtelieRoot/>; the old address
stops working, so update your bookmark. The first time v2 opens a folder used by v1, its hidden folder
`.atelierroot/` becomes `.atelieroot/` (order, trash, folds and comments are kept); your `.md` files are not
touched. Browser settings move over too. An old v1 executable opened on a migrated folder will not see that
hidden state; use the v2 downloads.

**What are comments and where do they go?**
Notes on selected text (`Ctrl+/`), visible only in AtelieRoot. They are stored in `.atelieroot/state.json`
(or in the browser in temporary mode), never in the `.md`, copies or exports. Another editor will not show them.

**Do images work in other editors?**
Yes. An image is a normal file in `.atelieroot/assets/` (same folders as the document), linked with a
relative path such as `![](../.atelieroot/assets/notas/name.png)`; VS Code, GitHub and Obsidian show it.
Size and alignment are plain HTML (`<img width align>`). If a document moves to a folder of another depth,
AtelieRoot still finds its images, but other editors need the link fixed.

**Why does «Copy path» ask for the folder in the browser?**
For security, Chrome and Edge never tell a web page where a folder is on the disk. Paste its path (or the
path of any file inside it) once and it is remembered. The desktop app and `npm start` know it by themselves.

**Pasted text into a chat and the image did not come?**
The copy carries the image inside the formatted text. Some chats only take images as files: right click on
the image -> "Copy image" and paste that.

**What does "Do not copy" protect?**
Marked text and code blocks are left out of copies made in AtelieRoot (`Ctrl+C`, the copy buttons; only a code
block's own copy button still copies it). It is still in the `.md`, a
plain file any other program can open; cut, exports and screenshots are not affected.

**I opened two folders. Where is the state of each?**
In each folder's own `.atelieroot/`. Opening one of them alone later shows the same order, folds, comments
and trash.

## Desktop app

**Windows says "Windows protected your PC" (SmartScreen).**
Early builds are not code-signed. Click **More info -> Run anyway** only if you downloaded the file
from this repository's Releases page. Signed builds are planned (roadmap S4).

**The app does not open on Windows.**
It needs Microsoft Edge WebView2, included in Windows 10 (updated) and 11. If missing, install the
"Evergreen Runtime" from Microsoft.

**Where is the chosen folder remembered?**
In the app's own settings folder. Choosing another folder from the app replaces it.

## HTML file (browser)

**Is `AtelieRoot.html` different from the executable?**
No. The executable embeds the same HTML file of the same release; only the way the folder is
opened differs (the browser asks for permission, the desktop app remembers the folder).

**Firefox / Safari cannot open a folder.**
They do not support the File System Access API. Use Chrome or Edge, or the desktop app.
In them the editor works in temporary mode (documents stay in the browser; **Export backup** saves them).
The automated tests run in Firefox and Safari's engine too. Known differences in Firefox: Enter at the end
of a quote and an extension's correction inside bold text can behave differently than in Chrome.

**Brave says it cannot open folders.**
Brave ships folder access turned off. Open `brave://flags/#file-system-access-api`, choose **Enabled** and restart Brave.

**VS Code's integrated browser stays in temporary mode.**
It is built on Electron, which lets you pick a folder but never grants access to it, so AtelieRoot does not offer the button there. Open the file in Chrome, Edge or Brave, or use the desktop app.

**My spelling or grammar extension does nothing in `AtelieRoot.html`.**
Most writing assistant extensions only run on `http`/`https` pages, so they never load in a
file opened from disk (`file://`), even with "Allow access to file URLs" turned on. Open the
same app from the web instead: <https://arphael.github.io/AtelieRoot/>. Your documents still
stay in your local folder. In the extension's details, set **Site access** to "On all sites"
(or add `arphael.github.io`). The desktop app does not run browser extensions; the editor's
built-in spell check (`spellcheck`) works everywhere.

**It asks for permission every time.**
Browsers grant folder access per session. The desktop app does not ask.

## Data safety

**I deleted something by mistake.** Open **Papelera** (Trash) and restore it (30 days).

**I want the text I had before.** Use the history of the document (clock button). It keeps up to 20 versions
for 30 days as small files in `.atelieroot/history/`, not in the browser's memory: they are read only while
the history window is open. Without a folder open they are kept in this browser.

**A copy named `... (versión del disco hh:mm)` appeared.** The file changed outside while you had
unsaved edits. Both versions are kept; compare and delete the one you do not need.

Still stuck? See [SUPPORT.md](../SUPPORT.md).
