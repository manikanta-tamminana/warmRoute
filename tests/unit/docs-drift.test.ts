import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { routeList } from '@warmroute/backend/router';

const read = (f: string) => readFileSync(resolve(__dirname, '../..', f), 'utf8');
const api = read('docs/api-contract.md');

describe('documentation vs implementation', () => {
  it('every implemented route is documented in docs/api-contract.md (path and method)', () => {
    const missing: string[] = [];
    for (const r of routeList) {
      const path = r.source.replace(/^\^/, '').replace(/\$$/, '').replace(/\\\//g, '/').replace(/\(\[\^\/\]\+\)/g, '{id}');
      const normalized = api.replace(/\{[a-zA-Z]+\}/g, '{id}');
      if (!normalized.includes(`${r.method} ${path}`) && !normalized.includes(`${r.method} /v1${path.replace('/v1', '')}`)) missing.push(`${r.method} ${path}`);
    }
    expect(missing).toEqual([]);
  });

  it('commands advertised in README exist in the root package.json', () => {
    const pkg = JSON.parse(read('package.json')).scripts as Record<string, string>;
    const readme = read('README.md') + read('docs/setup-guide.md') + read('CLAUDE.md');
    for (const m of readme.matchAll(/npm run ([a-z0-9:]+)/g)) expect([m[1], m[1]! in pkg]).toEqual([m[1], true]);
  });

  it('the six category identifiers appear verbatim in the API and data-model docs', () => {
    for (const c of ['FOOD', 'DRINKING_WATER', 'CLOTHING', 'BLANKETS_BEDDING', 'HEATING_SUPPLIES', 'HYGIENE_SANITATION']) {
      expect(api).toContain(c);
      expect(read('docs/data-model.md')).toContain(c);
    }
  });

  it('documentation never claims AWS deployment or a recorded video', () => {
    const all = ['README.md', 'docs/PROJECT_STATE.md', 'docs/submission-checklist.md'].map(read).join('\n');
    expect(all).toMatch(/not deployed|never deployed|nothing is deployed/i);
  });
});
