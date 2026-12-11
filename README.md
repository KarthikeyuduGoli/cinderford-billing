# Cinderford Billing

A local billing desk for matching distributor shipments to sales orders and issuing invoices.

## Run locally

Install Node.js 24.12 or later in the 24.x series. This project was built with **Node.js 24.24.0**. From the folder containing `package.json`, run:

```sh
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The command installs the locked dependencies, builds the React client, loads the supplied files and starts Express. The first install needs internet access. SQLite is included with Node.

## Using the desk

- The app opens as Dana. Select an order to see its PO lines, shipment evidence and invoice history. **Review invoice** shows the exact quantities and price before you issue it.
- Use **Import shipments** to load one or more distributor CSVs. Use the column headers in the supplied shipment reports. Each import shows accepted rows, duplicates and exceptions. The **Exceptions** page records follow-up notes.
- Change the user at the bottom of the sidebar to see a rep’s orders. Priya can load files and review exceptions. Dana and Glen can also issue invoices.

The app seeds `data/static/` and `data/shipments/` on startup. Uploads, invoices and review notes persist in `.state/billing.sqlite`. Restarting preserves that history.

## Checks

After setup, `npm test` runs the reconciliation and API tests. `npm run reconcile` compares the supplied reports with Dana’s sheet in a separate, in-memory ledger. [ANSWER.md](ANSWER.md) explains the four differences.
