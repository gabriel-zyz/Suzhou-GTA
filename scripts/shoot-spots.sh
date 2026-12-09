#!/bin/bash
# 一级地标的判官机位整套拍：scripts/shoot-spots.sh 机位文件 出图目录 [night]（在仓库根目录跑）。
# 机位文件是「名字 x,y,h tx,ty,th」一组组空白隔开（data/cache/landmarks/pj/spots.txt 那种）。白天 10:30 晴、夜里 21:00 晴，timestop。
# 一个 shot.mjs 进程拍完整套（B238 前每张单起一次 vite 和 Chrome，一套 30 张要半小时）；漏拍的单张补拍两次。
# 有张没拍出来退出码 5，没有 node_modules 退出码 4（12-09，原来全失败也返回 0）。
# 拍图期间 src/、scripts/、public/data/ 有文件改过就报错、退出码 3，整套作废重拍（ISSUES B235「复发」）。
set -u
spots=$1; out=$2; mode=${3:-day}
time=10:30; [ "$mode" = night ] && time=21:00
mkdir -p "$out" data/cache/shots
[ -d node_modules ] || { echo "!!! 没有 node_modules，先 npm ci" >&2; exit 4; }
missing=0
mark=$(mktemp -t shootmark); touch "$mark"
read -ra T < <(tr '\n' ' ' < "$spots")
names=(); for ((i=0;i<${#T[@]};i+=3)); do names+=("${T[i]}"); rm -f "data/cache/shots/${T[i]}.png"; done
QUERY="time=$time&day=300&weather=晴&timestop" timeout 1800 node scripts/shot.mjs "${T[@]}" 2>&1 | grep -v "^/" | grep -iv "^\s*$" | head -40
for ((i=0;i<${#T[@]};i+=3)); do n=${T[i]}
  for t in 1 2; do [ -f "data/cache/shots/$n.png" ] && break
    QUERY="time=$time&day=300&weather=晴&timestop" timeout 300 node scripts/shot.mjs "$n" "${T[i+1]}" "${T[i+2]}" > /dev/null 2>&1; done
  if [ -f "data/cache/shots/$n.png" ]; then mv "data/cache/shots/$n.png" "$out/"; else echo "!!! $n 没拍出来" >&2; missing=$((missing+1)); fi
done
changed=$(find src scripts public/data -type f -newer "$mark" 2>/dev/null | head -5); rm -f "$mark"
if [ -n "$changed" ]; then echo "!!! 拍图期间源码或数据改过，这一套图作废，重拍：" >&2; echo "$changed" >&2; exit 3; fi
ls "$out" | wc -l
if [ "$missing" -gt 0 ]; then echo "!!! $missing 张没拍出来" >&2; exit 5; fi
