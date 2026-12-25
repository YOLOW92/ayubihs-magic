#!/bin/bash
# 在 sim 上跑的那一半，由 build.sh 叫。K 是要编哪几份
set -e; J=/content/jolt; cd $J; T=jolt57
[ -d emsdk ] || { git clone -q https://github.com/emscripten-core/emsdk; (cd emsdk; ./emsdk install 7.0.5; ./emsdk activate 7.0.5) > emsdk.log 2>&1; }
cmp -s wrap/patch.sh $T/.patch && cmp -s wrap/boxbox.h $T/Jolt/Physics/boxbox.h || { rm -rf $T.new; [ -d orig ] || git clone -q --depth 1 -b v5.7.0 -c advice.detachedHead=false https://github.com/jrouwe/JoltPhysics orig; cp -r orig $T.new; bash wrap/patch.sh $T.new; cp wrap/patch.sh $T.new/.patch; mkdir -p $T; rsync -rc --delete $T.new/ $T/; rm -rf $T.new; touch $T/Jolt/Physics/PhysicsSystem.cpp $T/Jolt/RegisterTypes.cpp; } # 用内容比，没变的文件不重编
source emsdk/emsdk_env.sh > /dev/null 2>&1; mkdir -p dist
for k in $K; do
  F="-O3 -std=c++17 -flto -fno-exceptions -fno-rtti -DNDEBUG -DJPH_OBJECT_LAYER_BITS=32 -msimd128 -msse4.2 -ffp-contract=off -I$J/$T"; L="-sSTACK_SIZE=1048576 -sMALLOC=emmalloc"
  case $k in *rx*) F="$F -mrelaxed-simd -mfma -mavx";; esac
  case $k in mt*) F="$F -pthread"; L="-sPTHREAD_POOL_SIZE=Module.poolSize -sPTHREAD_POOL_SIZE_STRICT=0 -sMALLOC=mimalloc -sSTACK_SIZE=1048576 -sDEFAULT_PTHREAD_STACK_SIZE=1048576";; esac
  case $k in *prof*) L="$L --profiling-funcs";; esac
  O=obj/$k; mkdir -p $O
  { echo "all: $(cd $T; find Jolt -name '*.cpp' | grep -v '/Hair/\|/Compute/\|Renderer' | tr / @ | sed "s|^|$O/|;s|cpp$|o|" | tr '\n' ' ') $O/wrap.o"
    (cd $T; find Jolt -name '*.cpp') | while read f; do echo "$O/$(echo $f | tr / @ | sed 's/cpp$/o/'): $T/$f"; echo "	em++ $F -c \$< -o \$@"; done
    echo "$O/wrap.o: wrap/wrap.cpp"; echo "	em++ $F -c \$< -o \$@"; } > $O/Makefile
  nice make -s -j12 -f $O/Makefile all
  em++ $F $L $O/*.o -o dist/jolt-$k.mjs -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=worker,node -sINITIAL_MEMORY=402653184 -sALLOW_MEMORY_GROWTH=0 -sEXPORTED_RUNTIME_METHODS=HEAPF32,HEAPF64,HEAP32,HEAPU8,UTF8ToString -sASSERTIONS=0 -sFILESYSTEM=0 -sINCOMING_MODULE_JS_API=poolSize,locateFile,wasmBinary
done; ls -la dist
