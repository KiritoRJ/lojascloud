
import Dexie, { Table } from 'dexie';
import { ServiceOrder, Product, Sale, Transaction, AppSettings, User, Customer, FiscalNcmRecord, FiscalCestRecord, FiscalCfopRecord } from '../types';

export interface SyncItem {
  id?: number;
  tenantId: string;
  type: 'orders' | 'products' | 'sales' | 'transactions' | 'settings' | 'customers';
  action: 'upsert' | 'delete';
  data: any;
  timestamp: number;
}

export interface OfflineAuthCacheItem {
  username: string;
  passwordHash: string;
  salt: string;
  role: 'admin' | 'colaborador' | 'super';
  tenantId: string;
  tenantData: any;
  user: User;
  session: any;
  lastLogin: number;
}

export interface SaleReceiptRecord {
  id: string;
  tenantId: string;
  transactionId: string;
  customerPhone?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  totalAmount: number;
  saleDate: string;
  createdAt: string;
}

export class AssistenciaProDB extends Dexie {
  orders!: Table<ServiceOrder & { tenantId: string }, string>;
  products!: Table<Product & { tenantId: string }, string>;
  sales!: Table<Sale & { tenantId: string }, string>;
  transactions!: Table<Transaction & { tenantId: string }, string>;
  settings!: Table<AppSettings & { tenantId: string }, string>;
  users!: Table<User & { tenantId: string }, string>;
  customers!: Table<Customer & { tenantId: string }, string>;
  syncQueue!: Table<SyncItem, number>;
  authCache!: Table<OfflineAuthCacheItem, string>;
  fiscalNcm!: Table<FiscalNcmRecord, string>;
  fiscalCest!: Table<FiscalCestRecord, string>;
  fiscalCfop!: Table<FiscalCfopRecord, string>;
  saleReceipts!: Table<SaleReceiptRecord, string>;

  constructor() {
    super('AssistenciaPro_OfflineDB');
    this.version(1).stores({
      orders: 'id, tenantId, customerName, status, isDeleted',
      products: 'id, tenantId, name, barcode',
      sales: 'id, tenantId, productId, date, isDeleted',
      transactions: 'id, tenantId, type, date, isDeleted',
      settings: 'tenantId',
      users: 'id, tenantId, username, role',
      syncQueue: '++id, tenantId, type, action, timestamp'
    });
    this.version(2).stores({
      customers: 'id, tenantId, name, phoneNumber, isDeleted'
    });
    this.version(3).stores({
      authCache: 'username, tenantId, role, lastLogin'
    });
    this.version(4).stores({
      fiscalNcm: 'code, description',
      fiscalCest: 'code, ncm',
      fiscalCfop: 'code'
    });
    this.version(5).stores({
      saleReceipts: 'id, tenantId, transactionId, customerPhone, createdAt'
    });
  }
}

export const db = new AssistenciaProDB();
