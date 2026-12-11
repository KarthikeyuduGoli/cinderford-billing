# Data

As of Monday 2 November 2026, 08:00 Arizona time. Monday's distributor files haven't arrived yet.

| File | Columns |
|---|---|
| `static/sales-orders.csv` | so_number, agency_id, agency_po, rep, so_line, mfr_part, description, qty, unit, unit_price, line_status, line_note |
| `static/purchase-orders.csv` | po_number, distributor, po_line, so_number, so_line, distributor_part, mfr_part, qty, uom, unit_cost |
| `static/invoices-sent.csv` | invoice_no, so_number, so_line, qty, unit_price, amount, invoice_date |
| `static/agencies.json` | id, name, billing_contact, billing_notes |
| `static/users.json` | id, name, email, role |
| `shipments/*.csv` | file_date, distributor, shipment_id, ship_line, po_number, po_line, mfr_part_shipped, qty, uom, ship_date, carrier, tracking |
| `dana-sheet.csv` | so_number, agency, billable_now, note |
