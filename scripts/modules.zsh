#!/bin/zsh
set -eu
cd "${0:A:h}/.."
source scripts/common.zsh
[[ -x "$runtime/.venv/bin/python" ]] || fail 'Сначала выполните make install.'
cd "$runtime"
case "$1" in
  speech)
    echo 'Устанавливаю русские субтитры Whisper…'
    [[ -x .venv-speech/bin/python ]] || uv venv --python 3.13 .venv-speech
    uv pip install --python .venv-speech/bin/python faster-whisper==1.2.1
    export HF_HUB_DISABLE_XET=1 HF_HUB_DISABLE_TELEMETRY=1
    export HF_HUB_DOWNLOAD_TIMEOUT="${HF_HUB_DOWNLOAD_TIMEOUT:-60}"
    export HF_HUB_ETAG_TIMEOUT="${HF_HUB_ETAG_TIMEOUT:-30}"
    echo 'Загружаю и проверяю модель Whisper (около 485 МБ)…'
    .venv-speech/bin/python speech.py --install ;;
  voice)
    echo 'Устанавливаю разделение голоса…'
    [[ -x .venv-voice/bin/python ]] || uv venv --python 3.13 .venv-voice
    uv pip install --python .venv-voice/bin/python sherpa-onnx==2.0.4 numpy==2.5.5
    cd .venv-voice
    file=sherpa-onnx-spleeter-2stems-fp16.tar.bz2
    checksum=d54561979bd2e08a51e7dbd99ac36bb47564e089eefd403636dbca93e811bba2
    if ! echo "$checksum  stems.tar.bz2" | shasum -a 256 -c - >/dev/null 2>&1; then
      curl -fL --retry 3 "https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/$file" -o stems.tar.bz2
    fi
    echo "$checksum  stems.tar.bz2" | shasum -a 256 -c -
    tar -xjf stems.tar.bz2
    bin/python -c 'import numpy, sherpa_onnx'
    touch ready ;;
  *) fail 'Неизвестный модуль.' ;;
esac
echo 'Модуль готов. Если студия открыта, обновите страницу.'
