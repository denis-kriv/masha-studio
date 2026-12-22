#!/bin/zsh
set -eu
cd "${0:A:h}/.."
source scripts/common.zsh
export MASHA_PORT=${MASHA_PORT:-8743}
[[ "$MASHA_PORT" == <1024-65535> && "$MASHA_PORT" != 8744 && "$MASHA_PORT" != 0* ]] || fail 'Недопустимый локальный порт.'
url="http://127.0.0.1:$MASHA_PORT"
studio_up() {
  curl -fsS --noproxy '*' --max-time 2 "$url/api/info" 2>/dev/null | grep -q '"speech"'
}

if studio_up; then
  echo "Студия уже работает · $url"
  if [[ -z "${MASHA_NO_OPEN:-}" ]]; then open "$url/#projects"; fi
  exit 0
fi
if curl --noproxy '*' -s --max-time 2 -o /dev/null "$url/"; then
  fail "Адрес $url уже занят другой программой."
fi
resolve_data
[[ -x .venv/bin/python && -f dist/index.html ]] || fail 'Установка неполная. Повторите make install.'
.venv/bin/python sample.py
echo "Студия на этом Mac · $url"
if [[ -z "${MASHA_NO_OPEN:-}" ]]; then
  (for n in {1..100}; do
    if studio_up; then open "$url/#projects"; break; fi
    sleep .25
  done) &
fi
exec .venv/bin/python server.py
