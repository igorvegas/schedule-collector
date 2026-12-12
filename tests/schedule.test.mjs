import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SCHEMA_VERSION, failureStatus, okStatus } from '../scripts/lib/schedule.mjs';
import { decideFailure, decideSuccess } from '../scripts/lib/decide.mjs';

const baseFact = JSON.parse(fs.readFileSync(new URL('./fixtures/fact.json', import.meta.url)));
const T0 = '2026-11-13T10:00:00.000Z';
const T1 = '2026-11-13T11:00:00.000Z';
const T2 = '2026-11-13T12:00:00.000Z';

const withUpdate = (update, tweak) => {
  const f = structuredClone(baseFact);
  f.update = update;
  if (tweak) tweak(f);
  return f;
};
const flip = (f) => {
  const day = Object.values(f.data)[0];
  const g = Object.keys(day)[0];
  day[g]['1'] = day[g]['1'] === 'no' ? 'yes' : 'no';
};
const stored = (over = {}) => ({
  lastUpdated: T0,
  fact: baseFact,
  attention: null,
  lastUpdateStatus: okStatus(T0),
  meta: { schemaVersion: SCHEMA_VERSION },
  ...over,
});

test('decideSuccess: первый запуск без файла', () => {
  const d = decideSuccess(null, { fact: baseFact, attention: null }, T1);
  assert.equal(d.write, true);
  assert.equal(d.changed, true);
  assert.deepEqual(d.state, {
    lastUpdated: T1,
    fact: baseFact,
    attention: null,
    lastUpdateStatus: okStatus(T1),
    meta: { schemaVersion: SCHEMA_VERSION },
  });
});

test('decideSuccess: первый запуск с объявлением', () => {
  const d = decideSuccess(null, { fact: baseFact, attention: 'текст' }, T1);
  assert.deepEqual(d.state.attention, { text: 'текст', since: T1 });
});

test('decideSuccess: ничего не изменилось -> не пишем', () => {
  const d = decideSuccess(stored(), { fact: structuredClone(baseFact), attention: null }, T1);
  assert.equal(d.write, false);
  assert.equal(d.changed, false);
  assert.equal(d.state, undefined);
});

test('decideSuccess: то же объявление без изменений -> не пишем', () => {
  const ex = stored({ attention: { text: 'текст', since: T0 } });
  const d = decideSuccess(ex, { fact: baseFact, attention: 'текст' }, T1);
  assert.equal(d.write, false);
  assert.equal(d.attentionChanged, false);
});

test('decideSuccess: новые данные при новой метке update', () => {
  const next = withUpdate('14.11.2026 08:00', flip);
  const d = decideSuccess(stored(), { fact: next, attention: null }, T1);
  assert.equal(d.write, true);
  assert.equal(d.changed, true);
  assert.equal(d.older, false);
  assert.equal(d.state.lastUpdated, T1);
  assert.deepEqual(d.state.fact, next);
});

test('decideSuccess: только update изменился, данные те же', () => {
  const next = withUpdate('14.11.2026 08:00');
  const d = decideSuccess(stored(), { fact: next, attention: null }, T1);
  assert.equal(d.write, true);
  assert.equal(d.changed, true);
  assert.equal(d.state.fact.update, '14.11.2026 08:00');
});

test('decideSuccess: тот же update, но данные поправили', () => {
  const next = withUpdate(baseFact.update, flip);
  const d = decideSuccess(stored(), { fact: next, attention: null }, T1);
  assert.equal(d.write, true);
  assert.equal(d.changed, true);
  assert.deepEqual(d.state.fact, next);
});

test('decideSuccess: более старая версия с сайта игнорируется', () => {
  const next = withUpdate('01.11.2026 08:00', flip);
  const d = decideSuccess(stored(), { fact: next, attention: null }, T1);
  assert.equal(d.write, false);
  assert.equal(d.older, true);
  assert.equal(d.changed, false);
});

test('decideSuccess: старая версия не затирает объявление', () => {
  const ex = stored({ attention: { text: 'старое', since: T0 } });
  const next = withUpdate('01.11.2026 08:00', flip);
  const d = decideSuccess(ex, { fact: next, attention: 'новое' }, T1);
  assert.equal(d.write, false);
  assert.equal(d.attentionChanged, false);
});

test('decideSuccess: старая версия при восстановлении после ошибки сохраняет старые данные', () => {
  const ex = stored({ lastUpdateStatus: failureStatus('сбой', T0) });
  const next = withUpdate('01.11.2026 08:00', flip);
  const d = decideSuccess(ex, { fact: next, attention: null }, T1);
  assert.equal(d.write, true);
  assert.equal(d.older, true);
  assert.equal(d.changed, false);
  assert.equal(d.recovered, true);
  assert.deepEqual(d.state.fact, baseFact);
  assert.equal(d.state.lastUpdated, T0);
  assert.deepEqual(d.state.lastUpdateStatus, okStatus(T1));
});

