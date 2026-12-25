#!/bin/bash
# 从两份副本生成 src.patch：lab/threads/load/mkpatch.sh <改前副本> <改后副本>。新文件在 lab/threads/load/src 和 core/budget.ts，不进补丁
cd "$HOME/try" || exit 1; T=$(mktemp -d); cp -r "$1/src" "$T/a"; cp -r "$2/src" "$T/b"; rm -rf "$T/b/load"; (cd "$T" && git diff --no-index --no-prefix --no-color a b | sed -E 's#^diff --git a/(.*) b/#diff --git src/\1 src/#; s#^--- a/#--- src/#; s#^\+\+\+ b/#+++ src/#') > lab/threads/load/src.patch; rm -rf "$T"; grep -c '^diff' lab/threads/load/src.patch
