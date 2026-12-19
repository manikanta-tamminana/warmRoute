import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveGroup, routeList, type Group } from '@warmroute/backend/router';
import { TABLE_DEFINITION } from '@warmroute/backend/table';

const template = readFileSync(resolve(__dirname, '../../infra/template.yaml'), 'utf8');
const ULID = '01HZX0000000000000000000AA';
const GROUP_OF: Record<string, Group> = { ReadFn: 'read', IntakeFn: 'intake', AllocationFn: 'allocation', TasksFn: 'tasks', AdminFn: 'admin' };

/** Splits the template into function blocks and extracts `Method: X, Path: Y` events. */
function templateEvents(): { fn: string; method: string; path: string }[] {
  const out: { fn: string; method: string; path: string }[] = [];
  let fn = '';
  for (const line of template.split('\n')) {
    const f = /^ {2}(\w+Fn):$/.exec(line);
    if (f) fn = f[1]!;
    else if (/^ {2}\S/.test(line)) fn = '';
    const e = /Method: (\w+), Path: '?([^'}]*(?:\{id\}[^'}]*)*)'? \}/.exec(line);
    if (fn && e) out.push({ fn, method: e[1]!, path: e[2]!.replace(/\{id\}/g, ULID) });
  }
  return out;
}

describe('infra/template.yaml vs backend router (drift)', () => {
  const events = templateEvents();
  it('has exactly one template event per router route', () => expect(events.length).toBe(routeList.length));

  it('every template event is served by exactly the function group that the router assigns', () => {
    for (const ev of events) expect([ev.method, ev.path, resolveGroup(ev.method, ev.path)]).toEqual([ev.method, ev.path, GROUP_OF[ev.fn]]);
  });

  it('every router route (except none) is wired in the template', () => {
    const wired = new Set(events.map((e) => `${e.method} ${e.path}`));
    for (const r of routeList) {
      const path = r.source.replace(/^\^/, '').replace(/\$$/, '').replace(/\\\//g, '/').replace(/\(\[\^\/\]\+\)/g, ULID);
      expect([r.method, path, wired.has(`${r.method} ${path}`)]).toEqual([r.method, path, true]);
    }
  });

  it('table schema in the template matches the local table definition', () => {
    const def = TABLE_DEFINITION('x');
    for (const a of def.AttributeDefinitions) expect(template).toContain(`AttributeName: ${a.AttributeName}, AttributeType: S`);
    for (const g of def.GlobalSecondaryIndexes) expect(template).toContain(`IndexName: ${g.IndexName}`);
    expect(template).toContain('BillingMode: PAY_PER_REQUEST');
  });

  it('IAM and CORS guardrails: no wildcard/Scan/Delete, tasks fn has no SSM, no CORS wildcard, no secrets', () => {
    expect(template).not.toMatch(/dynamodb:\*|dynamodb:Scan|dynamodb:DeleteItem|Action:\s*'?\*'?|Resource:\s*'?\*'?/);
    const tasksBlock = template.slice(template.indexOf('  TasksFn:'), template.indexOf('  AdminFn:'));
    expect(tasksBlock).not.toContain('ssm:GetParameter');
    expect(template).not.toMatch(/AllowOrigins:\s*\[\s*'?\*/);
    expect(template).not.toMatch(/AKIA[0-9A-Z]{16}|aws_secret|password/i);
  });
});
