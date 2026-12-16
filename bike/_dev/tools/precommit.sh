#!/bin/bash
# Checks run before each wip commit: syntax of changed files, node tests, page load, one render.
cd /home/user/a20r.github.io
S=/tmp/claude-0/s/474607683141/scratchpad
git status --short --untracked-files=all
for f in $(git status --short --untracked-files=all | awk '{print $2}' | grep -E '\.m?js$'); do
  [ -f "$f" ] && (node --check "$f" || echo "SYNTAX FAIL $f")
done
node --test bike/tests/ 2>&1 | grep -E "^not ok|^# (pass|fail|tests)"
free -m | sed -n 2p
node $S/tools/app-check.mjs 2>&1 | tail -2
node $S/tools/shot.mjs --out $S/shots/pre_commit.png --cam 20,8,3.2 --size 1400x900 2>&1 | tail -1 | grep -o '"ready":[a-z]*\|"calls":[0-9]*\|"triangles":[0-9]*\|"missing":\[[^]]*\]' | tr '\n' ' '
echo
