#!/bin/bash
# 编原生对照程序，放到 phys 的 /content/physjolt/native。NAME 换名，FL 加编译选项
cd "$(dirname "$0")/../../.."; tools/gpu.sh push phys2 lab/physics/jolt/ /content/jolt/wrap/
tools/gpu.sh ssh phys2 "set -e; cd /content/jolt; O=obj/n-${NAME:-native}; mkdir -p \$O; F='-O3 -std=c++17 -fno-exceptions -fno-rtti -DNDEBUG -DJPH_OBJECT_LAYER_BITS=32 -march=x86-64-v3 -ffp-contract=off -Ijolt57 -pthread ${FL}'
{ echo \"all: \$(cd jolt57; find Jolt -name '*.cpp' | grep -v '/Hair/\|/Compute/\|Renderer' | tr / @ | sed \"s|^|\$O/|;s|cpp\$|o|\" | tr '\n' ' ')\"; (cd jolt57; find Jolt -name '*.cpp') | while read f; do echo \"\$O/\$(echo \$f | tr / @ | sed 's/cpp\$/o/'): jolt57/\$f\"; echo \"	g++ \$F -c \\\$< -o \\\$@\"; done; } > \$O/Makefile
nice make -s -j12 -f \$O/Makefile all; g++ \$F wrap/native.cpp \$O/*.o -o ${NAME:-native}" && tools/gpu.sh pull phys2 /content/jolt/${NAME:-native} .run/physjolt/ && tools/gpu.sh push phys .run/physjolt/${NAME:-native} /content/physjolt/
