#!/bin/bash
# 人偶物理实测，在 sim 机器上跑：assets-src/mannequin/phys/run.sh [项目,项目]   项目 idle nudge blast quake lightning frost shatter meteor wind gravity
# T='{"arm":0.5}' 改断开门槛
cd "$(dirname "$0")/../../.."; mkdir -p .run/mannequin; npx rolldown assets-src/mannequin/phys/probe.ts -o .run/mannequin/probe.mjs --platform node 2>&1 | grep -iE 'error|cannot|unresolved'
tools/gpu.sh ssh art16 'mkdir -p /content/mq' && tools/gpu.sh push art16 .run/mannequin/probe.mjs /content/mq/probe.mjs && tools/gpu.sh ssh art16 "ls /content/destr/node >/dev/null && cd /content/mq && T='$T' timeout ${LIMIT:-150} /content/destr/node probe.mjs $*; uptime"
