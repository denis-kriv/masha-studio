#!/bin/zsh
set -eu
cd "${0:A:h}/.."
source scripts/common.zsh
[[ -x "$runtime/.venv/bin/python" ]] || fail 'Сначала выполните make install.'
case "$1" in
  open)
    [[ -d "$app" ]] || fail 'Сначала выполните make install.'
    exec /usr/bin/open "$app" ;;
  start)
    [[ -f "$runtime/scripts/start.zsh" ]] || fail 'Сначала выполните make install.'
    exec /bin/zsh "$runtime/scripts/start.zsh" ;;
  backup)
    resolve_data
    export MASHA_BACKUPS="$support/backups"
    exec "$runtime/.venv/bin/python" "$runtime/scripts/backup.py" ;;
  data)
    resolve_data
    echo "$MASHA_DATA"
    if [[ -d "$MASHA_DATA" ]]; then open "$MASHA_DATA"; else open "$support"; fi ;;
  test)
    exec "$runtime/.venv/bin/python" -m unittest tests.test_backup ;;
  *) fail 'Неизвестная команда.' ;;
esac
