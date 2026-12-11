import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp, projectDir } from '../server/app.ts';
import { issueInvoice, workspace } from '../server/billing.ts';
import { importReport, readReceipts } from '../server/imports.ts';
import { cents, readCsv } from '../server/catalog.ts';

let fixture: ReturnType<typeof createApp>;
beforeEach(() => {
  fixture = createApp({ dbFile: ':memory:' });
});
afterEach(() => fixture.db.close());

const dana = () => fixture.catalog.users.find((u) => u.id === 'u-dana')!;
const ledger = () => workspace(fixture.db, fixture.catalog, dana());
const order = (so: string) => ledger().orders.find((o) => o.so === so)!;
const header =
  'file_date,distributor,shipment_id,ship_line,po_number,po_line,mfr_part_shipped,qty,uom,ship_date,carrier,tracking';
const report = (...rows: string[]) => [header, ...rows, ''].join('\n');
const deliver = (text: string, name = 'monday.csv') =>
  importReport(fixture.db, fixture.catalog, name, text, dana().name);
const issue = (so: string, quote: string, key: string) =>
  issueInvoice(fixture.db, fixture.catalog, dana(), so, quote, key);
const granaryDocks = '2026-11-02,Harlow,H-MONDAY,1,PO-5526,2,DK-USBC-G2,6,EA,2026-11-02,UPS,MONDAY-G';

test('opening ledger ties to the four adjustments on Dana’s sheet', () => {
  const w = ledger();
  const sheet = readCsv(readFileSync(path.join(projectDir, 'data/dana-sheet.csv'), 'utf8'), [
    'so_number',
    'billable_now'
  ]);
  const baseline = Object.fromEntries(sheet.map((r) => [r.so_number, cents(r.billable_now)]));
  const delta = w.orders
    .filter((o) => o.readyCents !== baseline[o.so])
    .map((o) => [o.so, o.readyCents - baseline[o.so]]);
  assert.equal(w.orders.length, 24);
  assert.equal(
    Object.values(baseline).reduce((a, b) => a + b, 0),
    5_234_000
  );
  assert.equal(
    w.orders.reduce((a, o) => a + o.readyCents, 0),
    4_846_700
  );
  assert.equal(w.orders.filter((o) => o.readyCents > 0).length, 10);
  assert.deepEqual(delta, [
    ['SO-2299', 373500],
    ['SO-2302', 106200],
    ['SO-2307', -255000],
    ['SO-2314', -612000]
  ]);
  assert.equal(w.invoices.length, 12);
  assert.equal(w.batches.length, 9);
  assert.equal(
    w.batches.reduce((a, b) => a + b.rows, 0),
    66
  );
});

test('outage resends are excluded and same-tracking lines on other POs survive', () => {
  const rows = readReceipts(fixture.db);
  assert.deepEqual(
    rows.filter((r) => r.status === 'Duplicate').map((r) => r.shipment),
    ['H-778819', 'H-778820']
  );
  assert.deepEqual(
    rows.filter((r) => r.shipment === 'H-778833').map((r) => [r.so, r.units]),
    [
      ['SO-2299', 4],
      ['SO-2302', 8]
    ]
  );
  const docks = order('SO-2314').lines.find((l) => l.line === 2)!;
  assert.equal(docks.shipped, 12);
  assert.equal(docks.ready, 12);
  assert.equal(order('SO-2311').lines[0].shipped, 40);
});

test('historical quantities, cancelled docks and sale-unit conversions', () => {
  assert.deepEqual(
    order('SO-2291').lines.map((l) => [l.shipped, l.billed, l.ready]),
    [
      [10, 10, 0],
      [10, 6, 4]
    ]
  );
  const cancelled = order('SO-2307').lines[3];
  assert.equal(cancelled.shipped, 5);
  assert.equal(cancelled.ready, 0);
  assert.equal(cancelled.cancelled, true);
  const cable = order('SO-2302').lines[1];
  assert.deepEqual([cable.shipped, cable.ready, cable.price], [200, 200, 590]);
  assert.equal(order('SO-2308').lines[4].price, 5020);
});

