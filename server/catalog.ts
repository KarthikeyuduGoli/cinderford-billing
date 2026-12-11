import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import type { User } from '../shared/types.ts';

export class InputError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type CsvRow = Record<string, string>;

export function readCsv(text: string, required: string[]): CsvRow[] {
  let foundHeader = false;
  try {
    const records = parse(text, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      columns: (header: string[]) => {
        foundHeader = true;
        const missing = required.filter((name) => !header.includes(name));
        if (missing.length) throw new Error('Missing columns: ' + missing.join(', '));
        if (new Set(header).size !== header.length) throw new Error('Duplicate column name');
        return header;
      }
    }) as CsvRow[];
    if (!foundHeader || !records.length) throw new Error('The file has no data rows');
    return records;
  } catch (error) {
    throw new InputError(400, 'Invalid CSV. ' + (error as Error).message);
  }
}

export function cents(value: string): number {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error('Invalid price: ' + value);
  const [whole, fraction = ''] = value.split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount)) throw new Error('Amount is outside the supported range');
  return amount;
}

export function positive(value: string): boolean {
  return /^[1-9]\d*$/.test(value) && Number(value) <= 1_000_000;
}

export const lineKey = (id: string, line: string | number) => JSON.stringify([id, Number(line)]);
export interface Sale {
  so: string;
  agencyId: string;
  agencyPO: string;
  rep: string;
  line: number;
  sku: string;
  description: string;
  qty: number;
  unit: string;
  price: number;
  cancelled: boolean;
  note: string;
}
export interface Purchase {
  po: string;
  line: number;
  so: string;
  soLine: number;
  sku: string;
  distributorSku: string;
  distributor: string;
  qty: number;
  uom: string;
}
export interface Agency {
  id: string;
  name: string;
  billing_contact: string;
  billing_notes: string;
}
export interface Catalog {
  users: User[];
  agencies: Map<string, Agency>;
  sales: Map<string, Sale>;
  purchases: Map<string, Purchase>;
  history: CsvRow[];
}

export function loadCatalog(dataDir: string): Catalog {
  const read = (file: string) => readFileSync(path.join(dataDir, 'static', file), 'utf8');
  const agencies: Agency[] = JSON.parse(read('agencies.json'));
  const users: User[] = JSON.parse(read('users.json'));
  const sales = new Map<string, Sale>();
  const purchases = new Map<string, Purchase>();
  for (const r of readCsv(read('sales-orders.csv'), [
    'so_number',
    'so_line',
    'qty',
    'unit_price',
    'line_status'
  ])) {
    const key = lineKey(r.so_number, r.so_line);
    if (!positive(r.qty) || sales.has(key) || !['Open', 'Cancelled'].includes(r.line_status)) {
      throw new Error('Invalid or duplicate sales order line: ' + key);
    }
    sales.set(key, {
      so: r.so_number,
      agencyId: r.agency_id,
      agencyPO: r.agency_po,
      rep: r.rep,
      line: Number(r.so_line),
      sku: r.mfr_part,
      description: r.description,
      qty: Number(r.qty),
      unit: r.unit,
      price: cents(r.unit_price),
      cancelled: r.line_status === 'Cancelled',
      note: r.line_note
    });
  }
  for (const r of readCsv(read('purchase-orders.csv'), [
    'po_number',
    'po_line',
    'so_number',
    'so_line',
    'qty'
  ])) {
    const key = lineKey(r.po_number, r.po_line);
    if (!positive(r.qty) || purchases.has(key) || !sales.has(lineKey(r.so_number, r.so_line))) {
      throw new Error('Invalid purchase order mapping: ' + key);
    }
    purchases.set(key, {
      po: r.po_number,
      line: Number(r.po_line),
      so: r.so_number,
      soLine: Number(r.so_line),
      distributor: r.distributor,
      distributorSku: r.distributor_part,
      sku: r.mfr_part,
      qty: Number(r.qty),
      uom: r.uom
    });
  }
  return {
    sales,
    purchases,
    users: users.map(({ id, name, role }) => ({ id, name, role })),
    agencies: new Map(agencies.map((a) => [a.id, a])),
    history: readCsv(read('invoices-sent.csv'), [
      'invoice_no',
      'so_number',
      'so_line',
      'qty',
      'unit_price',
      'amount',
      'invoice_date'
    ])
  };
}
