# Billing Decisions

## Assumptions and decisions

- Used the supplied reports through October 30 and the November 2 morning cutoff for the opening balance. Dana's sheet is used for comparison only.
- Billing is based on the sales order price, matched shipment quantities and quantities already invoiced. Prices are stored in cents to avoid rounding issues.
- Duplicate files are skipped using a content hash. Overlapping shipment records are checked using the distributor, shipment ID and line details.
- If a shipment ID changes but the remaining shipment details match, it is treated as a possible duplicate. Tracking number alone is not enough to identify a shipment line.
- Conflicting shipment records are held for review. Invalid CSV files are rolled back, but individual business validation errors are recorded in Exceptions without blocking valid rows.
- Cancelled shipments remain visible for purchasing review.
- BX10 cable packs are converted to 10 individual units.
- The rev B monitor substitution is allowed only for the approved Harbor Pilots PO line. Other substitutions and unknown units require review.
- Partial invoices are allowed except for Granary, where all active lines must be shipped before generating a single invoice.
- Invoice creation runs within a SQLite transaction. Quantities are rechecked before saving to prevent duplicate billing. Repeated requests return the existing invoice, and outdated previews must be refreshed.

## Implementation

- Used the user picker as described in the FAQ, with role and rep ownership checks on the backend.
- Order and agency information is loaded from the supplied data files.
- SQLite is used for shipments, invoices and review notes.
- Invoice dates use the Arizona time zone.

## Out of scope

- Email delivery and PDF export.
- Production authentication.
- Credits, returns and manual billing overrides, since approval rules were not provided.

## Development and testing

Used copilot during implementation, testing and packaging. The initial build took approximately 25 minutes.

Tested the application from a fresh copy on Linux, including browser checks. Windows and macOS have not been tested separately.