import { createHash } from 'node:crypto';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Receipt, ReceiptStatus, Batch } from '../shared/types.ts';
import { InputError, lineKey, positive, readCsv } from './catalog.ts';
import type { Catalog, CsvRow, Purchase, Sale } from './catalog.ts';
import { transaction } from './db.ts';

const columns = [
  'file_date',
  'distributor',
  'shipment_id',
  'ship_line',
  'po_number',
  'po_line',
  'mfr_part_shipped',
  'qty',
  'uom',
  'ship_date',
  'carrier',
  'tracking'
];
type Finding = { status: ReceiptStatus; units: number; reason: string; detail: string };

const exclude = (reason: string, detail: string): Finding => ({
  status: 'Exception',
  units: 0,
  reason,
  detail
});
const repeated = (reason: string, detail: string): Finding => ({
  status: 'Duplicate',
  units: 0,
  reason,
  detail
});

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validate(
  r: CsvRow,
  po: Purchase | undefined,
  sale: Sale | undefined,
  db: DatabaseSync
): Finding {
  if (!r.shipment_id || !positive(r.ship_line) || !positive(r.po_line) || !positive(r.qty)) {
    return exclude(
      'Invalid shipment row',
      'Shipment ID, line numbers and a positive whole quantity are required.'
    );
  }
  if (!validDate(r.file_date) || !validDate(r.ship_date) || r.ship_date > r.file_date) {
    return exclude(
      'Invalid date',
      'Check the report and ship dates. The ship date must be on or before the report date.'
    );
  }
  if (!po || !sale) return exclude('Unknown PO line', 'No purchase order line matches this reference.');
  if (po.distributor.toUpperCase() !== r.distributor.toUpperCase()) {
    return exclude('Wrong distributor', 'This PO belongs to ' + po.distributor + '.');
  }
  const substitute =
    po.po === 'PO-5530' &&
    po.line === 3 &&
    sale.so === 'SO-2299' &&
    sale.agencyId === 'AG-03' &&
    sale.sku === 'VX-27Q' &&
    r.mfr_part_shipped === 'VX-27Q-B';
  if (po.sku !== sale.sku || (r.mfr_part_shipped !== sale.sku && !substitute)) {
    return exclude(
      'Part mismatch',
      'Ordered ' + sale.sku + '. Purchasing approval is required for this part.'
    );
  }

  // PO-5521 orders boxes of ten. The library pays the per-cable price on the sales order.
  const box =
    po.distributorSku === 'CBL-C6-7-BX10' &&
    sale.sku === 'CBL-C6-7' &&
    po.uom === 'BX' &&
    sale.unit === 'EA';
  if ((po.uom !== sale.unit && !box) || (r.uom !== sale.unit && !(box && r.uom === 'BX'))) {
    return exclude('Unit mismatch', 'Cannot convert ' + r.uom + ' to ' + sale.unit + ' for this PO.');
  }
  const quantity = Number(r.qty) * (box && r.uom === 'BX' ? 10 : 1);
  if (sale.cancelled)
    return {
      ...exclude('Cancelled line', sale.note || 'The sales order line was cancelled.'),
      units: quantity
    };

  const prior = db
    .prepare('SELECT coalesce(sum(units),0) AS n FROM receipts WHERE po=? AND poLine=?')
    .get(r.po_number, r.po_line)!;
  const capacity = Math.max(0, po.qty * (box ? 10 : 1) - Number(prior.n));
  if (quantity > capacity)
    return {
      status: 'Exception',
      units: Math.min(quantity, capacity),
      reason: 'Excess quantity',
      detail:
        'Reported ' + quantity + ' ' + sale.unit + '. Only ' + capacity + ' remained on this PO line.'
    };
  if (substitute)
    return {
      status: 'Accepted',
      units: quantity,
      reason: 'Approved revision',
      detail:
        'Harbor Pilots approved rev B by phone. Priya recorded the approval on Oct 23. Invoice as VX-27Q-B at the order price.'
    };
  if (box && r.uom === 'BX')
    return {
      status: 'Accepted',
      units: quantity,
      reason: 'Box conversion',
      detail:
        r.qty +
        ' boxes × 10 cables = ' +
        quantity +
        ' EA. Pack size comes from ' +
        po.distributorSku +
        '.'
    };
  return { status: 'Accepted', units: quantity, reason: '', detail: '' };
}

