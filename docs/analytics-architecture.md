# Аналитическая архитектура EasyMed Analytics

Фактическое состояние после этапов 1–5 реорганизации аналитического ядра.
Документ описывает реализацию в репозитории, а не целевую абстракцию.

---

## 1. Источники данных

| Режим | Adapter | Точка входа |
|---|---|---|
| Excel (демо) | `src/lib/excelDataset/analyticalVisitSource.ts` | `getAnalyticalVisitSource()` в `src/lib/analytics/visitSourceFactory.ts` |
| Mock | mock API + IndexedDB sync | `DATA_SOURCE=mock` / `NEXT_PUBLIC_DATA_SOURCE=mock` |
| Будущий API | новый `AnalyticalVisitSource` | та же фабрика; ядро не зависит от Excel |

Контракт источника: `AnalyticalVisitSource` (`src/lib/analytics/types.ts`) —
`getFingerprint()`, `getVisits(filter)`, опционально метаданные датасета.

Excel загружает анонимизированные `data/clinic-import/organization*.xlsx`.
Клинические рекомендации — внешний EasyMed API через серверный
`src/lib/analytics/clinicalRecommendations/serverFetch.ts` и `krCache.ts`.

Ядро **не** привязано к Vercel/Excel: кэш process-local, без Redis/БД.

---

## 2. Общий pipeline

```text
AnalyticalVisitSource
  → normalizeAnalyticalFilter / combineAnalyticalFilter / selectAnalyticalVisits
  → processVisitMkb (visit × MKB) → compact process-cache
  → processVisit (visit-level rollup, дедуп мероприятий)
  → metricRegistry.computeIndividual
  → aggregateBy / aggregateProcessedSelection
  → /api/analytics/chunk  (или тонкий adapter /api/nosologies/oukr)
  → pollAnalyticsChunk / pollOukrEnrichment
  → UI (AnalyticalMetricValue, formatDisplayPercent)
```

### Основные модули по уровням

| Уровень | Путь | Ключевые функции |
|---|---|---|
| Фильтры | `src/lib/analytics/filters/` | `normalizeAnalyticalFilter`, `combineAnalyticalFilter`, `selectAnalyticalVisits` |
| Обработка | `src/lib/analytics/process/` | `processVisitMkb`, `processVisit`, `evaluateMeasures`, `projectAppointmentTable` |
| Matching / KR selection | `src/lib/clinicalRecommendations/` | `selectRecommendation`, `matchServices`, `classifyMeasure`, `normalizeUpstream` |
| Формулы | `src/lib/analytics/formulas/` | `computeAppointmentOukrPercent`, `formatDisplayPercent` |
| Метрики | `src/lib/analytics/metrics/` | `metricRegistry`, `definitions/oukr.js`, `definitions/assignments.js` |
| Агрегация | `src/lib/analytics/aggregation/` + `service/aggregateBy.js` | `sum`, `arithmeticMean`, `aggregateAnalyticalUnits` |
| Сервис | `src/lib/analytics/service/` | `createAnalyticsService`, `processChunk`, compact-cache, hydrate |
| Клиент | `src/lib/analytics/client/` | `pollAnalyticsChunk`, `pollOukrEnrichment` |
| Отображение | `src/lib/analytics/display/` + `AnalyticalMetricValue.tsx` | `formatAnalyticalMetricDisplay` |

Общий HTTP API: `GET /api/analytics/chunk` →
`runAnalyticsChunkRequest` → `createAnalyticsService().processChunk`.

Детали приёма: `GET /api/appointments/[id]` →
`service.getAppointmentDetails` → hydrate + `projectAppointmentTable`.
Клиентский rematch отключён.

---

## 3. Уровни расчёта

| Страница | Grain | Группировка |
|---|---|---|
| `/nosologies` | visit × MKB | нозология |
| `/nosologies/[id]` | visit × MKB выбранной нозологии | врач |
| `/doctors` | полный приём | врач |
| `/specialties` | полный приём | специальность |
| `/appointments` без nosology | полный приём | visit |
| `/appointments` с nosology | приём в контексте МКБ | visit |
| `/appointments/[id]` | полный приём + все диагнозы | — |
| Главная | полный приём | none |

