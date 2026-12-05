#!/usr/bin/env python3
"""Print the top-level .app bundle name inside a release's mac .zip.

Usage: mac-bundle-name.py <zip URL>

Reads only the zip's central directory, using HTTP range requests, so it
fetches a few hundred KB instead of the ~200 MB archive. package-managers.yml
uses it so the cask's `app` stanza always matches the bundle that actually
shipped: 1.18.30 and earlier ship "cardmirror.app", later releases
"CardReflex.app". Standard library only.
"""

import io
import sys
import urllib.request
import zipfile


class HttpRangeFile(io.RawIOBase):
    def __init__(self, url):
        head = urllib.request.Request(url, method="HEAD")
        with urllib.request.urlopen(head) as r:
            self.url = r.url  # follow GitHub's redirect to the asset host once
            self.size = int(r.headers["Content-Length"])
        self.pos = 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=io.SEEK_SET):
        base = {io.SEEK_SET: 0, io.SEEK_CUR: self.pos, io.SEEK_END: self.size}[whence]
        self.pos = base + offset
        return self.pos

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.size - self.pos
        if n == 0 or self.pos >= self.size:
            return b""
        end = min(self.pos + n, self.size) - 1
        req = urllib.request.Request(self.url, headers={"Range": f"bytes={self.pos}-{end}"})
        with urllib.request.urlopen(req) as r:
            data = r.read()
        self.pos += len(data)
        return data


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    names = zipfile.ZipFile(HttpRangeFile(sys.argv[1])).namelist()
    bundles = sorted({n.split("/", 1)[0] for n in names if n.split("/", 1)[0].endswith(".app")})
    if len(bundles) != 1:
        sys.exit(f"expected exactly one top-level .app, found: {bundles}")
    print(bundles[0])


if __name__ == "__main__":
    main()
