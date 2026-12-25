#!/bin/sh
cd "$(dirname "$0")" || exit 1
export OPEN_BROWSER=1
if [ -x "./classflow" ]; then
  exec ./classflow
else
  exec go run ../cmd/classflow
fi
