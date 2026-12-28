#!/bin/bash
# Build in a local workspace, keeping shared Windows dependencies untouched.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
root=$PWD
[[ $(uname -s) == Darwin ]] || { echo '仅适用于 Mac'; exit 1; }
export PATH="/Applications/ChatGPT.app/Contents/Resources:/opt/homebrew/bin:/usr/local/bin:$PATH"
node -e 'if (+process.versions.node.split(".")[0] < 22) throw Error("需要 Node 22+")'
cache="${TMPDIR:-/tmp}/cardlink-mac-$UID"
mkdir -p "$cache"
[[ -O "$cache" && ! -L "$cache" ]] || exit 1
chmod 700 "$cache"
stage=$(mktemp -d "$cache/build.XXXXXXXX")
tools="$stage/tools"
stage="$stage/project"
mkdir "$stage" "$tools"
echo "本机工作目录 $stage"
rsync -a --exclude=node_modules --exclude='._*' --exclude=.git --exclude=dist --exclude=web-dist --exclude=output --exclude='.env*' \
  package.json pnpm-lock.yaml pnpm-workspace.yaml patches build.mjs tsconfig.json scripts src web rails-native assets tests cardlink-harness LICENSE THIRD_PARTY_NOTICES.txt "$stage/"
cd "$stage"
pm="$cache/pnpm-10.28.2.tgz"
expected='QYcvA3rSL3NI47Heu69+hnz9RI8nJtnPdMCPGVB8MdLI56EVJbmD/rwt9kC1Q43uYCPrsfhO1DzC1lTSvDJiZA=='
verify() {
  node -e 'const digest=require("node:crypto").createHash("sha512").update(require("node:fs").readFileSync(process.argv[1])).digest("base64"); process.exit(digest===process.argv[2]?0:1)' "$1" "$2"
}
if [[ ! -f "$pm" ]] || ! verify "$pm" "$expected"; then
  curl -fsSL --retry 3 --max-time 120 https://registry.npmjs.org/pnpm/-/pnpm-10.28.2.tgz -o pm.tgz
  verify pm.tgz "$expected"
  mv pm.tgz "$pm"
fi
tar -xzf "$pm" -C "$tools"
# The embedded runtime on Intel Macs cannot load the unsigned Rolldown binding.
if [[ $(uname -m) == x86_64 ]]; then
  runtime="$cache/node-24.14.0.tgz"
  hash='NV5mnAMLpFrq+QQA9dr4K1QIevfFVJwX852fTl9FoMRD7AFsQ0Fsn5Oxjw+m6JyBy4LHLEudt6uevaBq3SIsLQ=='
  if [[ ! -f "$runtime" ]] || ! verify "$runtime" "$hash"; then
    curl -fsSL --retry 3 --max-time 150 https://registry.npmjs.org/node-darwin-x64/-/node-darwin-x64-24.14.0.tgz -o node.tgz
    verify node.tgz "$hash"
    mv node.tgz "$runtime"
  fi
  tar -xzf "$runtime" -C "$tools" package/bin/node
  export PATH="$tools/package/bin:$PATH"
fi
node "$tools/package/bin/pnpm.cjs" install --fetch-timeout=30000 --frozen-lockfile --store-dir "$cache/store" --network-concurrency=12
node "$tools/package/bin/pnpm.cjs" check
node --import tsx --experimental-test-module-mocks --test --test-concurrency=2 tests/{dashboard-refresh,mistake-performance,mistake-write-behavior,note-navigation,bridge-schema}.test.ts
node --test tests/cardlink-mac.test.mjs
node build.mjs --mac-dev
node scripts/verify-mac.mjs "$root"
