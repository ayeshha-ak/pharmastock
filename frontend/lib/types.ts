export type Role = "owner" | "pharmacist" | "cashier" | "storekeeper";
export type Num = string | number; // the API sends money as decimal strings or numbers

export interface Company {
  id: number;
  name: string;
  slug: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  license_no: string;
  timezone: string;
  currency: string;
  near_expiry_days: number;
  dead_stock_days: number;
  cover_days: number;
  cashier_max_discount: Num;
  staff_max_discount: Num;
  fridge_min_c: Num;
  fridge_max_c: Num;
  receipt_footer: string;
  public_page_enabled: boolean;
}

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  last_login_at: string | null;
}

export interface Me {
  user: User;
  company: Company;
}

export interface Batch {
  id: number;
  batch_no: string;
  expiry: string;
  quantity: number;
  quantity_text: string;
  unit_mrp: Num;
  unit_cost: Num | null;
  supplier: string | null;
  days_to_expiry: number;
  state: "fresh" | "near" | "expired";
}

export interface Product {
  id: number;
  brand: string;
  display_name: string;
  generic: string;
  generic_id: number | null;
  caution: string;
  strength: string;
  form: string;
  manufacturer: string;
  barcode: string | null;
  rack: string;
  schedule: "otc" | "rx" | "controlled";
  cold_chain: boolean;
  unit_label: string;
  pack_label: string;
  pack_size: number;
  strip_size: number | null;
  sell_loose: boolean;
  pack_mrp: Num;
  unit_mrp: Num;
  max_discount: Num | null;
  reorder_level: number | null;
  preferred_supplier_id: number | null;
  preferred_supplier: string | null;
  is_active: boolean;
  stock: number;
  stock_text: string;
  expired_stock: number;
  nearest_expiry: string | null;
  stock_value: Num | null;
  status: "ok" | "low" | "out";
  batches: Batch[];
}

export interface Movement {
  id: number;
  kind: string;
  quantity: number;
  quantity_text: string;
  balance_after: number;
  batch_no: string | null;
  ref_type: string;
  ref_id: number | null;
  reason: string;
  user: string | null;
  created_at: string;
}

export interface Supplier {
  id: number;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  manufacturers: string;
  credit_days: number;
  lead_time_days: number;
  return_cutoff_days: number;
  notes: string;
  is_active: boolean;
  balance: Num;
  due_soon: Num;
}

export interface PurchaseLine {
  id: number;
  product_id: number;
  product: string;
  pack_label: string;
  pack_size: number;
  batch_no: string;
  expiry: string | null;
  packs: number;
  bonus_packs: number;
  pack_price: Num;
  discount_percent: Num;
  pack_mrp: Num;
  amount: Num;
  unit_cost: Num;
  unit_mrp: Num;
}

export interface Purchase {
  id: number;
  number: string;
  status: "draft" | "posted";
  supplier_id: number;
  supplier: string;
  supplier_invoice_no: string;
  invoice_date: string;
  due_date: string | null;
  extra_discount: Num;
  tax: Num;
  notes: string;
  created_at: string;
  posted_at: string | null;
  subtotal: Num;
  total: Num;
  bonus_value: Num;
  mrp_value: Num;
  margin_percent: Num;
  lines: PurchaseLine[];
}

export interface SaleLine {
  id: number;
  product_id: number;
  product: string;
  batch_no: string | null;
  expiry: string | null;
  quantity: number;
  quantity_text: string;
  unit_price: Num;
  discount: Num;
  total: Num;
  returned: number;
  needs_review: boolean;
  review_note: string;
  schedule: string;
}

export interface Sale {
  id: number;
  number: string;
  client_ref: string;
  status: "completed" | "voided";
  customer_id: number | null;
  customer: string | null;
  cashier: string | null;
  subtotal: Num;
  discount: Num;
  total: Num;
  profit: Num | null;
  payment_method: string;
  tendered: Num;
  change: Num;
  patient_name: string;
  doctor_name: string;
  prescription_ref: string;
  offline: boolean;
  sold_at: string;
  void_reason: string;
  returned_amount: Num;
  lines: SaleLine[];
}

export interface Customer {
  id: number;
  full_name: string;
  phone: string;
  email: string;
  allergies: string;
  notes: string;
  credit_limit: Num;
  balance: Num;
  last_visit: string | null;
  visits: number;
  spent: Num;
}

export interface Refill {
  id: number;
  customer_id: number;
  customer: string;
  phone: string;
  product_id: number;
  product: string;
  quantity: number;
  quantity_text: string;
  every_days: number;
  next_due: string;
  last_contacted_at: string | null;
  is_active: boolean;
  in_stock: boolean;
}

export interface ShortItem {
  id: number;
  product_id: number | null;
  name: string;
  in_catalog: boolean;
  quantity: number;
  quantity_text: string;
  customer_name: string;
  customer_phone: string;
  source: "counter" | "online";
  status: "open" | "ordered" | "arrived" | "cancelled";
  created_at: string;
  closed_at: string | null;
}

export interface RiskRow {
  batch_id: number;
  product_id: number;
  product: string;
  batch_no: string;
  expiry: string;
  quantity: number;
  quantity_text: string;
  at_risk: number;
  at_risk_text: string;
  value: Num;
  deadline: string;
  days_to_deadline: number;
  level: "expired" | "return_now" | "discount" | "watch";
  daily_sales: number;
  supplier_id: number | null;
  supplier: string | null;
  rack: string;
}

export interface Claim {
  id: number;
  number: string;
  status: "draft" | "sent" | "credited" | "rejected";
  supplier_id: number;
  supplier: string;
  value: Num;
  credited_amount: Num;
  credit_note_no: string;
  notes: string;
  created_at: string;
  sent_at: string | null;
  closed_at: string | null;
  lines: {
    id: number;
    batch_id: number;
    product: string;
    batch_no: string;
    expiry: string;
    quantity: number;
    quantity_text: string;
    value: Num;
  }[];
}

export interface CountSheet {
  id: number;
  title: string;
  status: "open" | "posted";
  created_at: string;
  posted_at: string | null;
  counted: number;
  total: number;
  lines: {
    id: number;
    batch_id: number;
    product: string;
    rack: string;
    batch_no: string;
    expiry: string;
    pack_size: number;
    unit_label: string;
    expected: number | null;
    counted: number | null;
    difference: number | null;
    difference_value: Num | null;
    reason: string;
  }[];
}
