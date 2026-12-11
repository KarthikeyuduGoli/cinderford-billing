# Billing decisions

The opening balance uses the supplied reports through October 30 and the November 2 morning cut-off in the data notes. Dana’s sheet is a comparison file. Billing starts from the sales order, follows each distributor PO line and deducts the quantities already invoiced.

| Decision | How the desk handles it |
|---|---|
| Shipped quantities | Use sales-order prices in integer cents. For each active line, bill up to the lower of matched units and ordered units, less previously invoiced units. Keep a cancelled shipment visible for purchasing. |
| Repeated deliveries | Ignore an identical file by content hash, even when renamed. For overlapping files, match distributor, shipment ID and line. If the ID changes, a match on PO line, part, units, quantity, ship date, carrier and tracking is strong enough to flag a probable resend. The first delivery counts once. Tracking alone cannot identify a line. Without tracking, use the distributor’s shipment-line ID. |
| Conflicting records | Two different versions of the same shipment-line ID suspend that receipt. A corrected report can supply a new shipment ID. A malformed CSV rolls back the whole file. A bad business row appears in Exceptions while valid rows load. Record a review note to document the follow-up. |
| Boxes and substitute parts | Convert the BX10 cable pack to ten each. Accept the rev B monitor only for the approved Harbor Pilots PO line and use its shipped part number on the invoice. Other unmapped units or substitute parts go to purchasing. |
| Partial invoices | Allow them unless the agency says otherwise. Granary requires every active line to ship and one invoice per order. |
| Double-clicks and retries | Issue one invoice per order preview. Within one SQLite write transaction, recompute the lines, compare the preview’s receipt IDs and billed quantities, and write the invoice. A repeated request key returns the original invoice. A different request with stale quantities requires a fresh preview. |

## Scope

The user picker follows the FAQ. The API enforces role and rep ownership for the selected identity. Static order and agency data come from the original files. SQLite stores shipment rows, review notes and both historical and newly issued invoices. New invoices use the current Arizona date.

I left out email delivery, PDF export and production sign-in because the requested workflow finishes at recording an invoice locally. Credits, returns and discretionary overrides need an approval process that the supplied material does not define. A reviewer can document a discrepancy and purchasing can obtain corrected source data.

The original build took about 25 minutes with Codex, including testing and packaging. The fresh-copy and browser checks ran on Linux. Native Windows and macOS runs remain unverified.
