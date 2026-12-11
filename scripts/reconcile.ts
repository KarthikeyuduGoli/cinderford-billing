import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createApp, projectDir } from '../server/app.ts';
import { cents, readCsv } from '../server/catalog.ts';
import { workspace } from '../server/billing.ts';

const { db, catalog } = createApp({ dbFile: ':memory:' });
try {
  const owner = catalog.users.find((u) => u.role === 'owner')!;
  const orders = workspace(db, catalog, owner).orders;
  const sheet = readCsv(readFileSync(path.join(projectDir, 'data/dana-sheet.csv'), 'utf8'), [
    'so_number',
    'billable_now'
  ]);
  const sheetByOrder = new Map(sheet.map((r) => [r.so_number, cents(r.billable_now)]));
  const byOrder = new Map(orders.map((o) => [o.so, o.readyCents]));
  const format = (c: number) =>
    (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  const changes = [];
  for (const so of new Set([...sheetByOrder.keys(), ...byOrder.keys()])) {
    const original = sheetByOrder.get(so) ?? 0;
    const matched = byOrder.get(so) ?? 0;
    if (original !== matched)
      changes.push({
        Order: so,
        Sheet: format(original),
        Reconciled: format(matched),
        Change: format(matched - original)
      });
  }
  console.table(changes);
  const sum = (values: Iterable<number>) => Array.from(values).reduce((a, b) => a + b, 0);
  console.log('Dana’s sheet: ' + format(sum(sheetByOrder.values())));
  console.log('Billable from supplied reports: ' + format(sum(byOrder.values())));
} finally {
  db.close();
}
