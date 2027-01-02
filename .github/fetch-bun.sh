#!/usr/bin/env bash
# Puts the pinned Bun where setup-bun looks before it downloads anything. GitHub's release downloads now and then answer
# one request with a 403 that the next request does not get, and setup-bun gives up on the first (oven-sh/setup-bun#197).
set -euo pipefail

version=1.4.2
sha256=36368faef7527875d5ffa52e53cd48021741f2a83eb6208a8dd64068d422a913

folder=$(mktemp -d)
# Those refusals can last longer than a few seconds, so up to five tries, 25 s apart unless the reply's Retry-After
# says otherwise: quick refusals use them all up in about 100 s, so a longer outage still fails. Each try is capped at
# 60 s. curl checks its 150 s retry limit before it waits, not before it starts, so a last try can start at about 175 s
# and end by about 235 s, well inside the 10 minutes of the shortest job that runs this.
curl -fsSL --proto '=https' --connect-timeout 20 --max-time 60 --max-filesize 104857600 \
  --retry 4 --retry-delay 25 --retry-max-time 150 --retry-all-errors \
  -o "$folder/bun.zip" "https://github.com/oven-sh/bun/releases/download/bun-v${version}/bun-linux-x64.zip"
echo "${sha256}  $folder/bun.zip" | sha256sum -c -
mkdir -p "$HOME/.bun/bin"
unzip -q -j "$folder/bun.zip" bun-linux-x64/bun -d "$HOME/.bun/bin"
