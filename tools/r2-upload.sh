#!/bin/bash
# Uploads public/work (images and video) to the Cloudflare R2 bucket.
# Needs: `npx wrangler login` once. Usage: npm run media:upload [bucket]
set -e
BUCKET="${1:-aananta-media}"
cd "$(dirname "$0")/../public"
find work -type f ! -name '.DS_Store' | while read -r f; do
  echo "up  $f"
  npx --yes wrangler r2 object put "$BUCKET/$f" --file "$f" --remote \
    --cache-control "public, max-age=31536000, immutable" >/dev/null
done
echo "done: $(find work -type f | wc -l | tr -d ' ') files in $BUCKET"
