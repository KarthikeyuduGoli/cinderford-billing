import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AlertCircle,
  ArrowLeftRight,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  FileText,
  Layers3,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PackageCheck,
  Upload,
  X
} from 'lucide-react';
import type { Batch, OrderStatus, User, Workspace } from '../shared/types.ts';
import { api, dateLabel, Metrics, roles } from './ui.tsx';
import { InvoiceDetail, Invoices, OrderDetail, OrderList } from './Orders.tsx';
import { Exceptions, Imports, ReviewPanel, UploadPanel } from './Operations.tsx';

const pages = [
  { id: 'overview', name: 'Overview', title: 'Billing overview', icon: LayoutDashboard },
  { id: 'orders', name: 'Sales orders', title: 'Sales orders', icon: ClipboardList },
  { id: 'invoices', name: 'Invoices', title: 'Invoices', icon: FileText },
  { id: 'imports', name: 'Shipment imports', title: 'Shipment imports', icon: ArrowLeftRight },
  { id: 'exceptions', name: 'Exceptions', title: 'Exceptions', icon: AlertCircle }
] as const;
type Page = (typeof pages)[number]['id'];
type Panel =
  | { type: 'order' | 'invoice'; id: string }
  | { type: 'review'; id: number }
  | { type: 'upload' }
  | null;

