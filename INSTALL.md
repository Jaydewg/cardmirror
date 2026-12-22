# Installing CardReflex

Find your system, then use the quickest option or jump to the full steps.

> [!WARNING] 
> The winget install option is currently pending on the PR being merged into winget-pkgs.

> [!NOTE] 
> Microsoft Store will lag behind the official version.

| System | Quickest | Other options |
|---|---|---|
| [**Windows**](#windows) | `winget install JaydenWang.CardReflex` | [Microsoft Store](#option-2-microsoft-store) · [installer download](#option-3-download-the-installer) |
| [**macOS**](#macos) | `brew install --cask jaydewg/tap/cardreflex` | [.dmg download](#option-2-download-the-dmg) |
| [**Linux**](#linux) | [AppImage download](#linux) | [.pacman (Arch)](#arch-and-arch-based-distributions) |
| [**Chromebook**](#chromebook) (Intel/AMD) | [AppImage via the Linux environment](#chromebook) | none |

Already installed? See [Updating](#updating) or [Uninstalling](#uninstalling).

The package-manager commands (winget, Homebrew) also skip the
first-launch security warnings. All downloads are on the
[Releases page](https://github.com/Jaydewg/cardmirror/releases/latest).

---

## Windows

### Option 1: winget (recommended)

winget is built into Windows 10 and 11. Open **Terminal** (or
PowerShell) and run:

```powershell
winget install JaydenWang.CardReflex
```

You won't see a SmartScreen warning. CardReflex appears in the Start
menu when it's done.

### Option 2: Microsoft Store

There's a signed Microsoft Store version too. Its listing is
invite-only for now. Once it's public, you'll be able to install it
from the Store app or with `winget install 9PNNWSF2BC1T`.

The Store version gets its updates from the Store, which can be a few
days behind the Releases page because of review.

### Option 3: Download the installer

1. Download `CardReflex-Setup-x.x.x.exe` from the
   [Releases page](https://github.com/Jaydewg/cardmirror/releases/latest).
2. Run it. It installs for your user account only, so you don't need
   to be an administrator.
3. **First launch only:** SmartScreen may say "Windows protected your
   PC." Click **More info**, then **Run anyway**. This appears because
   the installer isn't code-signed.

---

## macOS

One download covers both Apple Silicon (M1 and later) and Intel Macs.
You need macOS 12 (Monterey) or newer.

### Option 1: Homebrew (recommended)

If you have [Homebrew](https://brew.sh), run:

```sh
brew install --cask jaydewg/tap/cardreflex
```

That's it. Homebrew handles the Gatekeeper step below for you.

### Option 2: Download the .dmg

1. Download `CardReflex-x.x.x-universal.dmg` from the
   [Releases page](https://github.com/Jaydewg/cardmirror/releases/latest).
2. Open it and drag **CardReflex** into **Applications**.
3. **First launch only.** CardReflex isn't notarized by Apple, so
   Gatekeeper stops it the first time. What you'll see depends on your
   macOS version:
   - **"Apple cannot check it for malicious software"**: in Finder →
     Applications, **right-click** (or Control-click) **CardReflex** and
     choose **Open**, then **Open** again. After that it opens normally.
   - **"is damaged and can't be opened"**: open **Terminal** (Spotlight
     → "Terminal"), run the command below, and enter your password:
     ```sh
     sudo xattr -cr /Applications/CardReflex.app
     ```
     Then open it normally.

> **Installed version 1.18.30 or earlier?** That release's app is named
> **cardmirror** in Finder, and it keeps that name when it updates itself.
> Use `/Applications/cardmirror.app` in the command above.

---

## Linux

1. Download `cardreflex-x.x.x.AppImage` from the
   [Releases page](https://github.com/Jaydewg/cardmirror/releases/latest).
   It works on any modern x86-64 distro.
2. Make it executable and run it:
   ```sh
   chmod +x cardreflex-x.x.x.AppImage
   ./cardreflex-x.x.x.AppImage
   ```
   On most desktops you can double-click it once it's executable.
   If it complains about FUSE, install your distro's `libfuse2`
   package (`libfuse2t64` on Ubuntu 24.04 and later).

### Arch and Arch-based distributions

Download `cardreflex-x.x.x.pacman` from the
[Releases page](https://github.com/Jaydewg/cardmirror/releases/latest)
and install it:

```sh
sudo pacman -U cardreflex-x.x.x.pacman
```

> [!NOTE]
> **Had the CardMirror `.pacman` installed?** The package is now named
> CardReflex. Run the command above once yourself and answer **y** when
> pacman asks to remove CardMirror. The app's own update can't answer
> that for you, so it fails until you do. Your settings and documents
> stay where they are, and later updates work from inside the app again
> (they ask for your password).

---

## Chromebook

Intel/AMD Chromebooks can run the AppImage through the built-in Linux
environment. ARM Chromebooks can't run it yet. Follow the
[Chromebook steps in the README](README.md#modern-chromebooks).

---

## Updating

CardReflex updates itself. It checks quietly at launch and once a day,
then shows "Update x.y.z ready — restart to install" in the status bar
when a new version has downloaded. Nothing installs until you click
it. You can turn checks off, or pause them for a week (handy at a
tournament), under Settings → General → "About this install".

You can also update through the package manager you installed with:

| Installed with | Update command |
|---|---|
| winget | `winget upgrade JaydenWang.CardReflex` |
| Homebrew | `brew upgrade --cask --greedy cardreflex`. Plain `brew upgrade` skips it because the app updates itself. |
| Microsoft Store | automatic, through the Store |
| Direct download | use the in-app update, or download the new version |

---

## Uninstalling

| Installed with | Uninstall |
|---|---|
| winget | `winget uninstall JaydenWang.CardReflex` |
| Windows installer | Settings → Apps → Installed apps → CardReflex → Uninstall |
| Homebrew | `brew uninstall --cask cardreflex`. Add `--zap` to delete your settings too. |
| macOS .dmg | drag **CardReflex** (or **cardmirror**, on older installs) from Applications to the Trash |
| AppImage | delete the `.AppImage` file |
| .pacman | `sudo pacman -R CardReflex` |

Uninstalling leaves your documents alone. Your settings and app data
stay in the folder below until you delete it yourself. The folder is
still named after CardMirror on purpose, so settings carry over from
older installs.

- **Windows:** `%APPDATA%\@cardmirror\desktop`
- **macOS:** `~/Library/Application Support/@cardmirror/desktop`
- **Linux:** `~/.config/@cardmirror/desktop`

---

**CardReflex Lite** (no AI, no internet features) is only available
as a direct download from the Releases page. Look for files with
`Lite` in the name.
