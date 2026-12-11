import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, ChevronRight, FileSpreadsheet, Upload, X } from 'lucide-react';
import type { Batch, Receipt } from '../shared/types.ts';
import { dateLabel, Drawer, Empty, SearchBox, Status } from './ui.tsx';

export function Imports({ batches }: { batches: Batch[] }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div className="heading-count">
          <h2>Import history</h2>
          <span>{batches.length}</span>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>File</th>
              <th>Report date</th>
              <th>Imported by</th>
              <th className="num">Accepted</th>
              <th className="num">Duplicates</th>
              <th className="num">Exceptions</th>
            </tr>
          </thead>
          <tbody>
            {batches.map((b) => (
              <tr key={b.id}>
                <td>
                  <span className="filename">
                    <FileSpreadsheet size={16} />
                    {b.name}
                  </span>
                </td>
                <td className="nowrap">{dateLabel(b.reportDate)}</td>
                <td>{b.actor}</td>
                <td className="num">{b.accepted}</td>
                <td className="num">{b.duplicates}</td>
                <td className="num">{b.exceptions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function UploadPanel({
  close,
  upload
}: {
  close: () => void;
  upload: (f: File) => Promise<{ batch: Batch; reused: boolean }>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [results, setResults] = useState<{ name: string; message: string; ok: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  function choose(list: FileList | null) {
    if (list) {
      setFiles(Array.from(list));
      setResults([]);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !files.length) return;
    setBusy(true);
    for (const f of files) {
      try {
        if (f.size > 2_000_000) throw new Error('File exceeds 2 MB.');
        const { batch: b, reused } = await upload(f);
        setResults((last) => [
          ...last,
          {
            name: f.name,
            ok: true,
            message: reused
              ? 'Already imported. No changes.'
              : b.accepted +
                ' accepted · ' +
                b.duplicates +
                ' duplicates · ' +
                b.exceptions +
                ' exceptions'
          }
        ]);
      } catch (err) {
        setResults((last) => [...last, { name: f.name, ok: false, message: (err as Error).message }]);
      }
    }
    setFiles([]);
    setBusy(false);
    if (input.current) input.current.value = '';
  }
  return (
    <Drawer
      title="Import shipments"
      subtitle="Harlow and NorthPass distributor reports"
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <div
          className={'dropzone' + (drag ? ' dragging' : '')}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (!busy) choose(e.dataTransfer.files);
          }}
        >
          <Upload size={26} strokeWidth={1.5} />
          <h3>Drop shipment files here</h3>
          <p>CSV · Up to 2 MB per file</p>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            Choose files
          </button>
          <input
            ref={input}
            type="file"
            multiple
            accept=".csv,text/csv"
            aria-label="Shipment CSV files"
            hidden
            onChange={(e) => choose(e.target.files)}
          />
        </div>
        {files.length > 0 && (
          <ul className="file-list">
            {files.map((f, i) => (
              <li key={i}>
                <FileSpreadsheet size={15} />
                {f.name}
              </li>
            ))}
          </ul>
        )}
        {!!results.length && (
          <div aria-live="polite" className="upload-results">
            {results.map((r, i) => (
              <div key={i} className={r.ok ? 'result ok' : 'result bad'}>
                {r.ok ? <Check size={17} /> : <X size={17} />}
                <span>
                  <b>{r.name}</b>
                  <small>{r.message}</small>
                </span>
              </div>
            ))}
          </div>
        )}
        <div className="action-row">
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            Close
          </button>
          <button className="primary" type="submit" disabled={!files.length || busy}>
            {busy ? 'Importing…' : 'Import files'}
          </button>
        </div>
      </form>
    </Drawer>
  );
}

export function Exceptions({ issues, review }: { issues: Receipt[]; review: (r: Receipt) => void }) {
  const [filter, setFilter] = useState('Open');
  const [query, setQuery] = useState('');
  const visible = issues.filter(
    (r) =>
      (filter === 'All' || (filter === 'Reviewed') === !!r.reviewNote) &&
      [r.reason, r.shipment, r.so, r.po, r.sku]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  );
  return (
    <section className="panel">
      <div className="panel-head">
        <div className="heading-count">
          <h2>Shipment exceptions</h2>
          <span>{visible.length}</span>
        </div>
        <SearchBox value={query} onChange={setQuery} placeholder="Search exceptions" />
      </div>
      <div className="filters">
        {['Open', 'Reviewed', 'All'].map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
      </div>
      {visible.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Reason</th>
                <th>Sales order</th>
                <th>Shipment</th>
                <th>Review</th>
                <th aria-label="Inspect exception" />
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr className="link-row" key={r.id} onClick={() => review(r)}>
                  <td>
                    <button
                      className="record-id"
                      onClick={(e) => {
                        e.stopPropagation();
                        review(r);
                      }}
                    >
                      {r.reason}
                    </button>
                  </td>
                  <td>{r.so || 'Unmatched'}</td>
                  <td>{r.shipment || '—'}</td>
                  <td>
                    <Status value={r.reviewNote ? 'Reviewed' : 'Open'} />
                  </td>
                  <td className="end-icon">
                    <ChevronRight size={15} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No matching exceptions.</Empty>
      )}
    </section>
  );
}

export function ReviewPanel({
  row,
  close,
  save
}: {
  row: Receipt;
  close: () => void;
  save: (id: number, note: string) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!note.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await save(row.id, note);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Drawer
      title={row.reason}
      subtitle={(row.so || 'Unmatched order') + ' · ' + row.shipment}
      close={close}
    >
      <Status value={row.status} />
      <p className="reason">{row.detail}</p>
      <div className="facts">
        <div>
          <span>PO / line</span>
          <b>
            {row.po} / {row.poLine}
          </b>
        </div>
        <div>
          <span>Reported part</span>
          <b>{row.sku}</b>
        </div>
        <div>
          <span>Reported quantity</span>
          <b>
            {row.rawQty} {row.uom}
          </b>
        </div>
        <div>
          <span>Tracking</span>
          <b>{row.tracking || 'Unavailable'}</b>
        </div>
      </div>
      <section>
        <h3>Source file</h3>
        <p className="filename">
          <FileSpreadsheet size={16} />
          {row.fileName} · row {row.sourceRow}
        </p>
      </section>
      {row.reviewNote ? (
        <section>
          <h3>Reviewed by {row.reviewer}</h3>
          <p className="reason">{row.reviewNote}</p>
        </section>
      ) : (
        <form className="review-form" onSubmit={submit}>
          <label htmlFor="review-note">Review note</label>
          <textarea
            id="review-note"
            rows={4}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            required
          />
          <p className="fine">Record what you checked with the distributor or agency.</p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="action-row">
            <button className="primary" disabled={busy || !note.trim()}>
              {busy ? 'Saving…' : 'Mark reviewed'}
            </button>
          </div>
        </form>
      )}
    </Drawer>
  );
}