function BillingDesk({
  user,
  users,
  switchUser
}: {
  user: User;
  users: User[];
  switchUser: (id: string) => void;
}) {
  const available = pages.filter(
    (p) => user.role !== 'sales_rep' || !['imports', 'exceptions'].includes(p.id)
  );
  function pageFromHash(): Page {
    return available.find((p) => '#' + p.id === location.hash)?.id ?? 'overview';
  }
  const [page, setPage] = useState<Page>(pageFromHash);
  const [filter, setFilter] = useState<OrderStatus | 'All'>('All');
  const [panel, setPanel] = useState<Panel>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mobileNav, setMobileNav] = useState(false);
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++version.current;
    const value = await api<Workspace>(user.id, '/workspace');
    if (request === version.current) {
      setWorkspace(value);
      setError('');
    }
  }, [user.id]);
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
    return () => {
      version.current++;
    };
  }, [refresh]);
  useEffect(() => {
    function change() {
      setPage(pageFromHash());
      setPanel(null);
      setMobileNav(false);
    }
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, [user.id]);
  function go(id: Page) {
    setPage(id);
    setPanel(null);
    setMobileNav(false);
    location.hash = id;
  }
  function ordersWith(f: OrderStatus | 'All') {
    setFilter(f);
    go('orders');
  }
  function viewInvoice(id: string) {
    setPanel({ type: 'invoice', id });
  }
  async function issue(so: string, quote: string, requestKey: string) {
    try {
      const r = await api<{ number: string }>(
        user.id,
        '/orders/' + encodeURIComponent(so) + '/invoices',
        'POST',
        { quote, requestKey }
      );
      await refresh();
      setNotice(r.number + ' issued for ' + so + '.');
      viewInvoice(r.number);
    } catch (e) {
      await refresh().catch(() => {});
      throw e;
    }
  }
  async function upload(file: File) {
    const result = await api<{ batch: Batch; reused: boolean }>(user.id, '/imports', 'POST', {
      name: file.name,
      csv: await file.text()
    });
    await refresh();
    return result;
  }
  async function review(id: number, note: string) {
    await api(user.id, '/exceptions/' + id, 'PATCH', { note });
    await refresh();
    setPanel(null);
    setNotice('Review saved.');
  }
  const order = panel?.type === 'order' && workspace?.orders.find((o) => o.so === panel.id);
  const invoice = panel?.type === 'invoice' && workspace?.invoices.find((i) => i.number === panel.id);
  const issueRow = panel?.type === 'review' && workspace?.issues.find((i) => i.id === panel.id);
  const openIssues = workspace?.issues.filter((r) => !r.reviewNote).length ?? 0;
  return (
    <div className="shell">
      {mobileNav && (
        <button
          className="nav-scrim"
          aria-label="Close navigation"
          onClick={() => setMobileNav(false)}
        />
      )}
      <aside className={'sidebar' + (mobileNav ? ' expanded' : '')}>
        <div className="brand">
          <span className="brand-mark">
            <Layers3 size={24} strokeWidth={2.2} />
          </span>
          <div>
            <b>Cinderford</b>
            <span>Federal Supply</span>
          </div>
          <button
            className="mobile-close"
            onClick={() => setMobileNav(false)}
            aria-label="Close navigation"
          >
            <PanelLeftClose size={19} />
          </button>
        </div>
        <nav aria-label="Main navigation">
          {available.map((p) => (
            <a
              href={'#' + p.id}
              key={p.id}
              className={(p.id === page ? 'selected ' : '') + (p.id === 'imports' ? 'group-start' : '')}
              aria-current={p.id === page ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                if (p.id === 'orders') setFilter('All');
                go(p.id);
              }}
            >
              <p.icon size={18} strokeWidth={1.7} />
              <span>{p.name}</span>
              {p.id === 'exceptions' && openIssues > 0 && <i className="nav-count">{openIssues}</i>}
            </a>
          ))}
        </nav>
        <label className="identity">
          <span className="avatar">
            {user.name
              .split(' ')
              .map((n) => n[0])
              .join('')}
          </span>
          <span className="identity-name">
            <b>{user.name}</b>
            <small>{roles[user.role]}</small>
          </span>
          <ChevronDown size={15} />
          <select aria-label="Act as user" value={user.id} onChange={(e) => switchUser(e.target.value)}>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} — {roles[u.role]}
              </option>
            ))}
          </select>
        </label>
      </aside>
      <main>
        <button className="mobile-menu secondary" onClick={() => setMobileNav(true)}>
          <Menu size={16} />
          Menu
        </button>
        <header className="page-head">
          <div>
            <h1>{pages.find((p) => p.id === page)!.title}</h1>
            {workspace?.lastReport && (
              <span className="date-line">
                <CalendarDays size={14} />
                Latest shipment report · {dateLabel(workspace.lastReport)}
              </span>
            )}
          </div>
          {user.role !== 'sales_rep' && (
            <button className="primary" onClick={() => setPanel({ type: 'upload' })}>
              <Upload size={16} />
              Import shipments
            </button>
          )}
        </header>
        {error && (
          <div role="alert" className="error">
            {error}{' '}
            <button className="text-button" onClick={() => refresh().catch((e) => setError(e.message))}>
              Retry
            </button>
          </div>
        )}
        {notice && (
          <div role="status" className="notice">
            <PackageCheck size={17} />
            {notice}
            <button
              className="icon-button"
              onClick={() => setNotice('')}
              aria-label="Dismiss notification"
            >
              <X size={15} />
            </button>
          </div>
        )}
        {!workspace && !error && <p role="status">Loading billing records…</p>}
        {workspace && (
          <>
            {page === 'overview' && <Metrics orders={workspace.orders} open={ordersWith} />}
            {(page === 'overview' || page === 'orders') && (
              <OrderList
                key={page}
                overview={page === 'overview'}
                orders={workspace.orders}
                filter={filter}
                setFilter={setFilter}
                select={(id) => setPanel({ type: 'order', id })}
                all={() => ordersWith('All')}
              />
            )}
            {page === 'invoices' && (
              <Invoices invoices={workspace.invoices} orders={workspace.orders} select={viewInvoice} />
            )}
            {page === 'imports' && <Imports batches={workspace.batches} />}
            {page === 'exceptions' && (
              <Exceptions
                issues={workspace.issues}
                review={(r) => setPanel({ type: 'review', id: r.id })}
              />
            )}
            {order && (
              <OrderDetail
                key={order.so}
                order={order}
                invoices={workspace.invoices}
                user={user}
                close={() => setPanel(null)}
                viewInvoice={viewInvoice}
                issue={issue}
              />
            )}
            {invoice && (
              <InvoiceDetail
                invoice={invoice}
                order={workspace.orders.find((o) => o.so === invoice.so)!}
                close={() => setPanel(null)}
              />
            )}
            {issueRow && <ReviewPanel row={issueRow} close={() => setPanel(null)} save={review} />}
          </>
        )}
        {panel?.type === 'upload' && user.role !== 'sales_rep' && (
          <UploadPanel close={() => setPanel(null)} upload={upload} />
        )}
      </main>
    </div>
  );
}

function App() {
  const [users, setUsers] = useState<User[]>([]);
  const [id, setId] = useState(() => localStorage.getItem('cinderford-user') || 'u-dana');
  const [error, setError] = useState('');
  useEffect(() => {
    api<User[]>('', '/users')
      .then(setUsers)
      .catch((e) => setError(e.message));
  }, []);
  if (error)
    return (
      <div className="startup" role="alert">
        {error}{' '}
        <button className="secondary" onClick={() => location.reload()}>
          Retry
        </button>
      </div>
    );
  if (!users.length) return <div className="startup">Loading billing desk…</div>;
  const user = users.find((u) => u.id === id) ?? users[0];
  return (
    <BillingDesk
      key={user.id}
      user={user}
      users={users}
      switchUser={(value) => {
        localStorage.setItem('cinderford-user', value);
        setId(value);
      }}
    />
  );
}

createRoot(document.getElementById('root')!).render(<App />);
