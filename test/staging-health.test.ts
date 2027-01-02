import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMetrics } from '../deploy/azure/health.mts';

test('staging monitor catches errors, saturation and missing database metrics', () => {
  const sample = (value: string, average: number) => ({
    name: { value },
    timeseries: [{ data: [{ average, total: average }] }],
  });
  const data = [
    sample('Http5xx', 0),
    sample('cpu_percent', 10),
    sample('storage_percent', 10),
    sample('active_connections', 4),
    sample('max_connections', 50),
  ];
  evaluateMetrics(data);
  for (const [i, n] of [5, 85, 80, 40, 0].entries()) {
    assert.throws(() => evaluateMetrics(data.with(i, sample(data[i].name.value, n))));
  }
  assert.throws(() => evaluateMetrics(data.slice(0, -1)));
});
