# Локальный API Masha Studio

[Запустите студию](README.md#запуск) на Mac. Базовый адрес — `http://127.0.0.1:8743/api`. Все методы и схемы JSON есть в [OpenAPI](http://127.0.0.1:8743/openapi.json). Не открывайте порт во внешнюю сеть.

## От импорта до MP4

В одном окне Терминала создайте проект и загрузите видео длиной от двух секунд.

```sh
B=http://127.0.0.1:8743/api
H='Content-Type: application/json'
curl -fsS "$B/projects"
curl -fsS "$B/projects" -H "$H" -d '{"name":"Мой ролик"}'
```

Укажите в `P` ID проекта, в `file` — путь к ролику после `@`, в `J` — ID задачи из ответа на загрузку.

```sh
P=project_id
curl -fsS "$B/assets?project=$P" -F 'file=@/path/to/clip.mov'
J=job_id
curl -fsS "$B/jobs/$J"
```

Проверяйте задачу до статуса `done` или `error`. При успехе запишите ID из `result` в `A` и добавьте клип с заголовком.

```sh
A=asset_id
curl -fsS "$B/assets/$A"
curl -fsS "$B/projects/$P"
curl -fsS -X PATCH "$B/projects/$P" -H "$H" -d @- <<JSON
{
  "version": 1, "author": "Codex",
  "add": [
    {"id":"clip","kind":"video","asset":"$A","duration":2},
    {"id":"title","kind":"text","text":"доброе утро","duration":2,"font":"700"}
  ]
}
JSON
```

Замедлите клип до 0,8× и сократите заголовок. Числа 2 и 3 — версии в примере. Подставляйте текущую `version` из ответа сервера.

```sh
curl -fsS -X PATCH "$B/projects/$P" -H "$H" -d '{
  "version":2,"change":{"clip":{"speed":0.8,"duration":2.5},"title":{"duration":1.5}}
}'
curl -fsS "$B/projects/$P/jobs/export" -H "$H" -d '{"version":3,"width":1080,"fps":30,"bitrate":24}'
```

Подставьте ID задачи экспорта. Скачивайте файл после `done`.

```sh
J=export_job_id
curl -fsS "$B/jobs/$J"
curl -fsS "$B/jobs/$J/file" -o export.mp4
```

## Изменение проекта

- Перед правкой выполните `GET /projects/{id}`. В `PATCH` передайте `version` и только нужные изменения. При `409` перечитайте проект и сравните затронутые поля перед повтором. `PUT` заменяет весь монтаж.
- `add` добавляет элементы, `change` меняет поля по ID, `remove` принимает список ID. В `order` перечислите все итоговые ID ровно один раз, включая звук и текст. `assets` добавляет материалы в медиатеку.
- `GET /projects/{id}/versions` возвращает историю, `GET /projects/{id}?version=2` — снимок. Правка `{"version":5,"restore":2}` создаёт версию 6 из версии 2.

## Время и дорожки

Время в секундах. Сервер размещает `video` подряд в порядке `items`. У `overlay`, `audio`, `text` и `caption` собственный `start`. Длительность проекта равна максимуму `start + duration` по всем слоям.

Позиция в исходнике равна `inPoint + (t − start) × speed`. Она задаёт `at` в запросах `GET /assets/{id}/frame?at=1` (JPEG) и `GET /assets/{id}/sample?at=1&duration=2` (WAV). Метки `beats` тоже отсчитываются от начала исходника.

Inter Regular и Bold имеют ID `"400"` и `"700"`. Остальные ID возвращает `GET /fonts`. Все поля слоёв описаны в [model.py](model.py).

## Фоновые задачи

`POST /projects/{id}/jobs/{kind}` требует `version`. Статус и прогресс доступны по `GET /jobs/{id}`.

| `kind` | Параметры и результат |
|---|---|
| `preview` | MP4 540 × 960 |
| `export` | `width` 1080 или 2160, `fps` 30 или 60, `bitrate` 4–180 Мбит/с |
| `transcribe` | Список субтитров для `PATCH` → `add` |
| `separate` | Передайте ID клипа в `item`. В `result.voice` и `result.backing` вернутся ID новых аудиоматериалов |

Доступность моделей показывают `speech` и `voice` в `GET /info`.
