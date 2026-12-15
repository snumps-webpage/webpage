#!/usr/bin/env bash
# sb.sh — 이 프로젝트 전용 Supabase CLI.
#
# - CLI: package.json에 고정한 버전(node_modules/.bin/supabase)만 쓴다. 시스템에 깔린
#   supabase와 무관하다. 없으면 `pnpm install`.
# - 인증: 레포 루트의 `.env.supabase-token`(권한 600, .gitignore의 `.env.*`로 제외)에 둔
#   SNUMPS 계정의 Personal Access Token(sbp_...)을 이 프로세스에만 SUPABASE_ACCESS_TOKEN으로
#   넣는다. 전역 `supabase login` 세션(개인 계정)은 읽지도 바꾸지도 않는다.
#   왜 토큰 파일인가: CLI의 `supabase login`은 세션을 OS 키링에 사용자당 하나로 저장한다
#   (2026-12-16 실측: HOME을 바꿔도 같은 키링을 쓴다). 그래서 프로젝트별 로그인 세션은
#   만들 수 없고, 토큰을 환경 변수로 넘기는 것만 전역 세션과 섞이지 않는다.
#
# 사용:
#   bash scripts/ops/sb.sh login     # 토큰 입력(화면에 안 보임) → 검증 → 저장
#   bash scripts/ops/sb.sh status    # 어떤 CLI·토큰을 쓰는지, SNUMPS 프로젝트가 보이는지
#   bash scripts/ops/sb.sh logout    # 토큰 파일 삭제
#   bash scripts/ops/sb.sh <supabase 명령...>   # 예: migration list --linked
#
# 토큰 파일 없이 전역 로그인 세션으로 돌려야 할 때만 SB_USE_GLOBAL_LOGIN=1.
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
CLI="$REPO/node_modules/.bin/supabase"
readonly PROD_REF=rwlvnttpaqkhpebtebif
readonly DEV_REF=gcahkryexewswzvtfltj

die() {
  echo "XX $*" >&2
  exit 1
}

[ -x "$CLI" ] || die "프로젝트 CLI가 없다 ($CLI) — 레포 루트에서 pnpm install."

# 어떤 경우에도 바깥에서 들어온 토큰은 쓰지 않는다 — 출처가 이 파일뿐이게.
unset SUPABASE_ACCESS_TOKEN

trim() {
  local v="$1"
  v="${v#"${v%%[![:space:]]*}"}"
  v="${v%"${v##*[![:space:]]}"}"
  printf '%s' "$v"
}

# 파일에서 토큰 한 줄을 읽는다. 빈 줄·주석은 건너뛰고, `SUPABASE_ACCESS_TOKEN=`·export·따옴표는 벗긴다.
read_token() {
  local file="$1" line token=""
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
  done < "$file"
  printf '%s' "$token"
}

# 토큰으로 보이는 SNUMPS 프로젝트 ref를 센다(prod·dev 두 개여야 한다). 출력에는 ref만 남긴다.
visible_refs() {
  local out
  out="$(SUPABASE_ACCESS_TOKEN="$1" "$CLI" --workdir "$REPO" projects list -o json < /dev/null 2>&1)" || {
    printf '%s\n' "$out" | grep -vE 'A new version of Supabase CLI|We recommend updating' >&2
    return 1
  }
  printf '%s' "$out" | grep -oE "\"ref\": *\"($PROD_REF|$DEV_REF)\"" | grep -oE "$PROD_REF|$DEV_REF" | sort -u || true
}

cmd_login() {
  local token tmp refs
  [ -t 0 ] || die "login은 터미널에서 직접 실행한다 (토큰을 화면에 보이지 않게 입력받는다)."
  echo "SNUMPS 공용 계정의 Supabase Personal Access Token(sbp_...)을 붙여 넣고 Enter."
  echo "발급: Supabase 대시보드(SNUMPS 계정) → Account → Access Tokens → Generate new token"
  IFS= read -rs -p "token: " token
  echo
  token="$(trim "$token")"
  [[ "$token" =~ ^sbp_[A-Za-z0-9_]+$ ]] || die "sbp_로 시작하는 토큰이 아니다 — 저장하지 않았다."
  echo "확인 중 (projects list)..."
  refs="$(visible_refs "$token")" || die "이 토큰으로 Supabase API 인증에 실패했다 — 저장하지 않았다."
  if ! grep -qx "$PROD_REF" <<< "$refs" || ! grep -qx "$DEV_REF" <<< "$refs"; then
    die "이 토큰으로는 SNUMPS prod($PROD_REF)·dev($DEV_REF)가 둘 다 보이지 않는다 — 개인 계정 토큰이 아닌지 확인. 저장하지 않았다."
  fi
  tmp="$(umask 077 && mktemp "$REPO/.env.supabase-token.XXXXXX")"
  printf '%s\n' "$token" > "$tmp"
  chmod 600 "$tmp"
  mv -f "$tmp" "$TOKEN_FILE"
  echo "저장했다: .env.supabase-token (600). prod·dev 둘 다 보인다."
}

cmd_logout() {
  if [ -e "$TOKEN_FILE" ]; then
    rm -f -- "$TOKEN_FILE"
    echo "토큰 파일을 지웠다. 토큰 자체는 Supabase 대시보드(Account → Access Tokens)에서 폐기할 것."
  else
    echo "토큰 파일이 없다."
  fi
}

load_token() {
  local perm token
  [ -s "$TOKEN_FILE" ] || return 1
  if perm="$(stat -c '%a' "$TOKEN_FILE" 2> /dev/null)" && [ "$perm" != "600" ] && [ "$perm" != "400" ]; then
    echo "!! .env.supabase-token 권한이 $perm 이다 — 권장: chmod 600 .env.supabase-token" >&2
  fi
  token="$(read_token "$TOKEN_FILE")"
  [ -n "$token" ] || die ".env.supabase-token 에서 토큰을 읽지 못했다 — bash scripts/ops/sb.sh login 으로 다시 저장."
  export SUPABASE_ACCESS_TOKEN="$token"
}

cmd_status() {
  local refs
  echo "CLI: $("$CLI" --version 2> /dev/null | head -1) ($CLI)"
  if [ -s "$TOKEN_FILE" ]; then
    load_token
    echo "인증: .env.supabase-token"
    refs="$(visible_refs "$SUPABASE_ACCESS_TOKEN")" || die "토큰 인증 실패 — 만료·폐기됐으면 sb.sh login."
    for r in "$PROD_REF" "$DEV_REF"; do
      if grep -qx "$r" <<< "$refs"; then echo "  보임   $r"; else echo "  안 보임 $r"; fi
    done
  else
    echo "인증: 없음 — bash scripts/ops/sb.sh login"
    exit 1
  fi
}

case "${1:-}" in
  login) cmd_login ;;
  logout) cmd_logout ;;
  status) cmd_status ;;
  *)
    if ! load_token; then
      [ "${SB_USE_GLOBAL_LOGIN:-}" = 1 ] ||
        die "SNUMPS 토큰이 없다 — 먼저 bash scripts/ops/sb.sh login (전역 로그인 세션으로 돌리려면 SB_USE_GLOBAL_LOGIN=1)."
    fi
    exec "$CLI" --workdir "$REPO" "$@"
    ;;
esac
