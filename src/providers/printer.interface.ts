export interface PrinterInfo {
  name: string;
  port: string;
  driver: string;
  status: string;
  isDefault: boolean;
}

export interface ReceiptPrintPayload {
  printerName: string;
  cut?: boolean;
  isHold?: boolean;
  companyProfile?: {
    company_name?: string;
    outlet_name?: string;
    company_address?: string;
    company_phone_code?: string;
    company_email?: string;
  };
  invoiceNo?: string;
  date?: string;
  cashier?: string;
  waiter?: string;
  customer?: string;
  items: Array<{
    name: string;
    price: number;
    qty: string | number;
    total: number;
  }>;
  subtotal: number;
  discount: number;
  tax: number;
  serviceCharge?: number;
  total: number;
  payments?: Array<{
    name: string;
    amount: number;
  }>;
  change?: number;
}

export interface KotPrintPayload {
  printerName: string;
  cut?: boolean;
  stationLabel: string;
  orderNumber: string;
  table: string;
  waiter: string;
  time: string;
  items: Array<{
    name: string;
    qty: string;
    mainProductName?: string;
    preferences?: string[];
    modifier?: string;
  }>;
}

export interface IPrinterProvider {
  listPrinters(): Promise<PrinterInfo[]>;
  printRaw(printerName: string, data: Buffer): Promise<void>;
  printReceipt(payload: ReceiptPrintPayload): Promise<void>;
  printKot(payload: KotPrintPayload): Promise<void>;
  testPrint(printerName: string): Promise<void>;
}
