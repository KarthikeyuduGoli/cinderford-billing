import { useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, FileText, ReceiptText } from 'lucide-react';
import type { Invoice, InvoiceItem, Order, OrderStatus, User } from '../shared/types.ts';
import { byAmount, canIssue, dateLabel, Drawer, Empty, SearchBox, Status, usd } from './ui.tsx';

type Filter = OrderStatus | 'All';
export function OrderList({
  orders,
  overview,
  filter,
  setFilter,
  select,
  all
}: {
  orders: Order[];
  overview: boolean;
  filter: Filter;
  setFilter: (f: Filter) => void;
  select: (so: string) => void;
  all: () => void;
}) {
  const [query, setQuery] = useState('');
  const visible = orders
    .filter(
      (o) =>
        (overview ? o.status === 'Ready' : filter === 'All' || o.status === filter) &&
        [o.so, o.agency, o.rep, o.agencyPO].join(' ').toLowerCase().includes(query.trim().toLowerCase())
    )
    .sort(overview ? byAmount : (a, b) => a.so.localeCompare(b.so));
  return (
    <section className="panel">
      <div className="panel-head">
        <div className="heading-count">
          <h2>{overview ? 'Ready to invoice' : 'Order register'}</h2>
          <span>{visible.length}</span>
        </div>
        {overview ? (
          <button className="text-button" onClick={all}>
            All orders <ArrowRight size={15} />
          </button>
        ) : (
          <SearchBox value={query} onChange={setQuery} placeholder="Search orders" />
        )}
      </div>
      {!overview && (
        <div className="filters" aria-label="Order status">
          {(['All', 'Ready', 'On hold', 'Awaiting shipment', 'Closed'] as Filter[]).map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f}
            </button>
          ))}
        </div>
      )}
      {visible.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Sales order</th>
                <th>Agency</th>
                <th>{overview ? 'Sales rep' : 'Status'}</th>
                <th className="num">Billable now</th>
                <th aria-label="Open order" />
              </tr>
            </thead>
            <tbody>
              {visible.map((o) => (
                <tr key={o.so} className="link-row" onClick={() => select(o.so)}>
                  <td>
                    <button
                      className="record-id"
                      onClick={(e) => {
                        e.stopPropagation();
                        select(o.so);
                      }}
                    >
                      {o.so}
                    </button>
                  </td>
                  <td>{o.agency}</td>
                  <td>
                    {overview ? <span className="muted">{o.rep}</span> : <Status value={o.status} />}
                  </td>
                  <td className="num amount">{usd(o.readyCents)}</td>
                  <td className="end-icon">
                    <ChevronRight size={15} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No matching orders.</Empty>
      )}
    </section>
  );
}

