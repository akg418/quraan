#!/usr/bin/env bash
# Uploads audio/ to a Cloudflare R2 bucket (S3 API) and allows the site to fetch it (CORS).
# Needs: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${R2_ACCOUNT_ID:?}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}" "${R2_BUCKET:?}"
export AWS_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY AWS_DEFAULT_REGION=auto
EP="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"

aws s3api put-bucket-cors --endpoint-url "$EP" --bucket "$R2_BUCKET" --cors-configuration \
  '{"CORSRules":[{"AllowedOrigins":["*"],"AllowedMethods":["GET","HEAD"],"AllowedHeaders":["*"],"MaxAgeSeconds":86400}]}'

aws s3 sync audio/ "s3://${R2_BUCKET}/" --endpoint-url "$EP" --exclude "*.part" \
  --content-type audio/mpeg --cache-control "public, max-age=31536000, immutable"
