# winget package `JaydenWang.CardReflex`

`manifests/` mirrors the layout of
[microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs). Each
version is a folder of three YAML files (version, installer,
defaultLocale) using manifest schema 1.28. Users install with:

```powershell
winget install JaydenWang.CardReflex
```

This is the GitHub-release NSIS installer. It's unsigned, installs
per user and updates itself. The Microsoft Store build (signed MSIX,
product ID `9PNNWSF2BC1T`) needs no submission here. Once its listing
is public, `winget install 9PNNWSF2BC1T` works through winget's
built-in `msstore` source.

### Fields worth knowing

- `ProductCode` `dc23ca2b-1c4a-570f-8681-5d552bbee74d` is the per-user
  uninstall key electron-builder writes: a v5 UUID derived from appId
  `com.cardmirror.app`. It's stable for as long as `appId` is, and it's
  how `winget list`/`upgrade` recognise an installed copy.
- `AppsAndFeaturesEntries` holds only the ProductCode. The registry
  DisplayName carries the version ("CardReflex 1.18.30"). The registry
  Publisher comes from `author` in `apps/desktop/package.json`, which
  was "Anthony Trufanov" up to 1.18.30 and "Jayden Wang" after.
- `InstallerSha256` is GitHub's asset digest, uppercased.

## First submission (once)

You can do this from Linux; a Windows machine is optional.

1. Fork, then make a sparse, shallow clone (the full repo is several GB):
   ```sh
   gh repo fork microsoft/winget-pkgs --clone=false --default-branch-only
   git clone --depth 1 --filter=blob:none --sparse https://github.com/Jaydewg/winget-pkgs.git
   cd winget-pkgs
   git sparse-checkout set manifests/j/JaydenWang
   ```
2. Add the manifests on a branch:
   ```sh
   git checkout -b cardreflex-1.18.30
   mkdir -p manifests/j/JaydenWang
   cp -r path/to/cardmirror/packaging/winget/manifests/j/JaydenWang/CardReflex manifests/j/JaydenWang/
   git add manifests/j/JaydenWang
   git commit -m "New package: JaydenWang.CardReflex version 1.18.30"
   git push -u origin cardreflex-1.18.30
   ```
3. Open the PR. The title format is required:
   ```sh
   gh pr create -R microsoft/winget-pkgs --base master --head Jaydewg:cardreflex-1.18.30 \
     --title "New package: JaydenWang.CardReflex version 1.18.30"
   ```
   Fill in the repo's PR template checklist. If you have no Windows
   machine, leave "validated / tested locally" unticked and say so.
4. **CLA:** the `microsoft-github-policy-service` bot comments within
   minutes. Reply exactly as it asks, then tick the CLA box. You only
   do this once per GitHub account.
5. **Validation** (automated, minutes to hours), then a moderator review
   for new packages (usually a few days).

   | Label | Meaning | Do |
   |---|---|---|
   | `Azure-Pipeline-Passed` / `Validation-Completed` | automated checks passed | wait for a moderator |
   | `Needs-Author-Feedback` | someone asked something | answer; push fixes to the same branch |
   | `Validation-Defender-Error` | the unsigned exe was flagged | say it's a false positive and submit the exe at microsoft.com/wdsi/filesubmission |
   | `Validation-Installation-Error` / `Validation-Unattended-Failed` | the silent install failed in the sandbox | open the linked log |
   | `Error-Hash-Mismatch` | the asset changed after publishing | never re-upload assets under an existing tag |

   Fix things on the same branch, then mirror the change here.
6. After the merge, the index refreshes within about a day:
   `winget search cardreflex`.

Optional local check on Windows:
`winget settings --enable LocalManifestFiles` (admin, once), then
`winget validate --manifest <dir>` and `winget install --manifest <dir>`.

## Releasing an update

Automatic: `.github/workflows/package-managers.yml` runs
[winget-releaser](https://github.com/vedantmgoyal9/winget-releaser)
(komac) when a stable release is published. It opens an
`Update: JaydenWang.CardReflex to X.Y.Z` PR from the fork. It needs the
`WINGET_TOKEN` repo secret (a classic PAT with `public_repo`), and
only works once the first submission has merged. Update PRs normally
merge without a moderator.

The bot only edits winget-pkgs. To keep this folder as a mirror, copy
the merged version folder back here when convenient. It isn't required.

### By hand (fallback)

In the sparse clone:
```sh
git remote add upstream https://github.com/microsoft/winget-pkgs.git   # once
git fetch --depth 1 upstream master
git checkout -b cardreflex-X.Y.Z upstream/master
cp -r manifests/j/JaydenWang/CardReflex/1.18.30 manifests/j/JaydenWang/CardReflex/X.Y.Z
```
Then, in the new folder:
- Change `PackageVersion` in all three files.
- In the installer file, change `InstallerUrl`, `InstallerSha256` and `ReleaseDate`.
- In the locale file, change `ReleaseNotesUrl`.

Commit as `Update: JaydenWang.CardReflex to X.Y.Z`, push, then open the PR.
Never edit or delete an already-merged version folder.