function ItemTable({ items }: { items: InvoiceItem[] }) {
  return (
    <div className="table-wrap inner-table">
      <table>
        <thead>
          <tr>
            <th>Line / part</th>
            <th className="num">Qty</th>
            <th className="num">Unit price</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.line + i.sku}>
              <td>
                {i.line} · {i.sku}
              </td>
              <td className="num">{i.qty}</td>
              <td className="num">{usd(i.price)}</td>
              <td className="num amount">{usd(i.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OrderLines({ order }: { order: Order }) {
  return (
    <section>
      <h3>Line reconciliation</h3>
      <div className="table-wrap inner-table">
        <table>
          <thead>
            <tr>
              <th>Ordered part</th>
              <th className="num">Ordered</th>
              <th className="num" title="Matched units in the sales order unit of measure">
                Shipped
              </th>
              <th className="num">Billed</th>
              <th className="num">Ready</th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((l) => (
              <tr key={l.line}>
                <td>
                  <b>{l.sku}</b>
                  <small>{l.cancelled ? 'Cancelled' : l.description}</small>
                </td>
                <td className="num">{l.ordered}</td>
                <td className="num">{l.shipped}</td>
                <td className="num">{l.billed}</td>
                <td className="num amount">{l.ready}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ShipmentDetails({ order }: { order: Order }) {
  return (
    <section>
      <h3>Shipment evidence</h3>
      <div className="evidence-list">
        {order.lines.map((l) => (
          <details key={l.line} className="evidence">
            <summary>
              <span>
                Line {l.line} · <b>{l.sku}</b>
                <small>{l.note || l.description}</small>
              </span>
              <span className="evidence-count">
                {l.receipts.length} {l.receipts.length === 1 ? 'row' : 'rows'} <ChevronDown size={14} />
              </span>
            </summary>
            {l.receipts.length === 0 ? (
              <p className="fine pending-po">
                Awaiting shipment on {l.purchaseRefs.join(', ') || 'an unassigned PO'}.
              </p>
            ) : (
              l.receipts.map((r) => (
                <div className="source" key={r.id}>
                  <div className="split">
                    <b>
                      {r.shipment} / {r.shipLine}
                    </b>
                    <Status value={r.status} />
                  </div>
                  <p>
                    {r.po} / {r.poLine} · {r.sku} · {r.rawQty} {r.uom} · {dateLabel(r.shipDate)}
                  </p>
                  <p>
                    {r.carrier} {r.tracking}
                  </p>
                  <small>
                    {r.fileName} · row {r.sourceRow}
                  </small>
                  {r.reason && (
                    <p>
                      <b>{r.reason}.</b> {r.detail}
                    </p>
                  )}
                  {r.reviewNote && (
                    <p>
                      Reviewed by {r.reviewer} · {r.reviewNote}
                    </p>
                  )}
                </div>
              ))
            )}
          </details>
        ))}
      </div>
    </section>
  );
}

export function OrderDetail({
  order,
  invoices,
  user,
  close,
  viewInvoice,
  issue
}: {
  order: Order;
  invoices: Invoice[];
  user: User;
  close: () => void;
  viewInvoice: (n: string) => void;
  issue: (so: string, quote: string, key: string) => Promise<void>;
}) {
  const [preview, setPreview] = useState<{
    quote: string;
    key: string;
    items: InvoiceItem[];
    total: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm() {
    if (!preview || busy) return;
    setBusy(true);
    setError('');
    try {
      await issue(order.so, preview.quote, preview.key);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const history = invoices.filter((i) => i.so === order.so);
  return (
    <Drawer
      title={preview ? 'Review invoice' : order.so}
      subtitle={preview ? order.so + ' · ' + order.agency : order.agency}
      close={close}
    >
      {preview ? (
        <>
          <button
            className="text-button"
            onClick={() => {
              setPreview(null);
              setError('');
            }}
          >
            <ArrowLeft size={15} />
            Order details
          </button>
          <div className="facts">
            <div>
              <span>Agency PO</span>
              <b>{order.agencyPO}</b>
            </div>
            <div>
              <span>Billing contact</span>
              <b>{order.contact || 'Unlisted'}</b>
            </div>
          </div>
          <ItemTable items={preview.items} />
          <div className="invoice-total">
            <span>Invoice total</span>
            <strong>{usd(preview.total)}</strong>
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="action-row">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setError('');
              }}
            >
              Back
            </button>
            <button className="primary" disabled={busy} onClick={confirm}>
              <ReceiptText size={16} />
              {busy ? 'Issuing…' : 'Issue invoice'}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="order-balance">
            <div>
              <span>Billable now</span>
              <strong>{usd(order.readyCents)}</strong>
            </div>
            <Status value={order.status} />
          </div>
          <p className="reason">{order.reason}</p>
          {canIssue(user) && order.readyCents > 0 && (
            <button
              className="primary"
              onClick={() =>
                setPreview({
                  quote: order.quote,
                  key: crypto.randomUUID(),
                  items: order.invoiceItems,
                  total: order.readyCents
                })
              }
            >
              <FileText size={16} />
              Review invoice
            </button>
          )}
          <div className="facts">
            <div>
              <span>Agency PO</span>
              <b>{order.agencyPO}</b>
            </div>
            <div>
              <span>Sales rep</span>
              <b>{order.rep}</b>
            </div>
          </div>
          <OrderLines order={order} />
          <ShipmentDetails order={order} />
          {order.agencyNotes && (
            <section>
              <h3>Agency billing notes</h3>
              <p className="reason">{order.agencyNotes}</p>
            </section>
          )}
          {history.length > 0 && (
            <section>
              <h3>Invoice history</h3>
              {history.map((i) => (
                <button className="history" key={i.number} onClick={() => viewInvoice(i.number)}>
                  <span>
                    {i.number} <small>{dateLabel(i.date)}</small>
                  </span>
                  <b>{usd(i.total)}</b>
                  <ChevronRight size={15} />
                </button>
              ))}
            </section>
          )}
        </>
      )}
    </Drawer>
  );
}

export function Invoices({
  invoices,
  orders,
  select
}: {
  invoices: Invoice[];
  orders: Order[];
  select: (n: string) => void;
}) {
  const [q, setQ] = useState('');
  const agencies = new Map(orders.map((o) => [o.so, o.agency]));
  const visible = invoices.filter((i) =>
    [i.number, i.so, agencies.get(i.so)].join(' ').toLowerCase().includes(q.trim().toLowerCase())
  );
  return (
    <section className="panel">
      <div className="panel-head">
        <div className="heading-count">
          <h2>Invoice register</h2>
          <span>{visible.length}</span>
        </div>
        <SearchBox value={q} onChange={setQ} placeholder="Search invoices" />
      </div>
      {visible.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Sales order</th>
                <th>Agency</th>
                <th>Issued</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((i) => (
                <tr className="link-row" key={i.number} onClick={() => select(i.number)}>
                  <td>
                    <button
                      className="record-id"
                      onClick={(e) => {
                        e.stopPropagation();
                        select(i.number);
                      }}
                    >
                      {i.number}
                    </button>
                  </td>
                  <td>{i.so}</td>
                  <td>{agencies.get(i.so)}</td>
                  <td className="nowrap">{dateLabel(i.date)}</td>
                  <td className="num amount">{usd(i.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No matching invoices.</Empty>
      )}
    </section>
  );
}

export function InvoiceDetail({
  invoice,
  order,
  close
}: {
  invoice: Invoice;
  order: Order;
  close: () => void;
}) {
  return (
    <Drawer title={invoice.number} subtitle={order.agency} close={close}>
      <div className="facts">
        <div>
          <span>Sales order</span>
          <b>{order.so}</b>
        </div>
        <div>
          <span>Agency PO</span>
          <b>{order.agencyPO}</b>
        </div>
        <div>
          <span>Issued</span>
          <b>{dateLabel(invoice.date)}</b>
        </div>
        <div>
          <span>Recorded by</span>
          <b>{invoice.issuer}</b>
        </div>
      </div>
      <ItemTable items={invoice.items} />
      <div className="invoice-total">
        <span>Invoice total</span>
        <strong>{usd(invoice.total)}</strong>
      </div>
    </Drawer>
  );
}
