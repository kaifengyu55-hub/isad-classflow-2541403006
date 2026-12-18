#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
read -rsp '粘贴教师管理链接（隐藏输入） ' link
echo
printf '%s\n' "${link##*#}" | node archive.js "$@"
