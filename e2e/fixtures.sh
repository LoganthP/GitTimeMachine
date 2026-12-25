#!/bin/sh
# Builds the test repositories. DEVELOPMENT FIXTURES, not real projects.
set -eu
here=$(cd "$(dirname "$0")" && pwd); out="$here/work"
rm -rf "$out"; mkdir -p "$out/repos" "$out/recovered"
export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=Fixture GIT_AUTHOR_EMAIL=fixture@example.org GIT_COMMITTER_NAME=Fixture GIT_COMMITTER_EMAIL=fixture@example.org
python3 "$here/../sample/make_sample.py" "$out/repos/fixture-orrery" >/dev/null
printf '\nAn edit that was never committed.\n' >> "$out/repos/fixture-orrery/README.md"
# A tangled history: criss-cross merges, an octopus merge and a second root.
t="$out/repos/fixture-tangle"; git init -q -b main "$t"; cd "$t"
n=0; c() { n=$((n+1)); echo "$1" >> "$1.txt"; git add -A; GIT_AUTHOR_DATE="2025-01-01T00:00:00Z +$n day" GIT_COMMITTER_DATE="$((1735689600+n*7200)) +0000" git commit -qm "$2"; }
m() { n=$((n+1)); GIT_COMMITTER_DATE="$((1735689600+n*7200)) +0000" git merge -q --no-ff -m "$1" $2 $3; }
c base "Base"; git switch -qc a; c a "A one"; git switch -qc b main; c b "B one"
git branch a0 a; git branch b0 b; m "B takes A" a0 ""; git switch -q a; m "A takes B" b0 ""; c a "A two"; git switch -q b; c b "B two"
git switch -qc x main; c x "X one"; git switch -qc y main; c y "Y one"; git switch -q main; m "Octopus" x y
git merge -q --no-ff -m "Join A" a; git merge -q --no-ff -m "Join B" b
git switch -q --orphan pages; c page "Second root"; git switch -q main; git merge -q --allow-unrelated-histories -m "Join pages" pages; git branch -D a0 b0 -q
git clone -q --bare "$t" "$out/repos/fixture-bare.git"
mkdir -p "$out/repos/fixture-empty" && git init -q -b main "$out/repos/fixture-empty"
# A history that trips several health signals.
u="$out/repos/fixture-busy"; git init -q -b main "$u"; cd "$u"; for i in 1 2 3 4 5 6 7 8 9 10 11 12; do echo "$i" >> hot.txt; [ "$i" = 3 ] && head -c 1300000 /dev/zero > big.bin; [ "$i" = 5 ] && seq 1 3000 > huge.txt; git add -A; git commit -qm "Step $i"; done
# 4,200 commits on 61 lines, and a history in which Git cannot say what came first.
python3 "$here/generate.py" large | (git init -q -b main "$out/repos/fixture-large" && git -C "$out/repos/fixture-large" fast-import --quiet)
python3 "$here/generate.py" ties | (git init -q -b main "$out/repos/fixture-ties" && git -C "$out/repos/fixture-ties" fast-import --quiet)
for r in large ties; do git -C "$out/repos/fixture-$r" reset -q --hard main; done
# Unusual states: a shallow clone, a detached HEAD, and a repository with one lost blob.
f="$out/repos/fixture-orrery"
git clone -q --depth 3 "file://$f" "$out/repos/fixture-shallow"
git clone -q "$f" "$out/repos/fixture-detached" && git -C "$out/repos/fixture-detached" checkout -q --detach v0.2.0
git clone -q --no-local "$f" "$out/repos/fixture-broken" && cd "$out/repos/fixture-broken"
b=$(git rev-parse HEAD:docs/maths.md); mv .git/objects/pack "$out/pack"; for p in "$out"/pack/*.pack; do git unpack-objects -q < "$p"; done; rm -rf "$out/pack"
rm -f ".git/objects/$(echo "$b" | cut -c1-2)/$(echo "$b" | cut -c3-)"
cd "$out"
[ "$(id -u)" = 0 ] && chown -R 1000:1000 "$out" || true
