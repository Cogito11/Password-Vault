# Password Vault

**A simple, offline-first password manager for Windows, macOS, and Linux.**
Your passwords live in files on your own computer, so there is no account, no cloud, and no subscription.

🌐 [Website](https://cogito11.github.io/Password-Vault/) · ⬇️ [Download](https://github.com/Cogito11/Password-Vault/releases)

## How it's organized

- **Password books** hold your credentials. Each book is either plain text or encrypted, your choice.
- **Collections** sort a book into categories, like Finance, Work, or Social Media.
- **Entries** are the individual accounts, with whatever fields you need.

## What you can do

- **Choose how each book is stored.** Plain text for easy access, or encrypted with AES-256-GCM.
- **Lock and unlock books one at a time**, without closing everything else.
- **Make a recovery file** for an encrypted book, in case you forget its password.
- **Search** across a collection or a whole book.
- **Add any fields you like.** Entries aren't limited to fixed templates.
- **Generate strong passwords** from 4 to 64 characters, with the character types you choose.
- **Copy with one click.** Sensitive values stay hidden until you reveal them.
- **Sort your passwords** A-Z, Z-A, or in the order they were added.
- **Import from your browser.** Bring in a CSV export from Chrome, Edge, and others.
- **Lock automatically** (optional) when you're idle, or when the computer locks or goes to sleep.
- **Clear the clipboard** (optional) a few seconds after you copy something.
- **Pick a theme** from six.
- **Search from the system tray** (Windows and Linux) and copy any field without opening the app.

## Getting started

1. [Download](#download) and install Password Vault.
2. On first launch the app asks for a vault folder, the one folder that holds everything. It can create a **Password Vault** folder in your Documents for you, create one wherever you choose, or use a folder you already have. A new vault folder starts with a **Passwords** book holding a **My Passwords** collection, so you can add your first password straight away. When it creates a new vault folder, the app also asks whether to lock that first book. Encryption is switched on to begin with: choose a password and the **Passwords** book starts out encrypted. You can also create a recovery file there (off to begin with), saved wherever you choose outside the vault folder, or switch locking off to leave the book as plain text. You can change the folder later in Settings (the gear at the top right).
3. Inside it, create a book for each area of your life, such as Personal, Work, or Finance.

Every folder inside the vault folder is a password book. Switch between books from the dropdown at the top of the sidebar; the app reopens the one you were last using (an encrypted book waits, locked, until you press Unlock). Edit, Lock and Unlock sit right under the dropdown, and deleting a book is in its Edit dialog. A locked book has to be unlocked before it can be renamed or deleted.

## Recovery files

A recovery file opens an encrypted book when you've forgotten its password. Tick **Create a recovery
file** when you make a book, or use **Recovery File** in the Edit dialog of an unlocked one.

- To use it, press **Unlock** and choose **Use recovery file…**. The book opens; you aren't made to
  change anything. To set a new password, open **Edit**, which doesn't ask for the old one.
- Changing the password keeps the recovery file working. **Replace** makes a new file and stops the old
  one; **Remove** goes back to the password only. Both ask for the current password.
- The file is as powerful as the password. Keep it away from your books, on a USB drive for example.
  The app won't save it inside your vault folder.
- Replacing or removing it can't change copies of a book you made earlier. Those still open with the
  password and recovery file they had then.
- A book with a recovery file can't be opened by versions of Password Vault from before this feature.
  They report a wrong password. Removing the recovery file makes the book readable by them again.

## System tray

On Windows and Linux, closing the window leaves Password Vault running in the system tray.

- **Click the icon** to open a small search window. It searches plain text books and any unlocked
  encrypted books, and copies a field when you click it. What you typed is still there next time.
- **Right-click the icon** for **Open App**, **Show Popup**, **Lock All Books**, and
  **Close Password Vault**.

Turn this off with **Settings > System Tray > Close to system tray**. Closing the window then quits.

Things that differ between desktops:

- **Windows** may put the icon in the hidden-icons area (the `^` on the taskbar). Drag it out to keep it in view.
- **GNOME** has no tray of its own. Ubuntu includes one; elsewhere, install the *AppIndicator and
  KStatusNotifierItem Support* extension. Without it, closing the window quits the app.
- **Bare window managers** (i3, Openbox and the like) with no tray configured will still hide the window.
  Launch Password Vault again to bring it back.
- **Some Linux desktops** open the menu on a left click. Choose **Show Popup** from it.
- **Wayland** doesn't let apps position windows, so the search window may not appear next to the icon.

## Download

Get the latest version from the [Releases page](https://github.com/Cogito11/Password-Vault/releases)
or the [website](https://cogito11.github.io/Password-Vault/).

| System | Choose |
| --- | --- |
| Windows | **Installer** (recommended), or **Portable** to run from any folder or USB drive |
| macOS | **.dmg** (Apple Silicon / M-series Macs only) |
| Linux | **AppImage** or **.deb** |

Windows and Linux builds are 64-bit (Intel/AMD).

## Updating

Open **Settings** and click **Check for update**. If there is a newer version, click **Download**, then
**Restart to update**. There is no installer to download by hand, and your vault files are never
touched. Restarting locks any unlocked books again.

Nothing happens on its own. Password Vault never checks for updates in the background, never downloads
one until you click, and never installs one until you choose to restart. An update you downloaded but
didn't install is left alone when you close the app.

| Your install | Updates inside the app? |
| --- | --- |
| Windows installer | Yes |
| Linux AppImage | Yes |
| Linux .deb | Yes (still in beta; asks for your password) |
| Windows portable | No. **Settings** links to the download page. |
| macOS | Not yet. **Settings** links to the download page. |

Versions released before this feature can't update themselves. Install a newer version once the usual
way, and from then on you can update inside the app.

## How your data is stored

**Plain text books** keep each collection in its own readable `.txt` file:

```text
Gmail (2 attributes)
    Email: you@example.com
    Password: hunter2

Netflix (2 attributes)
    Email: you@example.com
    Password: correcthorsebattery

End
```

Whether a value is hidden is guessed from its name. If you choose with the eye button instead, the
choice is saved as a tag in front of the name:

```text
Gmail (3 attributes)
    Password: hunter2
    [hidden] Recovery email: backup@example.com
    [shown] PIN hint: year we moved

End
```

**Encrypted books** keep everything in a single file named `vault.enc`, with nothing readable written
to disk. The file is laid out like this:

```text
[ 16 bytes - salt ][ 12 bytes - IV ][ N bytes - AES-256-GCM ciphertext ]
```

The encrypted part is a UTF-8 JSON document of the book's collections and entries. The key is derived
from your password with PBKDF2-SHA256 (200,000 iterations).

A book with a **recovery file** uses a second layout. A random data key encrypts the book, and that key
is stored twice: locked with your password's key (AES-256-GCM), and locked to the recovery file's public
key (RSA-OAEP, 3072 bits, SHA-256). Only the recovery file holds the private key.

```text
[ "PVLT" ][ version 2 ][ salt ][ IV ][ data key, password-locked ][ public key ][ data key, recovery-locked ]
[ 12 bytes - IV ][ N bytes - AES-256-GCM ciphertext ]
```

Everything before the second IV is authenticated along with the data, so it can't be altered unnoticed.
Changing the password makes a new data key.

## Security notes

- **Keys stay in memory.** An encryption key exists only while a book is unlocked. Locking removes it, along with any decrypted data on screen.
- **Closing the window doesn't lock your books** while **Close to system tray** is on (the default). Use **Lock All Books**, turn on auto-lock, or quit from the tray menu.
- **Your vault never leaves your computer.** Password Vault doesn't send vault data anywhere. The only connection it makes is to GitHub, when you ask it to check for or download an update.
- **Updates aren't code-signed yet.** Each download is checked against the checksum published with its release, but that checksum comes from the same place as the download.
- **Saving is crash-safe.** Files are written so a crash or power cut can't leave one half-written. An encrypted book keeps its previous version as `vault.enc.bak`, which is removed if you change the password or recovery file, or decrypt the book.
- **One copy at a time.** Only one copy of Password Vault can run, so two copies can't overwrite each other's changes.
- **Auto-lock and clipboard clearing are optional.** Both are in **Settings** and are off by default.
- **Plain text books aren't protected.** They rely entirely on your computer's file permissions, and anyone who can open the folder can read them.
- **This project has not been independently audited.**

## Build from source

You need [Node.js](https://nodejs.org/) 18 or newer.

```bash
git clone https://github.com/Cogito11/Password-Vault.git
cd Password-Vault/Source

npm install        # always run this first, or the build can be missing parts
npm start          # run the app from source
npm test           # run the tests
npm run build      # build installers for your current platform (output goes to Source/dist)
```

A build produces the installers for the system you build on: Windows (installer and portable),
macOS (.dmg and .zip), and Linux (AppImage and .deb).

## Publishing a release

For maintainers.

1. Set the new `version` in `Source/package.json`.
2. Commit, then tag and push: `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. The **Build and Release** workflow builds every platform and uploads the installers, along with the
   `latest*.yml` files that tell installed copies a new version exists.
4. If GitHub creates the release as a draft, publish it. Installed copies only see published releases,
   and only offer a version higher than the one they're running.

In-place updates on macOS need Apple code signing, which the builds don't have yet. Once they do, set
`MAC_IN_PLACE_UPDATES` to `true` in `Source/updater.js`.

## License

[MIT](LICENSE). Built by **Cole Bishop** ([@cogito11](https://github.com/Cogito11)).
