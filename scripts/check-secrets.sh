#!/usr/bin/env bash
# 저장소에 API 키나 토큰이 들어가지 않았는지 검사한다. 키는 Vercel 환경변수에만 둔다.
set -euo pipefail
pattern='(GENRANK_API_KEY[[:space:]]*=[[:space:]]*[A-Za-z0-9_-]{8,}|Bearer[[:space:]]+[A-Za-z0-9._-]{20,}|gr_(live|test)?_?[A-Za-z0-9]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)'
if git grep -nIE "$pattern" -- . ':!scripts/check-secrets.sh'; then
  echo "API 키나 토큰으로 보이는 값이 저장소에 있어요. 지우고 환경변수로 옮기세요." >&2
  exit 1
fi
if git ls-files | grep -E '(^|/)\.env$'; then
  echo ".env 파일이 저장소에 올라가 있어요." >&2
  exit 1
fi
echo "키·토큰 노출 없음"
