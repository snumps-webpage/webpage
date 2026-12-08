#!/usr/bin/env bash
# sb.sh — 이 프로젝트 전용 Supabase CLI 래퍼.
#
# 레포 루트에 `.env.supabase-token`(권한 600, .gitignore의 `.env.*`로 제외)이 있으면
# 그 안의 Personal Access Token(sbp_...)을 이 프로세스에만 `SUPABASE_ACCESS_TOKEN`으로
# 주입해 실행한다. 전역 `supabase login` 세션(개인 계정)을 건드리지 않는다.
#
# 사용 예:
#   bash scripts/ops/sb.sh projects list
#   bash scripts/ops/sb.sh whoami
#   bash scripts/ops/sb.sh migration list --linked
set -Eeuo pipefail
shopt -s inherit_errexit

case "$-" in
  *x*)
    echo "XX set -x(xtrace)로 돌리지 말 것 — 토큰이 출력된다." >&2
    exit 1
    ;;
  *) ;;
esac

REPO="$(cd "$(dirname "$0")/../.." && pwd -P)"
TOKEN_FILE="$REPO/.env.supabase-token"

trim() {
  local v="$1"
  v="${v#"${v%%[![:space:]]*}"}"
  v="${v%"${v##*[![:space:]]}"}"
  printf '%s' "$v"
}

if [ -e "$TOKEN_FILE" ]; then
  [ -s "$TOKEN_FILE" ] || {
    echo "XX .env.supabase-token 이 비어 있다 — SNUMPS user-scoped PAT(sbp_...)를 넣거나 파일을 지울 것." >&2
    exit 1
  }
  if perm="$(stat -c '%a' "$TOKEN_FILE" 2> /dev/null)" && [ "$perm" != "600" ] && [ "$perm" != "400" ]; then
    echo "!! .env.supabase-token 권한이 $perm 이다 — 권장: chmod 600 .env.supabase-token" >&2
  fi
  token=""
  while IFS= read -r line || [ -n "$line" ]; do
    line="$(trim "${line%$'\r'}")"
    case "$line" in
      '' | '#'*) continue ;;
      *) ;;
    esac
    line="${line#export }"
    if [[ "$line" == SUPABASE_ACCESS_TOKEN=* ]]; then
      line="$(trim "${line#SUPABASE_ACCESS_TOKEN=}")"
    fi
    if [[ "$line" =~ ^\"([^\"]*)\"$ ]] || [[ "$line" =~ ^\'([^\']*)\'$ ]]; then
      line="${BASH_REMATCH[1]}"
    fi
    token="$line"
    break
  done < "$TOKEN_FILE"
  [ -n "$token" ] || {
    echo "XX .env.supabase-token 에서 토큰을 읽지 못했다." >&2
    exit 1
  }
  export SUPABASE_ACCESS_TOKEN="$token"
fi

exec supabase --workdir "$REPO" "$@"
