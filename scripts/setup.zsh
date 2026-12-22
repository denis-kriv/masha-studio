# Loaded from the checkout by install.zsh. The Python environment lives outside Git.
# The stamp is written only after each completed step, so an interrupted setup can be retried.
node_ready() {
  command -v npm >/dev/null && node -e '
    const [major, minor] = process.versions.node.split(".").map(Number)
    process.exit((major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major > 22 ? 0 : 1)
  ' 2>/dev/null
}
ffmpeg_ready() {
  command -v ffprobe >/dev/null && ffmpeg -version 2>/dev/null | grep -Eq '^ffmpeg version ([9]|[1-9][0-9]+)\.'
}
need=()
command -v uv >/dev/null || need+=(uv)
ffmpeg_ready || need+=(ffmpeg)
openssl version 2>/dev/null | grep -q '^OpenSSL 3\.' || need+=(openssl@3)
if ! node_ready && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  set +u
  source "$HOME/.nvm/nvm.sh" || true
  set -u
fi
node_ready || need+=(node)
if (( ${#need[@]} )); then
  if ! command -v brew >/dev/null; then
    echo "Для установки нужны пакеты: ${need[*]}."
    fail 'Установите Homebrew с https://brew.sh/ и повторите make install.'
  fi
  echo "Устанавливаю через Homebrew: ${need[*]}…"
  brew install "${need[@]}" || fail 'Установка Homebrew-пакетов не завершилась. Проверьте подключение и повторите запуск.'
  export PATH="$(brew --prefix)/opt/openssl@3/bin:$(brew --prefix)/bin:$PATH"
  rehash
fi
node_ready || fail 'Нужна актуальная версия Node.js с npm. Обновите командой brew upgrade node.'
command -v uv >/dev/null || fail 'Не найден uv. Выполните brew install uv.'
ffmpeg_ready || fail 'Для монтажа нужны FFmpeg 9 и FFprobe. Обновите командой brew upgrade ffmpeg.'
ffmpeg -hide_banner -encoders 2>/dev/null | grep -q ' libx264 ' || fail 'В сборке FFmpeg отсутствует кодировщик libx264.'
openssl version | grep -q '^OpenSSL 3\.' || fail 'Проверьте установку OpenSSL 3 через Homebrew.'

if [[ ! -x "$runtime/.venv/bin/python" ]]; then
  [[ ! -d "$runtime/.venv" ]] || fail 'Окружение Python повреждено. Переименуйте папку runtime/.venv и повторите установку.'
  echo 'Готовлю Python 3.13 для редактора…'
  uv venv --python 3.13 "$runtime/.venv"
fi
echo 'Проверяю библиотеки редактора…'
uv pip install --python "$runtime/.venv/bin/python" --require-hashes -r requirements.lock
"$runtime/.venv/bin/python" -c 'import fastapi, uvicorn, PIL, pillow_heif, python_multipart, qrcode'

node_stamp=$(shasum -a 256 package.json package-lock.json)
if [[ ! -x node_modules/.bin/vite || ! -x node_modules/.bin/tsc || ! -f node_modules/.studio-deps || "$(<node_modules/.studio-deps)" != "$node_stamp" ]]; then
  echo 'Устанавливаю зависимости интерфейса…'
  npm ci --include=dev --no-audit --no-fund
  print -r -- "$node_stamp" > node_modules/.studio-deps
fi
echo 'Собираю интерфейс…'
npm run build
