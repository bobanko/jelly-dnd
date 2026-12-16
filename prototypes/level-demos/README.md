# Jelly & Bones — архив интерактивных эскизов

**Не часть кампании.** Открыть [index.html](index.html) локально после клонирования/скачивания этой папки, затем выбрать уровень. Нет сборщика, сервера или внешних зависимостей; все HTML используют лежащие рядом engine.js, app.js и style.css. Не переносить эти файлы в levels/catalog.js.

Управление: выбрать A/B и стрелки на экране, либо WASD для A, стрелки для B; отмена, рестарт, скрываемое решение. Mixed Blessing — только ручное переключение.

Данные реконструированы из доступной истории, а не экспортированы из движка. Состояния проверены новым BFS в архивной модели; реальные физические допущения не верифицированы. Не все идеи были приняты. Подробнее: [методика](../../docs/level-prototyping-in-chat.md).

| Уровень                                                                                                                     | Статус                            | Проверка (ходы / состояния / тупики) |
| --------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------ |
| [Passing the Torch](passing-the-torch.html) · [MD](passing-the-torch.md)                                                    | Accepted                          | 10 / 25 / 0                          |
| [Right of Way](right-of-way.html) · [MD](right-of-way.md)                                                                   | Accepted                          | 22 / 322 / 0                         |
| [The Long Way Around](the-long-way-around.html) · [MD](the-long-way-around.md)                                              | Accepted with caveat              | 20 / 1896 / 0                        |
| [Safety Stop](safety-stop.html) · [MD](safety-stop.md)                                                                      | Accepted / tutorial               | 12 / 414 / 0                         |
| [Human Brake](human-brake.html) · [MD](human-brake.md)                                                                      | Experimental dark variant         | 18 / 1288 / 0                        |
| [Chain Reaction](chain-reaction.html) · [MD](chain-reaction.md)                                                             | Experimental / softlocks expected | 23 / 3848 / 304                      |
| [Behind Your Back](behind-your-back.html) · [MD](behind-your-back.md)                                                       | Candidate                         | 23 / 76 / 0                          |
| [Personal Space](personal-space.html) · [MD](personal-space.md)                                                             | Candidate                         | 16 / 35 / 0                          |
| [Third Time's the Charm](third-times-the-charm.html) · [MD](third-times-the-charm.md)                                       | Accepted                          | 15 / 168 / 0                         |
| [Third Time's the Charm — Dark v1](third-times-the-charm-dark-v1.html) · [MD](third-times-the-charm-dark-v1.md)             | Rejected                          | 17 / 168 / 0                         |
| [Third Time's the Charm — Dark v2](third-times-the-charm-dark.html) · [MD](third-times-the-charm-dark.md)                   | Accepted                          | 15 / 131 / 0                         |
| [Crossed Paths](crossed-paths.html) · [MD](crossed-paths.md)                                                                | Candidate                         | 16 / 119 / 0                         |
| [Change of Hands](change-of-hands.html) · [MD](change-of-hands.md)                                                          | Unverified / flawed sketch        | нет решения / 206 / 206              |
| [Mixed Blessing](mixed-blessing.html) · [MD](mixed-blessing.md)                                                             | Unverified / switch demonstration | не применимо                         |
| [Portal Lock — Gemini (адаптация)](portal-lock-gemini.html) · [MD](portal-lock-gemini.md) · [JSON](portal-lock-gemini.json) | Imported / кандидат на доработку  | 8 / 3440 / 398                       |
| [Portal Lock — Gemini (оригинал)](gemini-original/Portal_Lock___Jelly___Bones.html)                                         | Оригинальный HTML без изменений   | Не проверялся                        |

[Ранние идеи без восстановимой карты](unrecovered.md) сохранены как заметки, без выдуманных демо.

## Проверка

Запустить `node prototypes/level-demos/verify.mjs` из корня репозитория. Скрипт перебирает граф HTML-демок общего архивного симулятора и повторно проигрывает сохранённое решение. Оригинальный HTML Gemini в подпапке `gemini-original/` не использует этот симулятор и не входит в автоматическую проверку.
