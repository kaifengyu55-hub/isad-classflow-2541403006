#!/bin/sh
set -eu
cd "$(dirname "$0")"
NODE=node
if [ -f ./runtime/node ]; then NODE=./runtime/node; fi
export OPEN_BROWSER=1
exec "$NODE" classroom.cjs
