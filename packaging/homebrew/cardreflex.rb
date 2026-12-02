cask "cardreflex" do
  version "1.18.30"
  sha256 "176e17f19a14cc52958d69c6e013b3f3013aa3c8d069660876096b2ca81db805"

  url "https://github.com/Jaydewg/cardmirror/releases/download/v#{version}/CardReflex-#{version}-universal.dmg",
      verified: "github.com/Jaydewg/cardmirror/"
  name "CardReflex"
  desc "Verbatim-compatible evidence editor for policy debate"
  homepage "https://github.com/Jaydewg/cardmirror"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on macos: ">= :monterey"

  app "cardmirror.app"

  # Not notarized: clear quarantine so Gatekeeper doesn't block first launch.
  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-dr", "com.apple.quarantine", "#{appdir}/cardmirror.app"]
  end

  zap trash: [
    "~/Library/Application Support/@cardmirror/desktop",
    "~/Library/Caches/com.cardmirror.app*",
    "~/Library/Preferences/com.cardmirror.app.plist",
    "~/Library/Saved Application State/com.cardmirror.app.savedState",
  ]
end
