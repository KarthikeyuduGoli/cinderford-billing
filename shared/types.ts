export type Role = 'owner' | 'accounts_receivable' | 'purchasing' | 'sales_rep';
export interface User {
  id: string;
  name: string;
  role: Role;
}
export type OrderStatus = 'Ready' | 'On hold' | 'Awaiting shipment' | 'Closed';
export type ReceiptStatus = 'Accepted' | 'Duplicate' | 'Exception';

export interface Receipt {
  id: number;
  fileName: string;
  fileDate: string;
  sourceRow: number;
  distributor: string;
  shipment: string;
  shipLine: string;
  po: string;
  poLine: string;
  sku: string;
  rawQty: string;
  uom: string;
  shipDate: string;
  carrier: string;
  tracking: string;
  so: string;
  line: number;
  units: number;
  status: ReceiptStatus;
  reason: string;
  detail: string;
  reviewNote: string;
  reviewer: string;
}
export interface InvoiceItem {
  line: number;
  sku: string;
  qty: number;
  price: number;
  amount: number;
}
export interface Invoice {
  number: string;
  so: string;
  date: string;
  issuer: string;
  items: InvoiceItem[];
  total: number;
}
export interface OrderLine {
  line: number;
  sku: string;
  description: string;
  ordered: number;
  unit: string;
  price: number;
  cancelled: boolean;
  shipped: number;
  billed: number;
  ready: number;
  note: string;
  receipts: Receipt[];
  purchaseRefs: string[];
}
export interface Order {
  so: string;
  agency: string;
  agencyPO: string;
  agencyNotes: string;
  contact: string;
  rep: string;
  status: OrderStatus;
  reason: string;
  readyCents: number;
  lines: OrderLine[];
  invoiceItems: InvoiceItem[];
  quote: string;
}
export interface Batch {
  id: number;
  name: string;
  reportDate: string;
  importedAt: string;
  actor: string;
  rows: number;
  accepted: number;
  duplicates: number;
  exceptions: number;
}
export interface Workspace {
  orders: Order[];
  invoices: Invoice[];
  batches: Batch[];
  issues: Receipt[];
  lastReport: string;
}