test('Harbor Pilots invoice identifies the approved revision at the sales price', () => {
  const so = order('SO-2299');
  const result = issue(so.so, so.quote, 'harbor-preview-A');
  const invoice = ledger().invoices.find((i) => i.number === result.number)!;
  assert.deepEqual(
    invoice.items.find((i) => i.line === 3),
    { line: 3, sku: 'VX-27Q-B', qty: 9, price: 41500, amount: 373500 }
  );
  assert.equal(invoice.total, 685800);
  assert.equal(order(so.so).status, 'Closed');
});

test('Granary gets one invoice once its six docks arrive', () => {
  const so = order('SO-2311');
  assert.equal(so.status, 'On hold');
  assert.throws(() => issue(so.so, so.quote, 'hold-attempt'), /No quantities are billable/);
  deliver(report(granaryDocks));
  const released = order(so.so);
  assert.equal(released.readyCents, 2146000);
  issue(so.so, released.quote, 'complete-order');
  assert.equal(order(so.so).readyCents, 0);
});

test('same bytes, renamed rows, overlapping files and new delivery', () => {
  const original = readFileSync(path.join(projectDir, 'data/shipments/harlow_2026-10-29.csv'), 'utf8');
  assert.equal(deliver(original, 'renamed.csv').reused, true);
  assert.equal(ledger().batches.length, 9);
  const rows = [
    '2026-11-02,Harlow,H-778812,1,PO-5514,2,DK-USBC-G2,12,EA,2026-10-28,UPS,1Z9F42A0000002012',
    '2026-11-02,Harlow,H-OTHER,1,PO-5514,2,DK-USBC-G2,12,EA,2026-10-28,UPS,1Z9F42A0000002012',
    '2026-11-02,Harlow,H-FRESH,1,PO-5514,2,DK-USBC-G2,12,EA,2026-11-02,UPS,NEW-TRACK'
  ];
  const { batch } = deliver(report(...rows));
  assert.deepEqual([batch.accepted, batch.duplicates], [1, 2]);
  assert.equal(order('SO-2314').readyCents, 1740400);
});

test('a malformed file rolls back while unmatched business rows stay visible', () => {
  const n = ledger().batches.length;
  assert.throws(() => deliver(report(granaryDocks, 'short,row')), /Invalid CSV/);
  assert.throws(() => deliver('wrong,headers\na,b'), /Missing columns/);
  assert.equal(ledger().batches.length, n);
  const bad = [
    '2026-11-02,NorthPass,N-W,1,PO-5520,1,VX-24F-B,1,EA,2026-11-02,FedEx,1',
    '2026-11-02,NorthPass,N-U,1,PO-5520,1,VX-24F,1,BX,2026-11-02,FedEx,2',
    '2026-11-02,NorthPass,N-X,1,PO-UNKNOWN,1,VX-24F,1,EA,2026-11-02,FedEx,3',
    '2026-13-31,NorthPass,N-D,1,PO-5520,1,VX-24F,1,EA,2026-11-02,FedEx,4',
    '2026-11-02,Harlow,N-S,1,PO-5520,1,VX-24F,1,EA,2026-11-02,FedEx,5',
    '2026-11-02,NorthPass,N-Q,1,PO-5520,1,VX-24F,-1,EA,2026-11-02,FedEx,6'
  ];
  assert.equal(deliver(report(...bad, granaryDocks)).batch.exceptions, 6);
  assert.equal(order('SO-2301').readyCents, 0);
  assert.equal(order('SO-2311').readyCents, 2146000);
  assert.equal(ledger().lastReport, '2026-11-02');
});

test('a conflicted distributor ID is suspended until a fresh corrected delivery', () => {
  const original = '2026-11-02,NorthPass,N-NEW,1,PO-5520,1,VX-24F,2,EA,2026-11-02,FedEx,TRACK-NEW';
  deliver(report(original));
  assert.equal(order('SO-2301').readyCents, 37800);
  const conflicting = original.replace(',2,EA', ',3,EA');
  deliver(report(conflicting));
  assert.equal(order('SO-2301').readyCents, 0);
  assert.equal(ledger().issues.filter((i) => i.reason === 'Conflicting shipment ID').length, 2);
  deliver(report(conflicting.replace('N-NEW', 'N-CONFIRMED')));
  assert.equal(order('SO-2301').readyCents, 56700);
});