function record(db: DatabaseSync, catalog: Catalog, batchId: number, r: CsvRow, sourceRow: number) {
  const po = catalog.purchases.get(lineKey(r.po_number, r.po_line));
  const sale = po && catalog.sales.get(lineKey(po.so, po.soLine));
  const distributor = r.distributor.toUpperCase();
  const eventKey = JSON.stringify([distributor, r.shipment_id, r.ship_line]);
  // Report date and shipment ID can both change on a distributor's resend.
  const fingerprint = JSON.stringify([
    distributor,
    r.po_number,
    r.po_line,
    r.mfr_part_shipped,
    r.qty,
    r.uom,
    r.ship_date,
    r.carrier.toUpperCase(),
    r.tracking.toUpperCase()
  ]);
  const first =
    r.shipment_id && positive(r.ship_line)
      ? db
          .prepare('SELECT id, fingerprint, shipment FROM receipts WHERE eventKey=? ORDER BY id LIMIT 1')
          .get(eventKey)
      : undefined;
  let finding: Finding;
  if (first && first.fingerprint !== fingerprint) {
    finding = exclude(
      'Conflicting shipment ID',
      'Two versions of this shipment line disagree. Both are excluded pending a distributor correction.'
    );
    db.prepare(
      "UPDATE receipts SET status='Exception', units=0, reason=?, detail=?, reviewNote='', reviewer='' WHERE id=?"
    ).run(finding.reason, finding.detail, first.id);
  } else if (first) {
    finding = repeated(
      'Repeated shipment line',
      'The same distributor shipment ID and line were recorded earlier.'
    );
  } else {
    const replay =
      r.tracking && r.carrier && validDate(r.ship_date)
        ? db
            .prepare(
              `
      SELECT shipment, name FROM receipts JOIN batches ON batches.id=receipts.batchId
      WHERE fingerprint=? AND shipment<>? AND units>0 ORDER BY receipts.id LIMIT 1
    `
            )
            .get(fingerprint, r.shipment_id)
        : undefined;
    finding = replay
      ? repeated(
          'Probable resend',
          'Matches ' +
            replay.shipment +
            ' in ' +
            replay.name +
            ' on PO line, part, quantity, unit, ship date, carrier and tracking.'
        )
      : validate(r, po, sale, db);
  }
  db.prepare(
    `INSERT INTO receipts(batchId,sourceRow,fileDate,distributor,shipment,shipLine,po,poLine,
    sku,rawQty,uom,shipDate,carrier,tracking,so,line,eventKey,fingerprint,units,status,reason,detail)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    batchId,
    sourceRow,
    r.file_date,
    r.distributor,
    r.shipment_id,
    r.ship_line,
    r.po_number,
    r.po_line,
    r.mfr_part_shipped,
    r.qty,
    r.uom,
    r.ship_date,
    r.carrier,
    r.tracking,
    sale?.so ?? '',
    sale?.line ?? 0,
    eventKey,
    fingerprint,
    finding.units,
    finding.status,
    finding.reason,
    finding.detail
  );
}

export function listBatches(db: DatabaseSync): Batch[] {
  return db
    .prepare(
      `SELECT b.id, b.name, b.reportDate, b.importedAt, b.actor, count(*) AS rows,
      sum(r.status='Accepted') AS accepted, sum(r.status='Duplicate') AS duplicates,
      sum(r.status='Exception') AS exceptions
    FROM batches b JOIN receipts r ON r.batchId=b.id GROUP BY b.id ORDER BY b.id DESC`
    )
    .all() as unknown as Batch[];
}

export function importReport(
  db: DatabaseSync,
  catalog: Catalog,
  name: string,
  text: string,
  actor: string
) {
  if (!name || name.length > 180 || !name.toLowerCase().endsWith('.csv'))
    throw new InputError(400, 'Choose a shipment CSV file.');
  if (Buffer.byteLength(text, 'utf8') > 2_000_000)
    throw new InputError(413, 'Each CSV must be under 2 MB.');
  const digest = createHash('sha256').update(text).digest('hex');
  return transaction(db, () => {
    const existing = db.prepare('SELECT id FROM batches WHERE digest=?').get(digest);
    if (existing)
      return { batch: listBatches(db).find((b) => b.id === Number(existing.id))!, reused: true };
    const rows = readCsv(text, columns);
    const date = rows.reduce(
      (latest, r) => (validDate(r.file_date) && r.file_date > latest ? r.file_date : latest),
      ''
    );
    const id = Number(
      db
        .prepare('INSERT INTO batches(digest,name,reportDate,importedAt,actor) VALUES (?,?,?,?,?)')
        .run(digest, path.basename(name.replaceAll('\\', '/')), date, new Date().toISOString(), actor)
        .lastInsertRowid
    );
    rows.forEach((r, index) => record(db, catalog, id, r, index + 2));
    return { batch: listBatches(db).find((b) => b.id === id)!, reused: false };
  });
}

export function readReceipts(db: DatabaseSync): Receipt[] {
  return db
    .prepare(
      `SELECT r.id,b.name AS fileName,r.sourceRow,r.fileDate,r.distributor,r.shipment,
    r.shipLine,r.po,r.poLine,r.sku,r.rawQty,r.uom,r.shipDate,r.carrier,r.tracking,r.so,r.line,
    r.units,r.status,r.reason,r.detail,r.reviewNote,r.reviewer
    FROM receipts r JOIN batches b ON b.id=r.batchId ORDER BY r.id`
    )
    .all() as unknown as Receipt[];
}
