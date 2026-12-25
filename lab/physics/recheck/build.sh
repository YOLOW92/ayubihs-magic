#!/bin/bash
# 复测打包：全部取自已提交的版本（HEAD），不用各方案自己留在机器上的产物。传到 phys、phys2 的 /content/recheck。
#   recheck/build.sh [文件名…]     默认 serve audit complete；例外：tune 的 wasm 没进库，用 .run/tune 里那份
set -e; cd "$(dirname "$0")/../../.."; O=$PWD/.run/recheck; T=$PWD/lab/physics/recheck; rm -rf $O/tree $O/tunetree; mkdir -p $O/tree $O/tunetree $O/main $O/tune; REF=$(cat lab/physics/REF); HEADTAG="$REF+lab $(git log -1 --format=%h -- lab/physics)"
git archive HEAD lab/physics | tar -x -C $O/tree; git archive $REF src/destruction src/core src/city/layout.json | tar -x -C $O/tree; cp -r $O/tree/src $O/tunetree/; ln -sfn $PWD/node_modules $O/node_modules
rm -rf $O/tree/lab/physics/recheck; cp -r $T $O/tree/lab/physics/recheck; (cd $O/tunetree && patch -s -p1 < $O/tree/lab/physics/tune/src.patch); cp $O/tree/lab/physics/tune/src/knobs.ts $O/tunetree/src/destruction/sim/
cat > $O/rd.mjs <<X
const O='$O',L=O+'/tree/lab/physics',tune=process.env.K==='tune';
export default { input: process.env.IN, platform: 'node', tsconfig: false, external: [/^node:/], resolve: { alias: tune ? { '#src': O+'/tunetree/src', '#rjs': '$PWD/.run/tune/rjs', '#tune': L+'/tune' } : { '#src': O+'/tree/src' } },
  plugins: [{ name: 'e', resolveId(id, from) { if (id === '../engines/index' && from && !from.includes('/tune/')) return tune ? L+'/tune/engines.ts' : L+'/recheck/index.ts'; } }],
  transform: { define: { __SRC_TAG__: JSON.stringify('$HEADTAG'), 'import.meta.env.BASE_URL': '"/"' } }, output: { codeSplitting: false } };
X
b() { K=$1 IN=$2 npx rolldown -c $O/rd.mjs -o $3 > $O/build.log 2>&1 || { cat $O/build.log; exit 1; }; }
for e in ${@:-serve audit complete}; do b main $O/tree/lab/physics/recheck/$e.ts $O/main/$e.mjs; b tune $O/tree/lab/physics/recheck/$e.ts $O/tune/$e.mjs; done; b main $O/tree/lab/physics/islands/worker.ts $O/main/isl.mjs; b main $O/tree/lab/physics/tools/score.ts $O/main/score.mjs
mkdir -p $O/main/data $O/main/jolt; cp $O/tree/lab/physics/jolt/dist/jolt-{mt,st}.* $O/main/jolt/; rm -rf $O/main/data/rapier-src; cp -r $O/tree/lab/physics/rapier-src/wasm $O/main/data/rapier-src; mkdir -p $O/tune/pkg; cp -r .run/tune/pkg/all $O/tune/pkg/; cp $T/driver.mjs $T/*.sh $O/; echo "$HEADTAG" > $O/tag
for H in phys phys2; do (ssh -F .run/ssh_config $H mkdir -p /content/recheck/out; rsync -e "ssh -F .run/ssh_config" -a --exclude tree --exclude tunetree --exclude node_modules --exclude out $O/ $H:/content/recheck/; ssh -F .run/ssh_config $H 'cd /content/recheck; for d in main tune; do mkdir -p $d/data; ln -sfn /content/physlab/data/city.pack $d/data/city.pack; ln -sfn /content/physlab/data/snap $d/data/snap; done; md5sum /content/physlab/data/snap/* /content/physlab/data/city.pack' ) & done; wait
