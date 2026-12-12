import {
  SCHEMA_VERSION,
  attentionText,
  buildAttention,
  failureStatus,
  okStatus,
  parseUpdate,
  sameFailure,
} from './schedule.mjs';

export function decideSuccess(existing, result, now = new Date().toISOString()) {
  const { fact, attention: newAttentionText } = result;
  const oldFact = existing?.fact;
  const oldAttentionText = attentionText(existing?.attention);
  const recovered = existing?.lastUpdateStatus?.ok === false;
  const hasMeta = existing?.meta?.schemaVersion === SCHEMA_VERSION;
  let changed = true;
  let attentionChanged = false;
  let older = false;

  if (oldFact) {
    const sameData = JSON.stringify(oldFact.data) === JSON.stringify(fact.data);
    const sameUpdate = oldFact.update === fact.update;
    const oldTs = parseUpdate(oldFact.update);
    const newTs = parseUpdate(fact.update);
    older = oldTs !== null && newTs !== null && newTs < oldTs;
    attentionChanged = !older && newAttentionText !== oldAttentionText;
    changed = (!(sameData && sameUpdate) && !older) || attentionChanged;
    if (!changed && !recovered && hasMeta) {
      return { write: false, changed, attentionChanged, older, recovered };
    }
  }

  const base =
    changed || !existing
      ? { lastUpdated: now, fact, attention: buildAttention(newAttentionText, existing?.attention, now) }
      : { lastUpdated: existing.lastUpdated, fact: oldFact, attention: existing.attention ?? null };

  return {
    write: true,
    state: { ...base, lastUpdateStatus: okStatus(now), meta: { schemaVersion: SCHEMA_VERSION } },
    changed,
    attentionChanged,
    older,
    recovered,
  };
}

export function decideFailure(existing, message, now = new Date().toISOString()) {
  if (!existing?.fact) return { write: false };
  const status = failureStatus(message, now);
  if (sameFailure(existing.lastUpdateStatus, status)) return { write: false };
  return { write: true, state: { ...existing, lastUpdateStatus: status } };
}
