#!/bin/bash
# 云机器上：把 patches/ 打到干净的源码上。补丁没变就不动，免得整个重编。
cd /content/rust; P=rp/patches; S=$(cat $P/*.patch | md5sum); [ "$S" = "$(cat .patched 2>/dev/null)" ] && exit 0
[ -d rayon-core ] || { cp -r cargo/registry/src/*/rayon-core-1.13.0 rayon-core; chmod -R u+w rayon-core; }
[ -d rayon-core/.git ] || (cd rayon-core; git init -q; git add -A; git -c user.name=x -c user.email=x@x commit -qm base)
for r in rapier parry rayon-core; do (cd $r; git checkout -q -- src; git clean -fdq src; git apply ../$P/$r.patch) || exit 1; done; echo "$S" > .patched; echo 补丁打好了