**visit × MKB** — отдельный расчёт для каждой пары приём–диагноз.
**visit-level** — rollup всех выбранных КР приёма с дедупликацией одинаковых услуг.

Согласованный multi-MKB пример (`org1:246445`):

- K04.5: ОУКР 13; K04.0: ОУКР 9; сумма per-MKB = 22;
- полный приём: ОУКР 19 (дедуп), matchedRequired 0, назначаемость 0%.

Различие суммы per-MKB и visit-level ОУКР при дедупликации — ожидаемое поведение.

---

## 4. Кэширование

### KR-cache

`src/lib/analytics/clinicalRecommendations/krCache.ts` —
общие каталоги КР по коду МКБ (серверный in-memory store).

### Compact process-cache v2/v3

`src/lib/analytics/service/compactCache.ts` + `processCache.ts`:

- `CompactVisitMkbRecord` / `CompactVisitRecord` хранят ids выбранных КР,
  `matchPairs`, `unmatchedServiceIds`, метрики, статусы, coverage;
- каталоги мероприятий КР **не** копируются в каждую запись;
- агрегированные запросы читают metrics-only view;
- полная модель восстанавливается через **hydrate** только при необходимости
  (детали приёма);
- hydrate учитывает неоднозначность duplicate `cr_m_id` через
  `recommendationVisitType` / `recommendationAgeCategory` и сохраняет точные
  `matchPairs` из selection.

Ключи/версии: `src/lib/analytics/service/versions.ts`.
Инвалидация зависимых visit-записей: `invalidate.ts`.
Ограничения памяти: process-local на инстансе (Vercel); при потере кэша —
повторная cold-обработка, без повторного matching на warm hit.

---

## 5. Добавление нового аналитического показателя

Новые показатели **не** требуют отдельного источника приёмов, matching,
KR-нормализации, process-cache, chunk runner или page-specific формул.

### Пошагово (на примере уже реализованного ОУКР)

1. **ID метрики** — константа в `src/lib/analytics/metrics/definitions/`
   (см. `oukr.js`: `METRIC_OUKR`, `METRIC_OUKR_ASSIGNABILITY`).
2. **Зависимости** — поле `requires: DataDependencyKind[]` в `MetricDefinition`
   (`metrics/types.ts`). Для показателей без КР не указывать
   `clinicalRecommendations` / `matching`.
3. **Индивидуальная формула** — `computeIndividual(unit)` в definition
   и/или функция в `src/lib/analytics/formulas/`.
4. **Уровень расчёта** — `level: "visit-mkb" | "visit" | …`
   (`CalculationLevel` в `process/types.ts`).
5. **Агрегация** — `aggregation: "sum" | "arithmeticMean" | …`
   или custom `aggregate`. Реализации: `aggregation/`.
6. **Null / partial** — `nullPolicy`, `completeness.requiredDependencies`.
   Pending не подменять нулём; 0% участвует в среднем; null — нет.
7. **Регистрация** — `metricRegistry.register(...)` (как `registerOukrMetrics`).
8. **Запрос через сервис** — `processChunk({ metrics: [...], groupBy, grain })`
   или `aggregateSelection`. Клиент: `pollAnalyticsChunk` /
   расширение `pollOukrEnrichment` / page `onChunk`.
9. **Страницы** — прочитать `group.metrics[METRIC_ID]`, отобразить через
   `AnalyticalMetricValue` / `formatAnalyticalMetricDisplay`.
10. **Тесты** — unit на формулу/registry; при необходимости parity в
    `service/*.test.js`; диагностический скрипт в `scripts/` при регрессии
    на датасете.

### Показатель с КР

`requires` включает `clinicalRecommendations` и обычно `matching`.
Chunk runner через `resolveMetricDependencies` подтянет KR fetch.
Обработка идёт через `processVisitMkb` / `processVisit`.

### Показатель без КР

