import { DatabaseSync } from 'node:sqlite';
import type { Catalog } from './catalog.ts';
import { cents, lineKey } from './catalog.ts';

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openLedger(file: string, catalog: Catalog): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS batches (
      id INTEGER PRIMARY KEY, digest TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      reportDate TEXT NOT NULL, importedAt TEXT NOT NULL, actor TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY, batchId INTEGER NOT NULL REFERENCES batches(id),
      sourceRow INTEGER NOT NULL, fileDate TEXT NOT NULL, distributor TEXT NOT NULL,
      shipment TEXT NOT NULL, shipLine TEXT NOT NULL, po TEXT NOT NULL, poLine TEXT NOT NULL,
      sku TEXT NOT NULL, rawQty TEXT NOT NULL, uom TEXT NOT NULL, shipDate TEXT NOT NULL,
      carrier TEXT NOT NULL, tracking TEXT NOT NULL, so TEXT NOT NULL, line INTEGER NOT NULL,
      eventKey TEXT NOT NULL, fingerprint TEXT NOT NULL,
      units INTEGER NOT NULL, status TEXT NOT NULL, reason TEXT NOT NULL, detail TEXT NOT NULL,
      reviewNote TEXT NOT NULL DEFAULT '', reviewer TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS receipt_event ON receipts(eventKey);
    CREATE INDEX IF NOT EXISTS receipt_fingerprint ON receipts(fingerprint);
    CREATE INDEX IF NOT EXISTS receipt_order ON receipts(so,line);
    CREATE TABLE IF NOT EXISTS invoices (
      number TEXT PRIMARY KEY, seq INTEGER NOT NULL UNIQUE, so TEXT NOT NULL, date TEXT NOT NULL,
      issuer TEXT NOT NULL, requestKey TEXT UNIQUE, quote TEXT
    );
    CREATE TABLE IF NOT EXISTS invoice_items (
      invoice TEXT NOT NULL REFERENCES invoices(number), line INTEGER NOT NULL, sku TEXT NOT NULL,
      qty INTEGER NOT NULL CHECK(qty > 0), price INTEGER NOT NULL, amount INTEGER NOT NULL,
      PRIMARY KEY(invoice,line,sku)
    );
  `);
  transaction(db, () => {
    const header = db.prepare(
      'INSERT OR IGNORE INTO invoices(number,seq,so,date,issuer) VALUES (?,?,?,?,?)'
    );
    const item = db.prepare(
      'INSERT OR IGNORE INTO invoice_items(invoice,line,sku,qty,price,amount) VALUES (?,?,?,?,?,?)'
    );
    for (const r of catalog.history) {
      const sale = catalog.sales.get(lineKey(r.so_number, r.so_line));
      if (!sale || Number(r.qty) * cents(r.unit_price) !== cents(r.amount)) {
        throw new Error('Invalid historical invoice line: ' + r.invoice_no);
      }
      header.run(
        r.invoice_no,
        Number(r.invoice_no.replace('INV-', '')),
        r.so_number,
        r.invoice_date,
        'Historical import'
      );
      item.run(r.invoice_no, sale.line, sale.sku, Number(r.qty), cents(r.unit_price), cents(r.amount));
    }
  });
  return db;
}
