import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app.ts';
import type { Workspace } from '../shared/types.ts';

test('HTTP scope, exception review, and two independent invoice requests', async () => {
  const { app, db } = createApp({ dbFile: ':memory:' });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api';
  const request = (user: string, route: string, method = 'GET', body?: unknown) =>
    fetch(base + route, {
      method,
      headers: { 'X-User-Id': user, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  try {
    assert.equal((await request('bad-user', '/workspace')).status, 401);
    const rep: Workspace = await (await request('u-ray', '/workspace')).json();
    assert.ok(rep.orders.length && rep.orders.every((o) => o.rep === 'Ray Okoro'));
    assert.ok(rep.invoices.every((i) => rep.orders.some((o) => o.so === i.so)));
    assert.deepEqual(rep.batches, []);
    assert.deepEqual(rep.issues, []);
    assert.equal((await request('u-ray', '/imports', 'POST', {})).status, 403);
    const ar: Workspace = await (await request('u-dana', '/workspace')).json();
    const issueId = ar.issues[0].id;
    assert.equal(
      (await request('u-ray', '/exceptions/' + issueId, 'PATCH', { note: 'Reviewed' })).status,
      403
    );
    assert.equal(
      (
        await request('u-priya', '/exceptions/' + issueId, 'PATCH', {
          note: 'Matched the original tracking.'
        })
      ).status,
      200
    );
    assert.equal(
      (await request('u-dana', '/exceptions/' + issueId, 'PATCH', { note: 'overwrite' })).status,
      409
    );
    const so = ar.orders.find((o) => o.so === 'SO-2308')!;
    const route = '/orders/' + so.so + '/invoices';
    const data = { quote: so.quote, requestKey: 'independent-click-1' };
    assert.equal((await request('u-ray', route, 'POST', data)).status, 403);
    assert.equal((await request('u-priya', route, 'POST', data)).status, 403);
    const responses = await Promise.all([
      request('u-dana', route, 'POST', data),
      request('u-glen', route, 'POST', { ...data, requestKey: 'independent-click-2' })
    ]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
    const after: Workspace = await (await request('u-glen', '/workspace')).json();
    assert.equal(after.orders.find((o) => o.so === so.so)!.readyCents, 0);
    assert.equal(after.invoices.filter((i) => i.so === so.so).length, 1);
    assert.equal(after.issues.find((i) => i.id === issueId)!.reviewer, 'Priya Raman');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    db.close();
  }
});
