import express from 'express';
import type { ErrorRequestHandler, Request, RequestHandler } from 'express';
import path from 'node:path';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { InputError, loadCatalog } from './catalog.ts';
import { openLedger } from './db.ts';
import { importReport } from './imports.ts';
import { issueInvoice, workspace } from './billing.ts';
import type { Role } from '../shared/types.ts';

export const projectDir = path.resolve(import.meta.dirname, '..');
export function createApp(options: { dataDir?: string; dbFile?: string } = {}) {
  const dataDir = options.dataDir ?? path.join(projectDir, 'data');
  const dbFile = options.dbFile ?? path.join(projectDir, '.state', 'billing.sqlite');
  if (dbFile !== ':memory:') mkdirSync(path.dirname(dbFile), { recursive: true });
  const catalog = loadCatalog(dataDir);
  const db = openLedger(dbFile, catalog);
  const shipmentDir = path.join(dataDir, 'shipments');
  for (const name of readdirSync(shipmentDir)
    .filter((n) => n.toLowerCase().endsWith('.csv'))
    .sort()) {
    importReport(
      db,
      catalog,
      name,
      readFileSync(path.join(shipmentDir, name), 'utf8'),
      'Opening import'
    );
  }

  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', express.json({ limit: '3mb' }));
  const actor = (req: Request) => {
    const user = catalog.users.find((u) => u.id === req.get('X-User-Id'));
    if (!user) throw new InputError(401, 'Select a valid user.');
    return user;
  };
  const allow =
    (...roles: Role[]): RequestHandler =>
    (req, _res, next) => {
      if (!roles.includes(actor(req).role))
        throw new InputError(403, 'This role cannot change shipment records.');
      next();
    };
  app.get('/api/users', (_req, res) => res.json(catalog.users));
  app.get('/api/workspace', (req, res) => res.json(workspace(db, catalog, actor(req))));
  app.post('/api/imports', allow('owner', 'accounts_receivable', 'purchasing'), (req, res) => {
    const { name, csv } = req.body ?? {};
    if (typeof name !== 'string' || typeof csv !== 'string')
      throw new InputError(400, 'Choose a shipment CSV file.');
    const result = importReport(db, catalog, name, csv, actor(req).name);
    res.status(result.reused ? 200 : 201).json(result);
  });
  app.post('/api/orders/:so/invoices', (req, res) => {
    const { quote, requestKey } = req.body ?? {};
    const result = issueInvoice(
      db,
      catalog,
      actor(req),
      req.params.so,
      String(quote ?? ''),
      String(requestKey ?? '')
    );
    res.status(result.reused ? 200 : 201).json(result);
  });
  app.patch('/api/exceptions/:id', allow('owner', 'accounts_receivable', 'purchasing'), (req, res) => {
    const note = req.body?.note;
    if (typeof note !== 'string' || !note.trim() || note.trim().length > 500)
      throw new InputError(400, 'Enter a review note of 1 to 500 characters.');
    const updated = db
      .prepare(
        "UPDATE receipts SET reviewNote=?, reviewer=? WHERE id=? AND status<>'Accepted' AND reviewNote=''"
      )
      .run(note.trim(), actor(req).name, req.params.id);
    if (!updated.changes) {
      const exists = db
        .prepare("SELECT id FROM receipts WHERE id=? AND status<>'Accepted'")
        .get(req.params.id);
      if (!exists) throw new InputError(404, 'Exception not found.');
      throw new InputError(409, 'This exception has already been reviewed.');
    }
    res.json({ saved: true });
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
  app.use(express.static(path.join(projectDir, 'dist')));
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    const status =
      error instanceof InputError
        ? error.status
        : error.status === 413
          ? 413
          : error.type === 'entity.parse.failed'
            ? 400
            : 500;
    if (status === 500) console.error(error);
    res.status(status).json({
      error:
        error instanceof InputError
          ? error.message
          : status === 413
            ? 'File is too large.'
            : status === 400
              ? 'Invalid JSON.'
              : 'Could not complete the request.'
    });
  };
  app.use(errors);
  return { app, db, catalog };
}