`requires` только `visit` / `diagnoses` / `assignments` (по необходимости).
`needsClinicalRecommendations === false` — chunk не ждёт KR.
Пример точки расширения: `METRIC_VISIT_COUNT` в `service/visitCountMetric.js`.
Продуктовые KR-независимые метрики назначаемости:
`METRIC_ASSIGNED_TOTAL`, `METRIC_AVG_ASSIGNMENTS_PER_VISIT`,
`METRIC_VISITS_WITHOUT_ASSIGNMENTS` в `definitions/assignments.js`.
Они считаются по строкам `AnalyticalVisit.services` (qty не множитель;
технические `serviceID = 0` и `qty = 0` исключаются) и не ждут КР.
KR-метрика `METRIC_ASSIGNED_BEYOND_KR` (`definitions/assignedBeyondKr.js`)
считает несопоставленные зарегистрированные назначения по уже полученным
результатам matching: visit×MKB — относительно выбранной КР диагноза,
visit — относительно любой выбранной КР приёма.
KR-метрика `METRIC_OUKR_DEVIATION` (`definitions/oukrDeviation.js`) —
абсолютное число неназначенных обязательных мероприятий:
`oukr − matchedRequired` на индивидуальном уровне, сумма по группе.

### Что переиспользуется

Фильтры, visit source, process/hydrate, compact-cache, chunk API, polling,
aggregateBy, display helpers.

### Что может потребоваться при новых исходных данных

Расширение `AnalyticalVisit` / adapter source; новые поля в compact record
только если метрике нужны данные вне текущих matchPairs/metrics;
новые `DataDependencyKind` при принципиально новом upstream.

### Реализовано vs только предусмотрено типами

| Возможность | Статус |
|---|---|
| Регистрация метрик, sum / arithmeticMean | реализовано |
| Назначено всего / ср. назначаемость / приёмы без назначений | реализовано, без КР |
| Назначено сверх КР | реализовано, KR + matching, без повторного сопоставления |
| Отклонение ОУКР | реализовано, `oukr − matchedRequired`, сумма индивидуальных значений |
| Зависимости KR / без KR | реализовано (`resolveMetricDependencies`) |
| Grain visit / visit-mkb, groupBy | реализовано |
| Compact-cache + hydrate + metrics-only | реализовано |
| Общий chunk + polling | реализовано |
| `weightedMean`, `ratioOfSums`, `periodComparison` в типах | **предусмотрено** типом `AggregationKind`, полной реализации нет |
| План/факт, LFL как метрики ядра | **не реализовано** (карточки главной считают отдельно в excel/mock) |
| Показатели уровня отдельного мероприятия в registry | тип unit допускает, отдельного grain/API нет |
| Столбец `avgOUKRAssign` на `/specialties` | UI есть, бизнес-логика **не согласована** |

---

## 6. Фильтрация

Единый механизм Excel-выборки: `src/lib/analytics/filters/`.

- Глобальные фильтры + page context + drill-down объединяются через
  `combineAnalyticalFilter` (**пересечение** doctor / doctorId; конфликт →
  пустая выборка).
- Справочники / drawer врачей: отдельная клиентская выборка через
  `src/utils/applyFilters.ts` (mock и UI-списки) — не заменяет серверный
  analytical filter.
- Сортировка, пагинация — на уровне page/API, не внутри process-cache.

---

## 7. Compatibility и legacy

| Модуль | Решение |
|---|---|
| `/api/nosologies/oukr` | тонкий adapter над `/api/analytics/chunk` |
| `dataGateway.getNosologiesOukr` | compatibility helper (страницы используют `pollOukrEnrichment`) |
| `clinicalRecommendations/buildAppointmentTable.js` | thin adapter → `projectAppointmentTable` (тесты/скрипты) |
| `oukr/aggregate.js`, `computeContribution.js` | parity tests + diagnostics |
| Удалённые: `contributionIndex`, `oukrBridge`, `oukr/processChunk`, клиентский `fetchClinicalRecommendations` / `cache.js`, `enrichAppointmentDetails` | не имели production consumers после этапа 4 |

---

## 8. Диагностика

Скрипты: `scripts/stage*.mjs`, `scripts/capture-stage*.mjs`.
Снимки: `tmp/stage*.json` (локально, в `.gitignore` через `/tmp/`).

Контрольный период регрессии: октябрь 2026, обе организации
(см. `tmp/stage4-integration-validation.json`).
