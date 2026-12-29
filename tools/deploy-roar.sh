#!/bin/bash
# Build a clean archive of Shukr and upload it to Roar (upload code read from a private file, not argv).
set -e
cd /opt/data/projects/shukr
# Version control first: every deploy is committed and pushed to GitHub (AkmalNimaladasa/shukr-app) — the live app always matches a commit.
git add -A
git diff --cached --quiet || git commit -qm "Deploy $(date -u +%Y-%m-%dT%H:%MZ)${DEPLOY_MSG:+: $DEPLOY_MSG}"
PATH=/opt/data/.local/bin:$PATH git push -q origin main || { echo "GIT PUSH FAILED — fix before deploying"; exit 1; }
echo "git: $(git rev-parse --short HEAD) pushed to origin/main"
OUT=/opt/data/tools/shukr-deploy.tgz
tar -czf "$OUT" --exclude=node_modules --exclude=.git --exclude=.next --exclude=.venv --exclude=__pycache__ \
  --exclude='.env*' --exclude=MASTER_PROMPT.md --exclude=.uploads --exclude=.data --exclude='*.map' .
echo "members:"; tar -tzf "$OUT" | grep -E '^\./(\.env|MASTER|node_modules|\.uploads)' && { echo "FORBIDDEN FILE IN ARCHIVE"; exit 1; } || true
tar -tzf "$OUT" | wc -l; ls -la "$OUT"
CODE=$(cat /opt/data/tools/.roar_code)
printf 'header = "x-roar-upload-code: %s"\n' "$CODE" | curl -sS --fail-with-body -K - -T "$OUT" -H 'content-type: application/gzip' https://cloud.roar-ai.com/upload
rm -f /opt/data/tools/.roar_code
echo; echo UPLOAD_DONE
