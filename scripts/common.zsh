# Shared by the installer, its command-line tools and the packaged application.
umask 077
export PATH="/opt/homebrew/opt/openssl@3/bin:/usr/local/opt/openssl@3/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:/Library/Frameworks/Python.framework/Versions/3.13/bin:$PATH"
support="${MASHA_HOME:-$HOME/Library/Application Support/Masha Studio}"
runtime="$support/runtime"
apps="${MASHA_APPS_DIR:-$HOME/Applications}"
app="$apps/Masha Studio.app"

fail() {
  print -ru2 -- "$1"
  exit 1
}

resolve_data() {
  if [[ -z "${MASHA_DATA:-}" && -f "$support/data.path" ]]; then
    MASHA_DATA="$(<"$support/data.path")"
  fi
  export MASHA_DATA="${MASHA_DATA:-$support/data}"
  [[ "$MASHA_DATA" == /* ]] || fail 'MASHA_DATA должен содержать полный путь к папке данных.'
  if [[ -f "$MASHA_DATA/data/studio.sqlite" && ! -f "$MASHA_DATA/studio.sqlite" ]]; then
    fail 'В папке данных оказалась вторая data. Переместите внутреннюю папку с проектами на один уровень выше.'
  fi
  if [[ -f "$support/data.path" && ! -d "$MASHA_DATA" ]]; then
    fail 'Сохранённая папка проектов недоступна. Проверьте путь или подключите диск.'
  fi
}