test('overdelivery cannot create extra invoice units', () => {
  deliver(report('2026-11-02,NorthPass,N-OVER,1,PO-5520,1,VX-24F,6,EA,2026-11-02,FedEx,M-1'));
  const so = order('SO-2301');
  assert.equal(so.invoiceItems[0].qty, 4);
  assert.equal(so.readyCents, 75600);
  assert.ok(ledger().issues.some((r) => r.reason === 'Excess quantity'));
});

test('stale previews fail and a lost invoice response can be retried', () => {
  const so = order('SO-2295');
  const first = issue(so.so, so.quote, 'ashgrove-request-01');
  assert.deepEqual(issue(so.so, so.quote, 'ashgrove-request-01'), {
    number: first.number,
    reused: true
  });
  assert.throws(() => issue(so.so, so.quote, 'different-click'), /No quantities are billable/);
  deliver(report('2026-11-02,NorthPass,N-REST,1,PO-5512,2,HS-USB,3,EA,2026-11-02,FedEx,REST-1'));
  const next = order(so.so);
  assert.equal(next.readyCents, 18300);
  assert.throws(() => issue(so.so, so.quote, 'outdated-click'), /preview is out of date/);
  assert.throws(() => issue(so.so, next.quote, 'ashgrove-request-01'), /different invoice preview/);
  issue(so.so, next.quote, 'ashgrove-request-02');
  assert.equal(order(so.so).status, 'Closed');
});

test('a stale preview cannot invoice the next four laptops even when the dollar amount matches', () => {
  const first = order('SO-2288');
  issue(first.so, first.quote, 'first-four-laptops');
  deliver(report('2026-11-02,Harlow,H-NEXT,1,PO-5516,1,LT-PRO15,4,EA,2026-11-02,UPS,NEXT-FOUR'));
  const next = order(first.so);
  assert.equal(next.readyCents, first.readyCents);
  assert.notEqual(next.quote, first.quote);
  assert.throws(() => issue(first.so, first.quote, 'older-open-tab'), /preview is out of date/);
  assert.equal(issue(next.so, next.quote, 'next-four-laptops').reused, false);
});

test('a failed invoice item write leaves no half-issued invoice', () => {
  const so = order('SO-2308');
  fixture.db.exec(
    "CREATE TRIGGER test_failure BEFORE INSERT ON invoice_items WHEN NEW.line=2 BEGIN SELECT RAISE(ABORT,'interrupted'); END"
  );
  assert.throws(() => issue(so.so, so.quote, 'retry-on-failure'), /interrupted/);
  assert.equal(ledger().invoices.length, 12);
  assert.equal(order(so.so).readyCents, 777900);
  fixture.db.exec('DROP TRIGGER test_failure');
  assert.equal(issue(so.so, so.quote, 'retry-on-failure').number, 'INV-1188');
});

test('restarting preserves invoices, imports and the opening seed', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cinderford-test-'));
  const dbFile = path.join(dir, 'billing.sqlite');
  try {
    const first = createApp({ dbFile });
    try {
      importReport(first.db, first.catalog, 'monday.csv', report(granaryDocks), 'Dana Whitfield');
      const so = workspace(first.db, first.catalog, dana()).orders.find((o) => o.so === 'SO-2311')!;
      issueInvoice(first.db, first.catalog, dana(), so.so, so.quote, 'persist-invoice');
    } finally {
      first.db.close();
    }
    const second = createApp({ dbFile });
    try {
      const reopened = workspace(second.db, second.catalog, dana());
      assert.equal(reopened.batches.length, 10);
      assert.equal(reopened.invoices.length, 13);
      assert.equal(reopened.orders.find((o) => o.so === 'SO-2311')!.readyCents, 0);
    } finally {
      second.db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
