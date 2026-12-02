# Homebrew cask `cardreflex`

`cardreflex.rb` is the canonical copy of the cask that lives in the tap
[`Jaydewg/homebrew-tap`](https://github.com/Jaydewg/homebrew-tap) as
`Casks/cardreflex.rb`. Users install with:

```sh
brew install --cask jaydewg/tap/cardreflex
```

Tap trust (Homebrew 6 and later): installing by the full name
`jaydewg/tap/cardreflex` trusts that cask on its own, so users need no
extra step. `brew tap jaydewg/tap` followed by a short-name
`brew install --cask cardreflex` fails until they run
`brew trust --cask jaydewg/tap/cardreflex`. INSTALL.md always uses the
full name for that reason.

### Why a personal tap

The official `homebrew/cask` repository requires notarized apps (and a
popularity bar). CardReflex's mac build is self-signed, not notarized,
so it lives in our own tap, which nobody but us reviews.

### Bundle name

The `app` stanza has to match the bundle inside the dmg. 1.18.30 and
earlier ship `cardmirror.app`, because electron-builder names the mac
bundle after `executableName`. Later releases ship `CardReflex.app`,
because `electron-builder.config.cjs` sets `mac.executableName`.
`package-managers.yml` reads the real name from each release's mac zip
(`mac-bundle-name.py`) and rewrites `app` and the postflight path, so
this file's `app` line is only the last released value. The tap's
`test-cask.yml` takes its path from the cask, so it follows the change.

### What the cask does

- Installs the universal dmg from the GitHub release for `version`.
- `postflight` strips `com.apple.quarantine`, so Gatekeeper doesn't
  block the first launch (the same thing the README's `xattr -cr`
  step does by hand).
- `auto_updates true`: the app updates itself (electron-updater), so
  `brew upgrade` leaves it alone unless run with `--greedy`.
- `zap` removes the userData folder. That folder is
  `~/Library/Application Support/@cardmirror/desktop`, pinned by
  `user-data-pin.ts`, not named after the brand.

## Releasing an update

Automatic: `.github/workflows/package-managers.yml` runs when a stable
release is published. It renders this file with the new `version` and
`sha256` and pushes it to the tap. The tap's own `test-cask.yml` then
installs it on a macOS runner. It needs the `HOMEBREW_TAP_TOKEN` repo
secret (a fine-grained PAT, Contents read/write on `homebrew-tap` only).

The `version`/`sha256` lines here don't need bumping by hand; CI
overwrites them. Edit this file only when the cask's shape changes
(new zap path, different artifact name, ...). The next release carries
the change to the tap.

### By hand (fallback)

```sh
cd path/to/homebrew-tap
# sha256 straight from GitHub's asset digest:
gh api repos/Jaydewg/cardmirror/releases/tags/vX.Y.Z \
  -q '.assets[] | select(.name=="CardReflex-X.Y.Z-universal.dmg") | .digest'
# edit Casks/cardreflex.rb: version "X.Y.Z", sha256 "<digest without sha256:>"
brew style Casks/cardreflex.rb
git commit -am "cardreflex X.Y.Z" && git push
```

## Checking it

```sh
brew tap jaydewg/tap
brew trust --cask jaydewg/tap/cardreflex       # Homebrew >= 6 (tap trust)
brew audit --cask --strict --online jaydewg/tap/cardreflex
brew livecheck --cask jaydewg/tap/cardreflex   # should print the latest stable tag
```

The tap's **Test cask** workflow (Actions tab, or any push touching
`Casks/`) runs the full check on a macOS runner: it installs the cask,
confirms the quarantine flag is gone, launches the app, then runs
`uninstall --zap` and checks the cleanup.
