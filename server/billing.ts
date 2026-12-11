import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Catalog, Sale } from './catalog.ts';
import { InputError, lineKey } from './catalog.ts';
import { transaction } from './db.ts';
import { listBatches, readReceipts, validDate } from './imports.ts';
import type {
  Invoice,
  InvoiceItem,
  Order,
  OrderLine,
  Receipt,
  User,
  Workspace
} from '../shared/types.ts';

export function readInvoices(db: DatabaseSync): Invoice[] {
  const headers = db.prepare('SELECT number,so,date,issuer FROM invoices ORDER BY seq DESC').all();
  const rows = db
    .prepare('SELECT invoice,line,sku,qty,price,amount FROM invoice_items ORDER BY line,sku')
    .all();
  return headers.map((h) => {
    const items = rows
      .filter((row) => row.invoice === h.number)
      .map(({ line, sku, qty, price, amount }) => ({ line, sku, qty, price, amount }) as InvoiceItem);
    return {
      number: String(h.number),
      so: String(h.so),
      date: String(h.date),
      issuer: String(h.issuer),
      items,
      total: items.reduce((sum, i) => sum + i.amount, 0)
    };
  });
}

function reconcileLine(
  sale: Sale,
  receipts: Receipt[],
  billedItems: InvoiceItem[],
  purchaseRefs: string[]
) {
  const shipped = receipts.reduce((sum, r) => sum + r.units, 0);
  const billed = billedItems.reduce((sum, i) => sum + i.qty, 0);
  const ready = sale.cancelled ? 0 : Math.max(0, Math.min(sale.qty, shipped) - billed);
  let note = '';
  if (sale.cancelled) note = sale.note || 'Cancelled by the agency.';
  else if (billed > shipped)
    note = 'Invoice history exceeds the matched shipment quantity. Review before billing again.';
  else if (shipped > sale.qty)
    note = 'Shipment quantity exceeds this sales order line. Billing is capped at the ordered quantity.';
  else if (shipped < sale.qty) note = 'Awaiting ' + (sale.qty - shipped) + ' ' + sale.unit + '.';
  else if (billed >= sale.qty) note = 'Fully invoiced.';
  const line: OrderLine = {
    line: sale.line,
    sku: sale.sku,
    description: sale.description,
    ordered: sale.qty,
    unit: sale.unit,
    price: sale.price,
    cancelled: sale.cancelled,
    shipped,
    billed,
    ready,
    note,
    receipts,
    purchaseRefs
  };
  const byPart = new Map<string, number>();
  for (const r of receipts) if (r.units) byPart.set(r.sku, (byPart.get(r.sku) ?? 0) + r.units);
  for (const i of billedItems) byPart.set(i.sku, (byPart.get(i.sku) ?? 0) - i.qty);
  const items: InvoiceItem[] = [];
  let remaining = ready;
  for (const [sku, available] of [...byPart].sort(([a], [b]) => a.localeCompare(b))) {
    const qty = Math.min(remaining, available);
    if (qty <= 0) continue;
    items.push({ line: sale.line, sku, qty, price: sale.price, amount: qty * sale.price });
    remaining -= qty;
  }
  return { line, items };
}

