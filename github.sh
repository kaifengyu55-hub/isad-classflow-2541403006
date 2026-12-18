#!/bin/sh
set -eu
cd "$(dirname "$0")"
gh auth status || gh auth login --web --git-protocol https
gh auth setup-git
npm ci
npm test
npm run build
test -d .git || git init -b main
git add .github .gitignore *.js package*.json *.sh README.md
git diff --cached --quiet || git -c user.name=Diandao -c user.email=diandao@localhost commit -m 'Class attendance'
if git remote get-url origin >/dev/null 2>&1; then
 git push -u origin HEAD:main
else
 gh repo create diandao-class --private --source=. --remote=origin --push
fi
