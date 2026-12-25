#!/bin/bash
# 从整局里截定格场景（在 sim 上现做，几十秒）。产物 /content/physlab/data/snap/*.scene，再取一份回本机 lab/physics/data/snap/
cd "$(dirname "$0")/../.."; S=lab/physics/sim.sh
B='[{"k":"blast","t":0.1,"pos":[-34,0.2,-24],"r":14,"v":18,"up":0.5},{"k":"blast","t":0.6,"pos":[-29,0.2,-20],"r":10,"v":14,"up":0.5},{"k":"blast","t":1.1,"pos":[-54,0.2,-20],"r":14,"v":18,"up":0.5},{"k":"blast","t":1.6,"pos":[-39,0.2,-27],"r":10,"v":14,"up":0.5}]'
G='[{"k":"attract","t":0,"t1":2.5,"pos":[-33,8,-23],"r":15,"a":33,"hold":3.2,"maxMass":9500},{"k":"throw","t":2.5,"pos":[-33,8,-23],"r":9,"dir":[0.956,0.04,-0.29],"v":32}]'
$S sh 'mkdir -p data/snap; rm -f data/snap/*' ; O=/content/physlab/data/snap
$S run dump scene=collapse at=3.5 name=塌楼 out=$O/collapse.scene &
$S run dump scene=meteor at=1.0 name=陨石 out=$O/meteor.scene &
$S run dump scene=gravity at=9 wake=1 name=吸成一团再砸 last=2.5 actions="$G" out=$O/clump.scene &
$S run dump scene=rubble at=13 wake=1 name=废墟全醒加四炮 last=1.6 actions="$B" out=$O/rubble.scene &
$S run dump scene=meteor at=1.5 max=6000 budget=1e9 name=陨石不缩减 out=$O/meteor-nocut.scene & wait
mkdir -p lab/physics/data/snap; tools/gpu.sh pull phys2 $O/ lab/physics/data/snap/
