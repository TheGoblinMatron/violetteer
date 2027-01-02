import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

type Metric = { name: { value: string }; timeseries: { data: Record<string, number | null>[] }[] };
export function evaluateMetrics(metrics: Metric[]) {
  function samples(name: string, aggregation: string) {
    const data =
      metrics
        .find((m) => m.name.value === name)
        ?.timeseries.flatMap((s) => s.data.map((d) => d[aggregation]))
        .filter((v): v is number => typeof v === 'number') ?? [];
    assert(data.length || name === 'Http5xx', 'No samples for ' + name);
    return data;
  }
  const errors = samples('Http5xx', 'total').reduce((a, b) => a + b, 0);
  const cpu = Math.max(...samples('cpu_percent', 'average'));
  const storage = Math.max(...samples('storage_percent', 'average'));
  const connections = Math.max(...samples('active_connections', 'average'));
  const capacity = Math.min(...samples('max_connections', 'average'));
  assert(capacity > 0);
  console.log('HTTP 5xx total and peak half-hour database averages', {
    errors,
    cpu,
    storage,
    connections,
    capacity,
  });
  assert(errors < 5, 'Five or more HTTP 5xx errors');
  assert(cpu < 85, 'Database CPU reached 85%');
  assert(storage < 80, 'Database storage reached 80%');
  assert(connections < capacity * 0.8, 'Database connections reached 80%');
}

async function probe(site: string) {
  const base = 'https://' + site + '.azurewebsites.net/';
  const get = (url: string) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(45000) });
  const health = await get(base + 'healthz');
  assert.equal(health.status, 200);
  assert.match(health.headers.get('x-release') ?? '', /^[a-f0-9]{40}$/);
  assert.equal((await health.text()).trim(), 'OK');
  const login = await get(base);
  assert(
    [401, 403].includes(login.status) ||
      (login.status === 302 &&
        new URL(login.headers.get('location') ?? '', base).href.startsWith(base + '.auth/login/')),
    'Anonymous access gate changed',
  );
  const shortcut = await get('https://staging.violetteer.com/');
  assert(
    [301, 302, 307, 308].includes(shortcut.status) && shortcut.headers.get('location') === base,
    'Staging redirect changed',
  );
  console.log('Staging ready', health.headers.get('x-release'));
}
if (import.meta.main) {
  const { SITE, SUBSCRIPTION } = process.env;
  assert(SITE && /^violet-[a-z0-9]+$/.test(SITE));
  assert(SUBSCRIPTION && /^[0-9a-f-]{36}$/.test(SUBSCRIPTION));
  for (let attempt = 1; ; attempt++) {
    try {
      await probe(SITE);
      break;
    } catch (error) {
      if (attempt === 3) throw error;
      await delay(15000);
    }
  }
  const resource = '/subscriptions/' + SUBSCRIPTION + '/resourceGroups/rg-violetteer-staging/providers/';
  function read(provider: string, aggregation: string, ...metrics: string[]): Metric[] {
    return JSON.parse(
      execFileSync(
        'az',
        [
          'monitor',
          'metrics',
          'list',
          '--resource',
          resource + provider + '/' + SITE,
          '--metrics',
          ...metrics,
          '--interval',
          'PT30M',
          '--offset',
          '5h',
          '--aggregation',
          aggregation,
          '--query',
          'value',
          '-o',
          'json',
        ],
        { encoding: 'utf8' },
      ),
    );
  }
  evaluateMetrics([
    ...read('Microsoft.Web/sites', 'Total', 'Http5xx'),
    ...read(
      'Microsoft.DBforPostgreSQL/flexibleServers',
      'Average',
      'cpu_percent',
      'storage_percent',
      'active_connections',
      'max_connections',
    ),
  ]);
}