test('decideSuccess: восстановление после ошибки без изменений данных', () => {
  const ex = stored({ lastUpdateStatus: failureStatus('сбой', T0) });
  const d = decideSuccess(ex, { fact: baseFact, attention: null }, T1);
  assert.equal(d.write, true);
  assert.equal(d.changed, false);
  assert.equal(d.recovered, true);
  assert.equal(d.state.lastUpdated, T0);
  assert.equal(d.state.lastUpdateStatus.ok, true);
  assert.equal(d.state.lastUpdateStatus.at, T1);
});

test('decideSuccess: файл без версии формата дописывается, данные не трогаются', () => {
  const ex = stored();
  delete ex.meta;
  const d = decideSuccess(ex, { fact: baseFact, attention: null }, T1);
  assert.equal(d.write, true);
  assert.equal(d.changed, false);
  assert.equal(d.recovered, false);
  assert.equal(d.state.lastUpdated, T0);
  assert.deepEqual(d.state.meta, { schemaVersion: SCHEMA_VERSION });
});

test('decideSuccess: устаревшая версия формата считается отсутствующей', () => {
  const ex = stored({ meta: { schemaVersion: '0.0.1' } });
  const d = decideSuccess(ex, { fact: baseFact, attention: null }, T1);
  assert.equal(d.write, true);
  assert.deepEqual(d.state.meta, { schemaVersion: SCHEMA_VERSION });
});

test('decideSuccess: появилось объявление при тех же данных', () => {
  const d = decideSuccess(stored(), { fact: baseFact, attention: 'текст' }, T1);
  assert.equal(d.write, true);
  assert.equal(d.changed, true);
  assert.equal(d.attentionChanged, true);
  assert.deepEqual(d.state.attention, { text: 'текст', since: T1 });
  assert.equal(d.state.lastUpdated, T1);
});

test('decideSuccess: объявление изменилось', () => {
  const ex = stored({ attention: { text: 'старое', since: T0 } });
  const d = decideSuccess(ex, { fact: baseFact, attention: 'новое' }, T1);
  assert.equal(d.attentionChanged, true);
  assert.deepEqual(d.state.attention, { text: 'новое', since: T1 });
});

test('decideSuccess: объявление исчезло', () => {
  const ex = stored({ attention: { text: 'старое', since: T0 } });
  const d = decideSuccess(ex, { fact: baseFact, attention: null }, T1);
  assert.equal(d.write, true);
  assert.equal(d.attentionChanged, true);
  assert.equal(d.state.attention, null);
});

test('decideSuccess: данные изменились, объявление то же -> since сохраняется', () => {
  const ex = stored({ attention: { text: 'текст', since: T0 } });
  const next = withUpdate('14.11.2026 08:00', flip);
  const d = decideSuccess(ex, { fact: next, attention: 'текст' }, T2);
  assert.equal(d.attentionChanged, false);
  assert.deepEqual(d.state.attention, { text: 'текст', since: T0 });
  assert.equal(d.state.lastUpdated, T2);
});

test('decideSuccess: нечитаемая метка update не считается старой', () => {
  const ex = stored({ fact: { ...baseFact, update: 'мусор' } });
  const next = withUpdate('01.01.2020 00:00', flip);
  const d = decideSuccess(ex, { fact: next, attention: null }, T1);
  assert.equal(d.older, false);
  assert.equal(d.write, true);
  assert.equal(d.changed, true);
});

test('decideSuccess: входной existing не мутируется', () => {
  const ex = stored();
  const copy = structuredClone(ex);
  decideSuccess(ex, { fact: withUpdate('14.11.2026 08:00', flip), attention: 'x' }, T1);
  assert.deepEqual(ex, copy);
});

test('decideFailure: нет файла или нет данных -> не пишем', () => {
  assert.equal(decideFailure(null, 'сбой', T1).write, false);
  assert.equal(decideFailure({ fact: null }, 'сбой', T1).write, false);
  assert.equal(decideFailure({}, 'сбой', T1).write, false);
});

test('decideFailure: первая ошибка пишет статус и сохраняет остальное', () => {
  const ex = stored({ attention: { text: 'т', since: T0 } });
  const d = decideFailure(ex, 'сбой', T1);
  assert.equal(d.write, true);
  assert.deepEqual(d.state, { ...ex, lastUpdateStatus: failureStatus('сбой', T1) });
});

test('decideFailure: повтор той же ошибки не пишет', () => {
  const ex = stored({ lastUpdateStatus: failureStatus('сбой', T0) });
  assert.equal(decideFailure(ex, 'сбой', T1).write, false);
});

test('decideFailure: другая ошибка обновляет статус', () => {
  const ex = stored({ lastUpdateStatus: failureStatus('сбой', T0) });
  const d = decideFailure(ex, 'другое\nвторая строка', T1);
  assert.equal(d.write, true);
  assert.equal(d.state.lastUpdateStatus.message, 'другое');
  assert.equal(d.state.lastUpdateStatus.at, T1);
});

test('decideSuccess: нечитаемая новая метка update не считается старой версией', () => {
  const next = withUpdate('мусор', flip);
  const d = decideSuccess(stored(), { fact: next, attention: null }, T1);
  assert.equal(d.older, false);
  assert.equal(d.write, true);
  assert.equal(d.changed, true);
});
