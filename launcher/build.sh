#!/bin/sh
set -eu
cd "$(dirname "$0")"
out="${1:-../Relay Studio.exe}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
gcc -S -std=c17 -mabi=ms -mno-red-zone -fshort-wchar -Os -ffreestanding \
  -fno-unwind-tables -fno-asynchronous-unwind-tables -fno-ident -fno-stack-protector \
  -fno-shrink-wrap -fno-shrink-wrap-separate -fno-merge-constants -Wall -Wextra -Werror -o "$tmp/launch.s" launch.c
node resources.mjs >> "$tmp/launch.s"
python3 assemble.py "$tmp/launch.obj" < "$tmp/launch.s"
ld -mi386pep --entry start --no-insert-timestamp --subsystem console:6.0 \
  --dynamicbase --high-entropy-va --nxcompat --tsaware -s \
  -o "$out" "$tmp/launch.obj" windows.def
file "$out"
