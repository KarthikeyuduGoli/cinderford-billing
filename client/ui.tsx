import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowUpRight,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  PackageOpen,
  Search,
  X
} from 'lucide-react';
import type { Order, OrderStatus, User } from '../shared/types.ts';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const dates = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC'
});
export const usd = (cents: number) => money.format(cents / 100);
export function dateLabel(value: string) {
  const date = new Date(value.slice(0, 10) + 'T12:00:00Z');
  return Number.isFinite(date.valueOf()) ? dates.format(date) : value || '—';
}
export const roles = {
  owner: 'Owner',
  accounts_receivable: 'Accounts receivable',
  purchasing: 'Purchasing',
  sales_rep: 'Sales rep'
};
export const canIssue = (user: User) => user.role === 'owner' || user.role === 'accounts_receivable';
export const byAmount = (a: Order, b: Order) => b.readyCents - a.readyCents || a.so.localeCompare(b.so);

export async function api<T>(userId: string, route: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api' + route, {
    method,
    headers: { 'X-User-Id': userId, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data as T;
}

export function Status({ value }: { value: string }) {
  const tone = ['Ready', 'Accepted', 'Reviewed'].includes(value)
    ? 'green'
    : ['On hold', 'Exception', 'Open'].includes(value)
      ? 'amber'
      : value === 'Duplicate'
        ? 'purple'
        : 'slate';
  return (
    <span className={'status ' + tone}>
      <i aria-hidden="true" />
      {value}
    </span>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder
}: {
  value: string;
  onChange: (s: string) => void;
  placeholder: string;
}) {
  return (
    <label className="search">
      <Search size={16} />
      <input
        type="search"
        value={value}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <PackageOpen size={24} strokeWidth={1.5} />
      <p>{children}</p>
    </div>
  );
}

export function Drawer({
  title,
  subtitle,
  close,
  children
}: {
  title: string;
  subtitle?: string;
  close: () => void;
  children: ReactNode;
}) {
  const el = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = el.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={el}
      className="drawer"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === el.current) {
          const b = el.current!.getBoundingClientRect();
          if (e.clientX < b.left || e.clientX > b.right) close();
        }
      }}
    >
      <div className="drawer-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button className="icon-button" onClick={close} aria-label="Close panel">
          <X size={19} />
        </button>
      </div>
      <div className="drawer-body">{children}</div>
    </dialog>
  );
}

export function Metrics({ orders, open }: { orders: Order[]; open: (s: OrderStatus) => void }) {
  const ready = orders.filter((o) => o.readyCents > 0);
  const total = ready.reduce((sum, o) => sum + o.readyCents, 0);
  const hold = orders.filter((o) => o.status === 'On hold').length;
  const wait = orders.filter((o) => o.status === 'Awaiting shipment').length;
  return (
    <section className="metrics" aria-label="Order balances">
      <button className="metric value" onClick={() => open('Ready')}>
        <span className="metric-label">
          <CircleDollarSign size={17} />
          Billable now
        </span>
        <strong>{usd(total)}</strong>
        <span className="metric-foot">
          Across {ready.length} {ready.length === 1 ? 'order' : 'orders'}
          <ArrowUpRight size={15} />
        </span>
      </button>
      <button className="metric" onClick={() => open('On hold')}>
        <span className="metric-label">
          <span className="metric-icon amber">
            <Clock3 size={17} />
          </span>
          On hold
        </span>
        <strong>{hold}</strong>
        <span className="metric-foot">
          View {hold === 1 ? 'order' : 'orders'}
          <ChevronRight size={15} />
        </span>
      </button>
      <button className="metric" onClick={() => open('Awaiting shipment')}>
        <span className="metric-label">
          <span className="metric-icon blue">
            <PackageOpen size={17} />
          </span>
          Awaiting shipment
        </span>
        <strong>{wait}</strong>
        <span className="metric-foot">
          View {wait === 1 ? 'order' : 'orders'}
          <ChevronRight size={15} />
        </span>
      </button>
    </section>
  );
}