export function reconcile(
  catalog: Catalog,
  receipts: Receipt[],
  invoices: Invoice[],
  user: User
): Order[] {
  const orders = new Map<string, Order>();
  const purchasesByLine = Map.groupBy(catalog.purchases.values(), (p) => lineKey(p.so, p.soLine));
  const receiptsByLine = Map.groupBy(receipts, (r) => lineKey(r.so, r.line));
  const invoiceRows = invoices.flatMap((inv) => inv.items.map((item) => ({ so: inv.so, item })));
  const billedByLine = Map.groupBy(invoiceRows, (r) => lineKey(r.so, r.item.line));

  for (const [key, sale] of catalog.sales) {
    if (user.role === 'sales_rep' && user.name !== sale.rep) continue;
    const agency = catalog.agencies.get(sale.agencyId)!;
    let order = orders.get(sale.so);
    if (!order) {
      order = {
        so: sale.so,
        agency: agency.name,
        agencyPO: sale.agencyPO,
        agencyNotes: agency.billing_notes,
        contact: agency.billing_contact,
        rep: sale.rep,
        status: 'Awaiting shipment',
        reason: '',
        readyCents: 0,
        lines: [],
        invoiceItems: [],
        quote: ''
      };
      orders.set(sale.so, order);
    }
    const purchaseRefs = (purchasesByLine.get(key) ?? []).map((p) => p.po + ' / ' + p.line);
    const { line, items } = reconcileLine(
      sale,
      receiptsByLine.get(key) ?? [],
      (billedByLine.get(key) ?? []).map((r) => r.item),
      purchaseRefs
    );
    order.lines.push(line);
    order.invoiceItems.push(...items);
  }

  for (const order of orders.values()) {
    order.lines.sort((a, b) => a.line - b.line);
    const active = order.lines.filter((l) => !l.cancelled);
    const missing = active.filter((l) => l.shipped < l.ordered);
    const exceptions = active.flatMap((l) => l.receipts.filter((r) => r.status === 'Exception'));
    // Granary AP requires one invoice for the entire order.
    const granary = catalog.sales.get(lineKey(order.so, order.lines[0].line))!.agencyId === 'AG-02';
    if (active.every((l) => l.billed >= l.ordered)) {
      order.status = 'Closed';
      order.reason = 'All active lines have been invoiced.';
    } else if (granary && (missing.length || active.some((l) => l.billed > 0))) {
      order.status = 'On hold';
      const missingParts = missing.map((l) => l.ordered - l.shipped + ' × ' + l.sku).join(', ');
      order.reason = missing.length
        ? 'Granary requires one complete invoice. Still waiting for ' + missingParts + '.'
        : 'Granary already has an invoice on this order. Reconcile it with AP before issuing another.';
      order.invoiceItems = [];
      for (const l of order.lines) l.ready = 0;
    } else if (order.invoiceItems.length) {
      order.status = 'Ready';
      order.reason = missing.length
        ? 'Shipped quantities can be billed now. The remaining units stay open.'
        : 'All active lines have shipped.';
    } else if (exceptions.length || active.some((l) => l.billed > l.shipped)) {
      order.status = 'On hold';
      order.reason = exceptions[0]?.detail || 'Invoice history exceeds matched shipments.';
    } else {
      order.reason = active.some((l) => l.billed > 0)
        ? 'Waiting for the rest of the order to ship.'
        : 'No matched shipments yet.';
    }
    order.readyCents = order.invoiceItems.reduce((sum, i) => sum + i.amount, 0);
    // A later delivery can have exactly the same quantity and price as the one just billed.
    const evidence = order.lines
      .filter((l) => !l.cancelled)
      .map((l) => [l.line, l.billed, l.receipts.filter((r) => r.units > 0).map((r) => [r.id, r.units])]);
    order.quote = createHash('sha256')
      .update(JSON.stringify([order.so, order.invoiceItems, evidence]))
      .digest('hex');
  }
  return [...orders.values()].sort((a, b) => a.so.localeCompare(b.so));
}

export function workspace(db: DatabaseSync, catalog: Catalog, user: User): Workspace {
  const receipts = readReceipts(db);
  const invoices = readInvoices(db);
  const orders = reconcile(catalog, receipts, invoices, user);
  const visible = new Set(orders.map((o) => o.so));
  const rep = user.role === 'sales_rep';
  const visibleReceipts = rep ? receipts.filter((r) => visible.has(r.so)) : receipts;
  return {
    orders,
    invoices: invoices.filter((i) => visible.has(i.so)),
    batches: rep ? [] : listBatches(db),
    issues: rep ? [] : receipts.filter((r) => r.status !== 'Accepted').reverse(),
    lastReport: visibleReceipts.reduce(
      (last, r) => (r.fileDate > last && validDate(r.fileDate) ? r.fileDate : last),
      ''
    )
  };
}

export function issueInvoice(
  db: DatabaseSync,
  catalog: Catalog,
  actor: User,
  so: string,
  quote: string,
  key: string
) {
  if (!['owner', 'accounts_receivable'].includes(actor.role))
    throw new InputError(403, 'This role cannot issue invoices.');
  if (!/^[\w-]{8,100}$/.test(key) || !/^[a-f0-9]{64}$/.test(quote))
    throw new InputError(400, 'A valid preview and request key are required.');
  return transaction(db, () => {
    const prev = db.prepare('SELECT number,so,quote FROM invoices WHERE requestKey=?').get(key);
    if (prev) {
      if (prev.so !== so || prev.quote !== quote)
        throw new InputError(409, 'This request key belongs to a different invoice preview.');
      return { number: String(prev.number), reused: true };
    }
    const order = reconcile(catalog, readReceipts(db), readInvoices(db), actor).find((o) => o.so === so);
    if (!order) throw new InputError(404, 'Order not found.');
    if (!order.readyCents) throw new InputError(409, 'No quantities are billable on this order.');
    if (order.quote !== quote)
      throw new InputError(409, 'This invoice preview is out of date. Review the order again.');
    const seq = Number(db.prepare('SELECT coalesce(max(seq),0)+1 AS n FROM invoices').get()!.n);
    const number = 'INV-' + seq;
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Phoenix' }).format(new Date());
    db.prepare(
      'INSERT INTO invoices(number,seq,so,date,issuer,requestKey,quote) VALUES (?,?,?,?,?,?,?)'
    ).run(number, seq, so, date, actor.name, key, quote);
    const insert = db.prepare(
      'INSERT INTO invoice_items(invoice,line,sku,qty,price,amount) VALUES (?,?,?,?,?,?)'
    );
    for (const item of order.invoiceItems)
      insert.run(number, item.line, item.sku, item.qty, item.price, item.amount);
    return { number, reused: false };
  });
}
