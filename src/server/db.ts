import fs from 'fs';
import path from 'path';

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'accountant' | 'client';
  companyId: string;
  avatarUrl?: string;
  createdAt: string;
  status: 'active' | 'pending';
  invitationToken?: string;
  invitedAt?: string;
}

export interface Company {
  id: string;
  name: string;
  cnpj: string;
  fantasyName: string;
  contactEmail: string;
  phone: string;
  accountingSystem: 'keevo' | 'ng_keevo' | 'dominio' | 'questor' | 'fortes' | 'alterdata' | 'totvs' | 'sci' | 'outro';
  chartOfAccounts?: {
    assetDefaultAccount: string;
    depreciationExpenseAccount: string;
    accumulatedDepreciationAccount: string;
  };
  adminEmail?: string;
  adminName?: string;
  createdByUserId?: string;
  createdByEmail?: string;
  createdByName?: string;
  createdAt: string;
}

export interface Asset {
  id: string;
  companyId: string;
  tagNumber: string; // Plaqueta patrimonial (ex: AT-00101)
  description: string;
  category: 'edificacoes' | 'maquinas' | 'veiculos' | 'moveis' | 'ti' | 'software' | 'ferramentas' | 'instalacoes' | 'outro';
  categoryLabel: string;
  acquisitionDate: string; // YYYY-MM-DD
  depreciationStartDate: string; // YYYY-MM-DD
  acquisitionValue: number; // R$
  residualValue: number; // R$
  depreciableValue: number; // acquisitionValue - residualValue
  annualRate: number; // e.g. 20 (for 20% a.a.)
  usefulLifeMonths: number; // e.g. 60 (for 5 years)
  monthlyRate: number; // annualRate / 12
  costCenter: string;
  location: string;
  supplier: string;
  invoiceNumber: string;
  debitAccount: string; // Despesa de Depreciação
  creditAccount: string; // Depreciação Acumulada
  assetAccount: string; // Conta do Ativo Imobilizado
  status: 'ativo' | 'baixado' | 'totalmente_depreciado' | 'em_manutencao';
  initialAccumulatedDepreciation?: number;
  initialAccumulatedDepreciationDate?: string;
  assetGroup?: string;
  assetClass?: string;
  postToTrialBalance?: boolean;
  disposalDate?: string;
  disposalReason?: string;
  salePrice?: number;
  gainOrLoss?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BankTransaction {
  id: string;
  date: string; // YYYY-MM-DD
  type: 'DEBIT' | 'CREDIT';
  amount: number;
  memo: string;
  fitid: string;
  category?: string;
  checkNumber?: string;
}

export interface ConvertedStatement {
  id: string;
  companyId: string;
  uploadedAt: string;
  originalFileName: string;
  bankName: string;
  bankCode: string;
  agency: string;
  accountNumber: string;
  accountType: 'CHECKING' | 'SAVINGS' | 'BUSINESS';
  startDate: string;
  endDate: string;
  openingBalance: number;
  closingBalance: number;
  totalDebits: number;
  totalCredits: number;
  transactionsCount: number;
  transactions: BankTransaction[];
  ofxContent: string;
  fileBase64?: string;
  fileMimeType?: string;
  hasOriginalFile?: boolean;
  totalPages?: number;
  pagesProcessed?: number;
  sourceDocId?: string;
}

export interface FeeContract {
  id: string;
  companyId: string;
  companyName: string;
  cnpj: string;
  monthlyFee: number;
  dueDay: number;
  status: 'active' | 'suspended' | 'cancelled';
  services: string[];
  contactEmail?: string;
  notes?: string;
  lastPaymentStatus: 'pago' | 'em_aberto' | 'atrasado';
  lastPaymentMonth: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeePaymentRecord {
  id: string;
  contractId: string;
  companyId: string;
  competenceMonth: string;
  amount: number;
  paidAt: string;
  paymentMethod: 'pix' | 'boleto' | 'transferencia' | 'cartao';
  notes?: string;
}

export interface ChartAccount {
  id: string;
  companyId: string;
  code: string; // e.g. "1.1.1.02.0001"
  name: string; // e.g. "Banco Itaú c/c"
  type: 'analitica' | 'sintetica';
  nature: 'devedora' | 'credora';
  group: 'ativo' | 'passivo' | 'patrimonio' | 'receita' | 'despesa';
  categoryTag?: 'banco' | 'imobilizado' | 'depreciacao_acumulada' | 'despesa_depreciacao' | 'outro';
  syntheticParentCode?: string;
  level: number;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export type DocumentCategory =
  | 'extrato'
  | 'nota_fiscal'
  | 'guia_imposto'
  | 'comprovante'
  | 'folha_contrato'
  | 'outro';

export type DocumentStatus = 'pendente' | 'em_analise' | 'contabilizado' | 'concluido';

export interface CompanyDocument {
  id: string;
  companyId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  category: DocumentCategory;
  status: DocumentStatus;
  competenceMonth: string; // YYYY-MM
  documentDate?: string;
  issuerOrBank?: string;
  documentNumber?: string;
  amount?: number;
  detectedCnpj?: string;
  summary?: string;
  aiClassified: boolean;
  confidence?: number;
  notes?: string;
  uploadedBy?: string;
  uploadedAt: string;
  updatedAt: string;
  fileBase64?: string;
  hasOriginalFile?: boolean;
  ofxStatus?: 'idle' | 'queued' | 'processing' | 'done' | 'error';
  ofxStatementId?: string;
  ofxError?: string;
  sourceGroupLabel?: string;
}

export interface SystemData {
  users: User[];
  companies: Company[];
  assets: Asset[];
  statements: ConvertedStatement[];
  fees: FeeContract[];
  payments: FeePaymentRecord[];
  accounts: ChartAccount[];
  documents: CompanyDocument[];
  deletedDocumentIds?: string[];
  deletedAssetIds?: string[];
  emailSettings?: any;
  inboxSettings?: any;
}

const isVercel = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = isVercel ? path.resolve('/tmp', 'contsuite_data') : path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

// Initial seed data with Rodrigo Bento as the master administrator (Clean production baseline)
const INITIAL_DATA: SystemData = {
  users: [
    {
      id: 'usr-admin-1',
      name: 'Rodrigo Bento',
      email: 'rodrigobento1979@gmail.com',
      role: 'admin',
      companyId: 'comp-master',
      createdAt: '2026-01-01T08:00:00.000Z',
      status: 'active',
    }
  ],
  companies: [
    {
      id: 'comp-master',
      name: 'Bento & Associados Consultoria Contábil',
      cnpj: '12.345.678/0001-90',
      fantasyName: 'Bento Contabilidade',
      contactEmail: 'rodrigobento1979@gmail.com',
      phone: '(11) 98765-4321',
      accountingSystem: 'dominio',
      chartOfAccounts: {
        assetDefaultAccount: '1.2.3.01.0001',
        depreciationExpenseAccount: '3.1.2.04.0010',
        accumulatedDepreciationAccount: '1.2.3.09.0001',
      },
      createdAt: '2026-01-01T08:00:00.000Z',
    }
  ],
  assets: [
    {
      id: 'ast-avr-01',
      companyId: 'comp-avr-01',
      tagNumber: 'PAT-001',
      description: 'Escavadeira Hidráulica Hyundai R220LC',
      category: 'maquinas',
      categoryLabel: 'Máquinas, Motores e Equipamentos Industriais',
      acquisitionDate: '2024-01-01',
      depreciationStartDate: '2024-01-01',
      acquisitionValue: 400000,
      residualValue: 0,
      depreciableValue: 400000,
      annualRate: 10,
      usefulLifeMonths: 120,
      monthlyRate: 0.8333,
      costCenter: 'Operacional / Produção',
      location: 'Unidade Fabril SP',
      supplier: 'Hyundai Heavy Industries do Brasil',
      invoiceNumber: '12984',
      debitAccount: '3.1.2.04.0010',
      creditAccount: '1.2.3.09.0002',
      assetAccount: '1.2.3.01.0003',
      status: 'ativo',
      initialAccumulatedDepreciation: 110000,
      initialAccumulatedDepreciationDate: '2026-09-30',
      assetGroup: 'Máquinas Industriais',
      assetClass: 'Pesados',
      postToTrialBalance: true,
      createdAt: '2026-01-01T08:00:00.000Z',
      updatedAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'ast-avr-02',
      companyId: 'comp-avr-01',
      tagNumber: 'PAT-002',
      description: 'Caminhão Trator Volvo FH 540 6x4',
      category: 'veiculos',
      categoryLabel: 'Veículos, Frotas e Caminhões',
      acquisitionDate: '2023-06-15',
      depreciationStartDate: '2023-06-15',
      acquisitionValue: 850000,
      residualValue: 50000,
      depreciableValue: 800000,
      annualRate: 20,
      usefulLifeMonths: 60,
      monthlyRate: 1.6667,
      costCenter: 'Logística & Transporte',
      location: 'Frota Matriz',
      supplier: 'Volvo do Brasil Veículos Ltda',
      invoiceNumber: '44521',
      debitAccount: '3.1.2.04.0010',
      creditAccount: '1.2.3.09.0004',
      assetAccount: '1.2.3.01.0005',
      status: 'ativo',
      initialAccumulatedDepreciation: 320000,
      initialAccumulatedDepreciationDate: '2026-09-30',
      assetGroup: 'Frotas de Veículos',
      assetClass: 'Pesados',
      postToTrialBalance: true,
      createdAt: '2026-01-01T08:00:00.000Z',
      updatedAt: '2026-01-01T08:00:00.000Z',
    }
  ],
  statements: [],
  fees: [],
  payments: [],
  documents: [],
  deletedDocumentIds: [],
  deletedAssetIds: [],
  accounts: [
    { id: 'acc-1', companyId: 'comp-master', code: '1.1.1.02.0001', name: 'Banco Itaú Unibanco S/A c/c', type: 'analitica', nature: 'devedora', group: 'ativo', categoryTag: 'banco', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-2', companyId: 'comp-master', code: '1.1.1.02.0002', name: 'Banco Bradesco S/A c/c', type: 'analitica', nature: 'devedora', group: 'ativo', categoryTag: 'banco', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-3', companyId: 'comp-master', code: '1.2.3.01.0001', name: 'Edificações e Construções', type: 'analitica', nature: 'devedora', group: 'ativo', categoryTag: 'imobilizado', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-4', companyId: 'comp-master', code: '1.2.3.01.0002', name: 'Máquinas e Equipamentos Industriais', type: 'analitica', nature: 'devedora', group: 'ativo', categoryTag: 'imobilizado', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-5', companyId: 'comp-master', code: '1.2.3.01.0003', name: 'Móveis e Utensílios de Escritório', type: 'analitica', nature: 'devedora', group: 'ativo', categoryTag: 'imobilizado', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-6', companyId: 'comp-master', code: '1.2.3.01.0004', name: 'Veículos e Automóveis', type: 'analitica', nature: 'devedora', group: 'ativo', categoryTag: 'imobilizado', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-7', companyId: 'comp-master', code: '1.2.3.01.0005', name: 'Equipamentos de Informática (TI)', type: 'analitica', nature: 'devedora', group: 'ativo', categoryTag: 'imobilizado', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-8', companyId: 'comp-master', code: '1.2.3.09.0001', name: '(-) Depreciação Acumulada - Edificações', type: 'analitica', nature: 'credora', group: 'ativo', categoryTag: 'depreciacao_acumulada', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-9', companyId: 'comp-master', code: '1.2.3.09.0002', name: '(-) Depreciação Acumulada - Máquinas', type: 'analitica', nature: 'credora', group: 'ativo', categoryTag: 'depreciacao_acumulada', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-10', companyId: 'comp-master', code: '1.2.3.09.0003', name: '(-) Depreciação Acumulada - Móveis', type: 'analitica', nature: 'credora', group: 'ativo', categoryTag: 'depreciacao_acumulada', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-11', companyId: 'comp-master', code: '1.2.3.09.0004', name: '(-) Depreciação Acumulada - Veículos', type: 'analitica', nature: 'credora', group: 'ativo', categoryTag: 'depreciacao_acumulada', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-12', companyId: 'comp-master', code: '1.2.3.09.0005', name: '(-) Depreciação Acumulada - TI', type: 'analitica', nature: 'credora', group: 'ativo', categoryTag: 'depreciacao_acumulada', level: 5, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-13', companyId: 'comp-master', code: '3.1.2.04.0010', name: 'Despesas com Depreciação e Amortização', type: 'analitica', nature: 'devedora', group: 'despesa', categoryTag: 'despesa_depreciacao', level: 4, createdAt: '2026-01-01T08:00:00.000Z' },
    { id: 'acc-14', companyId: 'comp-master', code: '3.1.3.01.0001', name: 'Despesas Financeiras e Tarifas Bancárias', type: 'analitica', nature: 'devedora', group: 'despesa', categoryTag: 'outro', level: 4, createdAt: '2026-01-01T08:00:00.000Z' }
  ]
};

// In-memory cache + file sync
let memoryDb: SystemData = INITIAL_DATA;

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
      const bundledPath = path.resolve(process.cwd(), 'data', 'db.json');
      if (fs.existsSync(bundledPath)) {
        try {
          fs.copyFileSync(bundledPath, DB_FILE);
          return;
        } catch {}
      }
      fs.writeFileSync(DB_FILE, JSON.stringify(INITIAL_DATA, null, 2), 'utf-8');
    }
  } catch (err) {
    console.warn('Could not ensure data directory:', err);
  }
}

function isSscontCompanyRecord(c?: Partial<Company>): boolean {
  if (!c) return false;
  if (c.id === 'comp-mwnyagyf') return true;
  const text = `${c.name || ''} ${c.fantasyName || ''} ${c.createdByName || ''}`.toLowerCase();
  const email = `${c.contactEmail || ''} ${c.createdByEmail || ''}`.toLowerCase();
  return text.includes('sscont') || email.includes('secsscont@gmail.com');
}

function isSscontDocumentRecord(d?: Partial<CompanyDocument>): boolean {
  if (!d) return false;
  if (d.companyId === 'comp-mwnyagyf') return true;
  const text = `${d.issuerOrBank || ''} ${d.summary || ''} ${d.uploadedBy || ''}`.toLowerCase();
  return text.includes('sscont');
}

export function repairOrphanDocumentsInMemory(db: SystemData): boolean {
  if (!Array.isArray(db.documents) || !Array.isArray(db.companies)) return false;
  const companies = db.companies;
  const users = Array.isArray(db.users) ? db.users : [];
  const delSet = new Set(db.deletedDocumentIds || []);
  const compById = new Map<string, Company>();
  companies.forEach((c) => {
    if (c?.id) compById.set(c.id, c);
  });

  let mutated = false;

  for (const doc of db.documents) {
    if (!doc || !doc.id || delSet.has(doc.id)) continue;
    if (doc.companyId && doc.companyId !== 'comp-fallback' && compById.has(doc.companyId)) {
      continue;
    }

    let resolvedCompanyId: string | undefined;

    // 1. Match by detected CNPJ
    const docCnpjDigits = (doc.detectedCnpj || '').replace(/\D/g, '');
    if (docCnpjDigits.length === 14) {
      const byCnpj = companies.find(
        (c) => c.id !== 'comp-master' && (c.cnpj || '').replace(/\D/g, '') === docCnpjDigits
      ) || companies.find((c) => (c.cnpj || '').replace(/\D/g, '') === docCnpjDigits);
      if (byCnpj) resolvedCompanyId = byCnpj.id;
    }

    // 2. Match by uploadedBy matching user name or email
    if (!resolvedCompanyId && doc.uploadedBy) {
      const normUp = doc.uploadedBy.toLowerCase().trim();
      const matchedUser = users.find(
        (u) =>
          u.email?.toLowerCase().trim() === normUp ||
          u.name?.toLowerCase().trim() === normUp ||
          (normUp.length >= 4 && u.name?.toLowerCase().includes(normUp))
      );
      if (matchedUser?.companyId && compById.has(matchedUser.companyId)) {
        resolvedCompanyId = matchedUser.companyId;
      }
    }

    // 3. Match by issuerOrBank / summary against companies
    if (!resolvedCompanyId) {
      const haystack = `${doc.issuerOrBank || ''} ${doc.summary || ''}`.toLowerCase();
      if (haystack.trim()) {
        const matchedComp = companies.find((c) => {
          if (c.id === 'comp-master') return false;
          const fn = (c.fantasyName || '').toLowerCase().trim();
          const nm = (c.name || '').toLowerCase().trim();
          const cn = (c.createdByName || '').toLowerCase().trim();
          return (
            (fn.length >= 3 && haystack.includes(fn)) ||
            (nm.length >= 4 && haystack.includes(nm)) ||
            (cn.length >= 4 && haystack.includes(cn))
          );
        });
        if (matchedComp) resolvedCompanyId = matchedComp.id;
      }
    }

    // 4. SSCONT-specific fallback (prefer synced SSCONT company, else comp-avr-01)
    if (!resolvedCompanyId && isSscontDocumentRecord(doc)) {
      const sscontComp =
        companies.find((c) => c.id !== 'comp-master' && c.id !== 'comp-avr-01' && isSscontCompanyRecord(c)) ||
        compById.get('comp-avr-01');
      if (sscontComp) resolvedCompanyId = sscontComp.id;
    }

    if (resolvedCompanyId && resolvedCompanyId !== doc.companyId) {
      doc.companyId = resolvedCompanyId;
      mutated = true;
    }
  }

  // Mirror SSCONT scanned documents into any synced Firestore SSCONT company (e.g., SSCONT folder in Explorer)
  const sscontTargetCompanies = companies.filter(
    (c) => c.id && c.id !== 'comp-master' && c.id !== 'comp-avr-01' && isSscontCompanyRecord(c)
  );
  if (sscontTargetCompanies.length > 0) {
    const baseSscontDocs = db.documents.filter(
      (d) =>
        d &&
        d.id &&
        !d.id.includes('__') &&
        !delSet.has(d.id) &&
        isSscontDocumentRecord(d) &&
        compById.has(d.companyId)
    );

    for (const targetComp of sscontTargetCompanies) {
      const existingInTarget = db.documents.filter((d) => d.companyId === targetComp.id);
      for (const src of baseSscontDocs) {
        if (src.companyId === targetComp.id) continue;
        const mirroredId = `${src.id}__${targetComp.id}`;
        if (delSet.has(mirroredId)) continue;
        const alreadyPresent = existingInTarget.some(
          (ex) =>
            ex.id === mirroredId ||
            ex.id === src.id ||
            (ex.fileName === src.fileName && ex.uploadedAt === src.uploadedAt && ex.fileSize === src.fileSize)
        );
        if (!alreadyPresent) {
          db.documents.push({
            ...src,
            id: mirroredId,
            companyId: targetComp.id,
            hasOriginalFile: Boolean(src.fileBase64 || src.hasOriginalFile),
          });
          mutated = true;
        }
      }
    }
  }

  return mutated;
}

export function loadDb(): SystemData {
  try {
    ensureDataDir();
    if (fs.existsSync(DB_FILE)) {
      const content = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(content);
      // Merge with initial in case some keys were added
      const loaded: SystemData = {
        users: parsed.users || INITIAL_DATA.users,
        companies: parsed.companies || INITIAL_DATA.companies,
        assets: parsed.assets || INITIAL_DATA.assets,
        statements: parsed.statements || INITIAL_DATA.statements,
        fees: parsed.fees || INITIAL_DATA.fees,
        payments: parsed.payments || INITIAL_DATA.payments,
        accounts: parsed.accounts || INITIAL_DATA.accounts,
        documents: parsed.documents || INITIAL_DATA.documents,
        deletedDocumentIds: Array.isArray(parsed.deletedDocumentIds) ? parsed.deletedDocumentIds : [],
        deletedAssetIds: Array.isArray(parsed.deletedAssetIds) ? parsed.deletedAssetIds : [],
        emailSettings: parsed.emailSettings,
        inboxSettings: parsed.inboxSettings,
      };
      const repaired = repairOrphanDocumentsInMemory(loaded);
      memoryDb = loaded;
      if (repaired) {
        saveDb(loaded);
      }
      return memoryDb;
    }
  } catch (err) {
    console.warn('Failed reading db.json, using memory cache:', err);
  }
  return memoryDb;
}

export function saveDb(data: SystemData): void {
  memoryDb = data;
  try {
    ensureDataDir();
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Failed writing db.json, state preserved in memory:', err);
  }
}

// Helper methods
export function getCompanies() {
  return loadDb().companies;
}

export function getCompanyById(id: string) {
  return loadDb().companies.find(c => c.id === id);
}

export function createCompany(company: Omit<Company, 'id' | 'createdAt'>) {
  const db = loadDb();
  const newCompany: Company = {
    ...company,
    contactEmail: company.contactEmail ? company.contactEmail.toLowerCase().trim() : '',
    createdByEmail: company.createdByEmail ? company.createdByEmail.toLowerCase().trim() : undefined,
    adminEmail: company.adminEmail || 'rodrigobento1979@gmail.com',
    adminName: company.adminName || 'Rodrigo Bento',
    id: 'comp-' + Date.now().toString(36),
    createdAt: new Date().toISOString(),
  };
  db.companies.push(newCompany);
  saveDb(db);
  return newCompany;
}

export function updateCompany(id: string, updates: Partial<Company>) {
  const db = loadDb();
  const idx = db.companies.findIndex(c => c.id === id);
  if (idx !== -1) {
    const normalizedUpdates: Partial<Company> = { ...updates };
    if (typeof normalizedUpdates.contactEmail === 'string') {
      normalizedUpdates.contactEmail = normalizedUpdates.contactEmail.toLowerCase().trim();
    }
    if (typeof normalizedUpdates.createdByEmail === 'string') {
      normalizedUpdates.createdByEmail = normalizedUpdates.createdByEmail.toLowerCase().trim();
    }
    db.companies[idx] = {
      ...db.companies[idx],
      ...normalizedUpdates,
      id: db.companies[idx].id,
      createdAt: db.companies[idx].createdAt,
    };
    saveDb(db);
    return db.companies[idx];
  }
  return null;
}

export function upsertCompany(company: Partial<Company> & { id: string }) {
  const db = loadDb();
  const normContact = company.contactEmail ? company.contactEmail.toLowerCase().trim() : undefined;
  const normCreatedBy = company.createdByEmail ? company.createdByEmail.toLowerCase().trim() : undefined;
  const idx = db.companies.findIndex(c => c.id === company.id);
  if (idx !== -1) {
    const existing = db.companies[idx];
    db.companies[idx] = {
      ...existing,
      ...company,
      contactEmail: normContact ?? existing.contactEmail,
      createdByEmail: normCreatedBy ?? existing.createdByEmail,
      id: existing.id,
      createdAt: existing.createdAt,
    };
    repairOrphanDocumentsInMemory(db);
    saveDb(db);
    return db.companies[idx];
  }
  const created: Company = {
    id: company.id,
    name: company.name || company.fantasyName || 'Empresa Cadastrada',
    cnpj: company.cnpj || '00.000.000/0001-00',
    fantasyName: company.fantasyName || company.name || 'Empresa',
    contactEmail: normContact || '',
    phone: company.phone || '',
    accountingSystem: company.accountingSystem || 'dominio',
    chartOfAccounts: company.chartOfAccounts || {
      assetDefaultAccount: '1.2.3.01.0001',
      depreciationExpenseAccount: '3.1.2.04.0010',
      accumulatedDepreciationAccount: '1.2.3.09.0001',
    },
    adminEmail: company.adminEmail || 'rodrigobento1979@gmail.com',
    adminName: company.adminName || 'Rodrigo Bento',
    createdByUserId: company.createdByUserId,
    createdByEmail: normCreatedBy,
    createdByName: company.createdByName,
    createdAt: company.createdAt || new Date().toISOString(),
  };
  db.companies.push(created);
  repairOrphanDocumentsInMemory(db);
  saveDb(db);
  return created;
}

export function getUsers() {
  return loadDb().users;
}

export function getUserById(id: string) {
  return loadDb().users.find(u => u.id === id);
}

export function getUserByEmail(email: string) {
  const norm = email.toLowerCase().trim();
  return loadDb().users.find(u => u.email.toLowerCase().trim() === norm);
}

export function createUser(user: Omit<User, 'id' | 'createdAt'>) {
  const db = loadDb();
  const newUser: User = {
    ...user,
    email: user.email.toLowerCase().trim(),
    id: 'usr-' + Date.now().toString(36),
    createdAt: new Date().toISOString(),
  };
  db.users.push(newUser);
  saveDb(db);
  return newUser;
}

export function updateUser(id: string, updates: Partial<User>) {
  const db = loadDb();
  const idx = db.users.findIndex(u => u.id === id);
  if (idx !== -1) {
    const normalizedUpdates: Partial<User> = { ...updates };
    if (typeof normalizedUpdates.email === 'string') {
      normalizedUpdates.email = normalizedUpdates.email.toLowerCase().trim();
    }
    db.users[idx] = { ...db.users[idx], ...normalizedUpdates };
    saveDb(db);
    return db.users[idx];
  }
  return null;
}

export function upsertUser(user: Partial<User> & { email: string }) {
  const db = loadDb();
  const normEmail = user.email.toLowerCase().trim();
  const isMasterEmail =
    normEmail === 'rodrigobento1979@gmail.com' || normEmail === 'contsuitesistemas@gmail.com';
  const idx = db.users.findIndex(
    u => (user.id && u.id === user.id) || u.email.toLowerCase().trim() === normEmail
  );
  if (idx !== -1) {
    const existing = db.users[idx];
    const incomingCompId =
      !isMasterEmail && user.companyId === 'comp-master' ? '' : user.companyId;
    const resolvedCompanyId =
      incomingCompId && incomingCompId.trim()
        ? incomingCompId.trim()
        : existing.companyId || '';
    db.users[idx] = {
      ...existing,
      ...user,
      id: existing.id,
      email: normEmail,
      name: user.name || existing.name,
      role: isMasterEmail ? 'admin' : user.role || existing.role || 'client',
      companyId: resolvedCompanyId,
      status: user.status || existing.status || 'active',
      createdAt: existing.createdAt,
    };
    repairOrphanDocumentsInMemory(db);
    saveDb(db);
    return db.users[idx];
  }
  const incomingCompId =
    !isMasterEmail && user.companyId === 'comp-master' ? '' : user.companyId || '';
  const created: User = {
    id: user.id || 'usr-' + Date.now().toString(36),
    name: user.name || normEmail.split('@')[0],
    email: normEmail,
    role: isMasterEmail ? 'admin' : user.role || 'client',
    companyId: isMasterEmail ? incomingCompId || 'comp-master' : incomingCompId,
    avatarUrl: user.avatarUrl,
    createdAt: user.createdAt || new Date().toISOString(),
    status: user.status || 'active',
    invitationToken: user.invitationToken,
    invitedAt: user.invitedAt,
  };
  db.users.push(created);
  repairOrphanDocumentsInMemory(db);
  saveDb(db);
  return created;
}

export function deleteUser(id: string) {
  const db = loadDb();
  const lower = id.toLowerCase().trim();
  const idx = db.users.findIndex(u => 
    u.id === id || 
    u.email.toLowerCase().trim() === lower || 
    (u.invitationToken && u.invitationToken === id)
  );
  if (idx !== -1) {
    const deleted = db.users.splice(idx, 1)[0];
    saveDb(db);
    return deleted;
  }
  return null;
}

export function getDeletedAssetIds(): string[] {
  const db = loadDb();
  return Array.isArray(db.deletedAssetIds) ? db.deletedAssetIds : [];
}

export function getAssets(companyId?: string) {
  const db = loadDb();
  const delSet = new Set(db.deletedAssetIds || []);
  const activeAssets = (db.assets || []).filter(a => a && !delSet.has(a.id));
  if (companyId && companyId !== 'all') {
    return activeAssets.filter(a => a.companyId === companyId);
  }
  return activeAssets;
}

export function getAssetById(id: string) {
  const db = loadDb();
  if ((db.deletedAssetIds || []).includes(id)) return undefined;
  return (db.assets || []).find(a => a.id === id);
}

export function createAsset(asset: Omit<Asset, 'id' | 'createdAt' | 'updatedAt' | 'depreciableValue' | 'monthlyRate'> & { id?: string }) {
  const db = loadDb();
  const depreciableValue = Math.max(0, Number(asset.acquisitionValue || 0) - Number(asset.residualValue || 0));
  const monthlyRate = Number(asset.annualRate || 0) / 12;
  const now = new Date().toISOString();
  const validId =
    asset.id && /^[a-zA-Z0-9_-]{3,128}$/.test(asset.id)
      ? asset.id
      : 'ast-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 10000);

  if (Array.isArray(db.deletedAssetIds) && db.deletedAssetIds.includes(validId)) {
    db.deletedAssetIds = db.deletedAssetIds.filter(d => d !== validId);
  }

  const newAsset: Asset = {
    ...asset,
    id: validId,
    depreciableValue,
    monthlyRate,
    createdAt: now,
    updatedAt: now,
  };
  db.assets.push(newAsset);
  saveDb(db);
  return newAsset;
}

export function updateAsset(id: string, updates: Partial<Asset>) {
  const db = loadDb();
  const idx = db.assets.findIndex(a => a.id === id);
  if (idx !== -1) {
    const current = db.assets[idx];
    const acquisitionValue = updates.acquisitionValue !== undefined ? updates.acquisitionValue : current.acquisitionValue;
    const residualValue = updates.residualValue !== undefined ? updates.residualValue : current.residualValue;
    const annualRate = updates.annualRate !== undefined ? updates.annualRate : current.annualRate;
    
    const depreciableValue = Math.max(0, acquisitionValue - (residualValue || 0));
    const monthlyRate = (annualRate || 0) / 12;
    
    db.assets[idx] = {
      ...current,
      ...updates,
      depreciableValue,
      monthlyRate,
      updatedAt: new Date().toISOString(),
    };
    saveDb(db);
    return db.assets[idx];
  }
  return null;
}

export function deleteAsset(id: string): { removed: boolean; tombstoned: boolean } {
  const db = loadDb();
  if (!db.assets) db.assets = [];
  if (!db.deletedAssetIds) db.deletedAssetIds = [];

  const initialLen = db.assets.length;
  db.assets = db.assets.filter(a => a.id !== id);
  const removed = db.assets.length !== initialLen;

  const alreadyTombstoned = db.deletedAssetIds.includes(id);
  if (id && !alreadyTombstoned) {
    db.deletedAssetIds = [id, ...db.deletedAssetIds].slice(0, 1000);
  }

  if (removed || !alreadyTombstoned) {
    saveDb(db);
  }
  return { removed, tombstoned: Boolean(id) };
}

export function createBulkAssets(
  assetsInput: Array<Omit<Asset, 'id' | 'createdAt' | 'updatedAt' | 'depreciableValue' | 'monthlyRate'> & { id?: string }>
): Asset[] {
  const db = loadDb();
  if (!db.assets) db.assets = [];
  if (!db.deletedAssetIds) db.deletedAssetIds = [];

  const createdList: Asset[] = [];
  const delSet = new Set(db.deletedAssetIds);
  const baseNow = Date.now();

  assetsInput.forEach((asset, idx) => {
    if (!asset || !asset.companyId || !asset.description) return;
    const acqVal = Number(asset.acquisitionValue || 0);
    const resVal = Number(asset.residualValue || 0);
    const annRate = Number(asset.annualRate || 10);
    const depreciableValue = Math.max(0, acqVal - resVal);
    const monthlyRate = annRate / 12;
    const nowIso = new Date(baseNow + idx).toISOString();
    const validId =
      asset.id && /^[a-zA-Z0-9_-]{3,128}$/.test(asset.id)
        ? asset.id
        : `ast-${(baseNow + idx).toString(36)}-${Math.floor(Math.random() * 10000)}`;

    delSet.delete(validId);

    const newAsset: Asset = {
      ...asset,
      id: validId,
      acquisitionValue: acqVal,
      residualValue: resVal,
      annualRate: annRate,
      depreciableValue,
      monthlyRate,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.assets.push(newAsset);
    createdList.push(newAsset);
  });

  db.deletedAssetIds = Array.from(delSet);
  if (createdList.length > 0) {
    saveDb(db);
  }
  return createdList;
}

export function deleteBulkAssets(ids: string[]): { removedCount: number; tombstonedCount: number } {
  const cleanIds = Array.from(new Set((ids || []).filter((id) => typeof id === 'string' && id.trim().length > 0)));
  if (cleanIds.length === 0) return { removedCount: 0, tombstonedCount: 0 };

  const db = loadDb();
  if (!db.assets) db.assets = [];
  if (!db.deletedAssetIds) db.deletedAssetIds = [];

  const targetSet = new Set(cleanIds);
  const initialLen = db.assets.length;
  db.assets = db.assets.filter((a) => !targetSet.has(a.id));
  const removedCount = initialLen - db.assets.length;

  const existingDeleted = new Set(db.deletedAssetIds);
  let newTombstones = 0;
  for (const id of cleanIds) {
    if (!existingDeleted.has(id)) {
      newTombstones++;
    }
  }
  db.deletedAssetIds = [...cleanIds, ...db.deletedAssetIds.filter((d) => !targetSet.has(d))].slice(0, 2000);

  if (removedCount > 0 || newTombstones > 0) {
    saveDb(db);
  }
  return { removedCount, tombstonedCount: cleanIds.length };
}

export function upsertAsset(asset: Partial<Asset> & { id: string; companyId: string }) {
  const db = loadDb();
  if ((db.deletedAssetIds || []).includes(asset.id)) return null;
  const idx = db.assets.findIndex(a => a.id === asset.id);
  const now = new Date().toISOString();
  if (idx !== -1) {
    const existing = db.assets[idx];
    const acquisitionValue = asset.acquisitionValue !== undefined ? Number(asset.acquisitionValue) : existing.acquisitionValue;
    const residualValue = asset.residualValue !== undefined ? Number(asset.residualValue) : existing.residualValue;
    const annualRate = asset.annualRate !== undefined ? Number(asset.annualRate) : existing.annualRate;
    db.assets[idx] = {
      ...existing,
      ...asset,
      id: existing.id,
      companyId: asset.companyId || existing.companyId,
      acquisitionValue,
      residualValue,
      annualRate,
      depreciableValue: Math.max(0, acquisitionValue - (residualValue || 0)),
      monthlyRate: (annualRate || 0) / 12,
      updatedAt: asset.updatedAt || now,
    };
    saveDb(db);
    return db.assets[idx];
  }
  const acq = Number(asset.acquisitionValue || 0);
  const resVal = Number(asset.residualValue || 0);
  const annRate = Number(asset.annualRate || 10);
  const created: Asset = {
    id: asset.id,
    companyId: asset.companyId,
    tagNumber: asset.tagNumber || `PAT-${Math.floor(1000 + Math.random() * 9000)}`,
    description: asset.description || 'Bem Imobilizado',
    category: asset.category || 'outro',
    categoryLabel: asset.categoryLabel || 'Diversos',
    acquisitionDate: asset.acquisitionDate || now.slice(0, 10),
    depreciationStartDate: asset.depreciationStartDate || asset.acquisitionDate || now.slice(0, 10),
    acquisitionValue: acq,
    residualValue: resVal,
    depreciableValue: Math.max(0, acq - resVal),
    annualRate: annRate,
    usefulLifeMonths: Number(asset.usefulLifeMonths || 120),
    monthlyRate: annRate / 12,
    costCenter: asset.costCenter || 'Administrativo',
    location: asset.location || 'Sede Principal',
    supplier: asset.supplier || '',
    invoiceNumber: asset.invoiceNumber || '',
    debitAccount: asset.debitAccount || '3.1.2.04.0010',
    creditAccount: asset.creditAccount || '1.2.3.09.0001',
    assetAccount: asset.assetAccount || '1.2.3.01.0001',
    status: asset.status || 'ativo',
    initialAccumulatedDepreciation:
      asset.initialAccumulatedDepreciation !== undefined
        ? Number(asset.initialAccumulatedDepreciation)
        : undefined,
    initialAccumulatedDepreciationDate: asset.initialAccumulatedDepreciationDate,
    assetGroup: asset.assetGroup,
    assetClass: asset.assetClass,
    postToTrialBalance: asset.postToTrialBalance,
    disposalDate: asset.disposalDate,
    disposalReason: asset.disposalReason,
    salePrice: asset.salePrice,
    gainOrLoss: asset.gainOrLoss,
    notes: asset.notes || '',
    createdAt: asset.createdAt || now,
    updatedAt: asset.updatedAt || now,
  };
  db.assets.push(created);
  saveDb(db);
  return created;
}

export function getStatements(companyId?: string) {
  const db = loadDb();
  if (companyId && companyId !== 'all') {
    return db.statements.filter(s => s.companyId === companyId);
  }
  return db.statements;
}

export function saveStatement(stmt: Omit<ConvertedStatement, 'id' | 'uploadedAt'>) {
  const db = loadDb();
  const newStmt: ConvertedStatement = {
    ...stmt,
    id: 'stmt-' + Date.now().toString(36),
    uploadedAt: new Date().toISOString(),
  };
  db.statements.unshift(newStmt);
  saveDb(db);
  return newStmt;
}

export function upsertStatement(stmt: Partial<ConvertedStatement> & { id: string; companyId: string }) {
  const db = loadDb();
  const idx = db.statements.findIndex(s => s.id === stmt.id);
  if (idx !== -1) {
    const existing = db.statements[idx];
    db.statements[idx] = {
      ...existing,
      ...stmt,
      id: existing.id,
      companyId: stmt.companyId || existing.companyId,
      fileBase64: stmt.fileBase64 !== undefined ? stmt.fileBase64 : existing.fileBase64,
      transactions:
        Array.isArray(stmt.transactions) && stmt.transactions.length > 0
          ? stmt.transactions
          : existing.transactions,
      ofxContent: stmt.ofxContent || existing.ofxContent,
    };
    saveDb(db);
    return db.statements[idx];
  }
  const created: ConvertedStatement = {
    id: stmt.id,
    companyId: stmt.companyId,
    uploadedAt: stmt.uploadedAt || new Date().toISOString(),
    originalFileName: stmt.originalFileName || 'extrato.pdf',
    bankName: stmt.bankName || 'Banco',
    bankCode: stmt.bankCode || '000',
    agency: stmt.agency || '',
    accountNumber: stmt.accountNumber || '',
    accountType: stmt.accountType || 'CHECKING',
    startDate: stmt.startDate || '',
    endDate: stmt.endDate || '',
    openingBalance: Number(stmt.openingBalance || 0),
    closingBalance: Number(stmt.closingBalance || 0),
    totalDebits: Number(stmt.totalDebits || 0),
    totalCredits: Number(stmt.totalCredits || 0),
    transactionsCount: Number(stmt.transactionsCount || (stmt.transactions?.length ?? 0)),
    transactions: Array.isArray(stmt.transactions) ? stmt.transactions : [],
    ofxContent: stmt.ofxContent || '',
    fileBase64: stmt.fileBase64,
    fileMimeType: stmt.fileMimeType,
    hasOriginalFile: stmt.hasOriginalFile,
    totalPages: stmt.totalPages,
    pagesProcessed: stmt.pagesProcessed,
    sourceDocId: stmt.sourceDocId,
  };
  db.statements.unshift(created);
  saveDb(db);
  return created;
}

export function getStatementById(id: string) {
  return loadDb().statements.find(s => s.id === id);
}

export function deleteStatement(id: string) {
  const db = loadDb();
  const initialLength = db.statements.length;
  db.statements = db.statements.filter(s => s.id !== id);
  if (db.statements.length !== initialLength) {
    saveDb(db);
    return true;
  }
  return false;
}

// ---------------------------------------------------------
// HONORÁRIOS CONTÁBEIS (FINANCIAL FEE MANAGEMENT)
// ---------------------------------------------------------
export function getFees(companyId?: string, allowedCompanyIds?: string[]) {
  const db = loadDb();
  if (Array.isArray(allowedCompanyIds)) {
    const allowedSet = new Set(allowedCompanyIds);
    return db.fees.filter(f => allowedSet.has(f.companyId));
  }
  if (companyId && companyId !== 'all') {
    return db.fees.filter(f => f.companyId === companyId);
  }
  return db.fees;
}

export function getFeeById(id: string) {
  return loadDb().fees.find(f => f.id === id);
}

export function createFee(fee: Omit<FeeContract, 'id' | 'createdAt' | 'updatedAt'>) {
  const db = loadDb();
  const now = new Date().toISOString();
  const newFee: FeeContract = {
    ...fee,
    id: 'fee-' + Date.now().toString(36),
    createdAt: now,
    updatedAt: now,
  };
  db.fees.unshift(newFee);
  saveDb(db);
  return newFee;
}

export function updateFee(id: string, updates: Partial<FeeContract>) {
  const db = loadDb();
  const idx = db.fees.findIndex(f => f.id === id);
  if (idx !== -1) {
    db.fees[idx] = {
      ...db.fees[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    saveDb(db);
    return db.fees[idx];
  }
  return null;
}

export function recordFeePayment(contractId: string, payload: {
  amount: number;
  competenceMonth: string;
  paymentMethod: 'pix' | 'boleto' | 'transferencia' | 'cartao';
  notes?: string;
}) {
  const db = loadDb();
  const contract = db.fees.find(f => f.id === contractId);
  if (!contract) return null;

  const now = new Date().toISOString();
  const payment: FeePaymentRecord = {
    id: 'pay-' + Date.now().toString(36),
    contractId,
    companyId: contract.companyId,
    competenceMonth: payload.competenceMonth || now.slice(0, 7),
    amount: payload.amount || contract.monthlyFee,
    paidAt: now,
    paymentMethod: payload.paymentMethod || 'pix',
    notes: payload.notes || 'Pagamento liquidado via sistema.',
  };

  db.payments.unshift(payment);
  contract.lastPaymentStatus = 'pago';
  contract.lastPaymentMonth = payment.competenceMonth;
  contract.updatedAt = now;

  saveDb(db);
  return { contract, payment };
}

export function getFeePayments(contractId?: string) {
  const db = loadDb();
  if (contractId) {
    return db.payments.filter(p => p.contractId === contractId);
  }
  return db.payments;
}

// ---------------------------------------------------------
// PLANO DE CONTAS (CHART OF ACCOUNTS)
// ---------------------------------------------------------
export function getAccounts(companyId?: string) {
  const db = loadDb();
  if (companyId && companyId !== 'all') {
    return db.accounts.filter(a => !a.companyId || a.companyId === companyId || a.companyId === 'comp-master');
  }
  return db.accounts;
}

export function getAccountById(id: string) {
  return loadDb().accounts.find(a => a.id === id);
}

export function createAccount(acc: Omit<ChartAccount, 'id' | 'createdAt'>) {
  const db = loadDb();
  const newAccount: ChartAccount = {
    ...acc,
    id: 'acc-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1000),
    createdAt: new Date().toISOString(),
  };
  db.accounts.push(newAccount);
  saveDb(db);
  return newAccount;
}

export function createBulkAccounts(companyId: string, accounts: Omit<ChartAccount, 'id' | 'createdAt'>[]) {
  const db = loadDb();
  const created: ChartAccount[] = [];
  const now = new Date().toISOString();

  for (const acc of accounts) {
    // Avoid exact duplicate code for same company
    const exists = db.accounts.some(a => a.code === acc.code && (a.companyId === companyId || a.companyId === acc.companyId));
    if (!exists) {
      const item: ChartAccount = {
        ...acc,
        companyId: acc.companyId || companyId,
        id: 'acc-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 10000),
        createdAt: now,
      };
      db.accounts.push(item);
      created.push(item);
    }
  }
  saveDb(db);
  return created;
}

export function deleteAccount(id: string) {
  const db = loadDb();
  const initialLen = db.accounts.length;
  db.accounts = db.accounts.filter(a => a.id !== id);
  if (db.accounts.length !== initialLen) {
    saveDb(db);
    return true;
  }
  return false;
}

// ---------------------------------------------------------
// BANCO DE DADOS: STATS, BACKUP, RESTORE & LIMPEZA DE DEMO
// ---------------------------------------------------------
export function getDatabaseStats() {
  const db = loadDb();
  let fileSizeKb = 0;
  try {
    if (fs.existsSync(DB_FILE)) {
      const stats = fs.statSync(DB_FILE);
      fileSizeKb = Math.round(stats.size / 1024);
    }
  } catch (err) {
    console.warn('Could not read db file size:', err);
  }

  return {
    status: 'online',
    engine: 'Firebase Firestore + Local JSON Cache',
    databaseId: 'ai-studio-activixcontbil-fd974dcb-fbbe-4b91-be88-235e45b53bfe',
    filePath: DB_FILE,
    fileSizeKb,
    lastSync: new Date().toISOString(),
    counts: {
      companies: db.companies.length,
      users: db.users.length,
      assets: db.assets.length,
      statements: db.statements.length,
      fees: db.fees.length,
      payments: db.payments.length,
      accounts: db.accounts.length,
      documents: (db.documents || []).length,
    },
  };
}

export function exportBackup() {
  const db = loadDb();
  return {
    version: '1.2',
    system: 'ContSuite Contábil',
    exportedAt: new Date().toISOString(),
    adminEmail: 'rodrigobento1979@gmail.com',
    data: db,
  };
}

export function restoreBackup(payload: any) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Arquivo de backup inválido.');
  }

  const dataToRestore: SystemData = payload.data || payload;

  if (!Array.isArray(dataToRestore.companies) || !Array.isArray(dataToRestore.users)) {
    throw new Error('Formato de dados incompatível. Estrutura ContSuite não identificada.');
  }

  const restored: SystemData = {
    users: dataToRestore.users || [],
    companies: dataToRestore.companies || [],
    assets: dataToRestore.assets || [],
    statements: dataToRestore.statements || [],
    fees: dataToRestore.fees || [],
    payments: dataToRestore.payments || [],
    accounts: dataToRestore.accounts || [],
    documents: dataToRestore.documents || [],
    deletedDocumentIds: Array.isArray(dataToRestore.deletedDocumentIds) ? dataToRestore.deletedDocumentIds : [],
    deletedAssetIds: Array.isArray(dataToRestore.deletedAssetIds) ? dataToRestore.deletedAssetIds : [],
    emailSettings: dataToRestore.emailSettings ?? loadDb().emailSettings,
    inboxSettings: dataToRestore.inboxSettings ?? loadDb().inboxSettings,
  };

  saveDb(restored);
  return {
    success: true,
    message: 'Backup restaurado com sucesso!',
    counts: {
      companies: restored.companies.length,
      users: restored.users.length,
      assets: restored.assets.length,
      statements: restored.statements.length,
      fees: restored.fees.length,
      payments: restored.payments.length,
      accounts: restored.accounts.length,
      documents: restored.documents.length,
    },
  };
}

export function clearDemoData(adminEmail: string = 'rodrigobento1979@gmail.com') {
  const db = loadDb();

  // Find or preserve the Master Administrator
  const masterUser = db.users.find(
    u => u.email.toLowerCase().trim() === adminEmail.toLowerCase().trim() || u.role === 'admin'
  ) || {
    id: 'usr-admin-master',
    name: 'Rodrigo Bento',
    email: adminEmail,
    role: 'admin' as const,
    companyId: 'comp-master',
    createdAt: new Date().toISOString(),
    status: 'active' as const,
  };

  // Preserve or establish the primary master company
  const masterCompany = db.companies.find(c => c.id === 'comp-master') || {
    id: 'comp-master',
    name: 'Bento & Associados Consultoria Contábil',
    cnpj: '12.345.678/0001-90',
    fantasyName: 'Bento Contabilidade',
    contactEmail: adminEmail,
    adminEmail: adminEmail,
    adminName: 'Rodrigo Bento',
    phone: '(11) 98765-4321',
    accountingSystem: 'dominio' as const,
    chartOfAccounts: {
      assetDefaultAccount: '1.2.3.01.0001',
      depreciationExpenseAccount: '3.1.2.04.0010',
      accumulatedDepreciationAccount: '1.2.3.09.0001',
    },
    createdAt: new Date().toISOString(),
  };

  // Clean data: clear demo assets, demo statements, demo fees, demo payments
  // Preserve standard chart of accounts
  const cleaned: SystemData = {
    users: [masterUser],
    companies: [masterCompany],
    assets: [],
    statements: [],
    fees: [],
    payments: [],
    accounts: db.accounts && db.accounts.length > 0 ? db.accounts : INITIAL_DATA.accounts,
    documents: [],
    deletedDocumentIds: [],
    deletedAssetIds: [],
    emailSettings: db.emailSettings,
    inboxSettings: db.inboxSettings,
  };

  saveDb(cleaned);
  return {
    success: true,
    message: 'Base de dados limpa com sucesso! Dados de demonstração removidos e prontos para produção.',
    remaining: {
      users: cleaned.users.length,
      companies: cleaned.companies.length,
      accounts: cleaned.accounts.length,
      assets: 0,
      statements: 0,
      fees: 0,
      documents: 0,
    },
  };
}

// ---------------------------------------------------------
// ARQUIVOS & DOCUMENTOS CONTÁBEIS (COMPANY DOCUMENTS)
// ---------------------------------------------------------
export function getDeletedDocumentIds(): string[] {
  const db = loadDb();
  return Array.isArray(db.deletedDocumentIds) ? db.deletedDocumentIds : [];
}

export function getDocuments(companyId?: string) {
  const db = loadDb();
  const delSet = new Set(db.deletedDocumentIds || []);
  const docs = (db.documents || []).filter(d => d && !delSet.has(d.id));
  if (companyId && companyId !== 'all') {
    return docs.filter(d => d.companyId === companyId);
  }
  return docs;
}

export function getDocumentById(id: string) {
  const db = loadDb();
  if ((db.deletedDocumentIds || []).includes(id)) return undefined;
  return (db.documents || []).find(d => d.id === id);
}

export function createDocument(
  doc: Omit<CompanyDocument, 'id' | 'uploadedAt' | 'updatedAt'> & { id?: string }
) {
  const db = loadDb();
  if (!db.documents) db.documents = [];
  const now = new Date().toISOString();
  const validId =
    doc.id && /^[a-zA-Z0-9_-]{3,128}$/.test(doc.id)
      ? doc.id
      : 'doc-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 10000);
  const existingIdx = db.documents.findIndex(d => d.id === validId);
  if (existingIdx !== -1) {
    db.documents[existingIdx] = {
      ...db.documents[existingIdx],
      ...doc,
      id: validId,
      updatedAt: now,
    };
    saveDb(db);
    return db.documents[existingIdx];
  }
  const newDoc: CompanyDocument = {
    ...doc,
    id: validId,
    uploadedAt: now,
    updatedAt: now,
  };
  db.documents.unshift(newDoc);
  saveDb(db);
  return newDoc;
}

export function updateDocument(id: string, updates: Partial<CompanyDocument>) {
  const db = loadDb();
  if (!db.documents) db.documents = [];
  const idx = db.documents.findIndex(d => d.id === id);
  if (idx !== -1) {
    db.documents[idx] = {
      ...db.documents[idx],
      ...updates,
      id: db.documents[idx].id,
      updatedAt: new Date().toISOString(),
    };
    saveDb(db);
    return db.documents[idx];
  }
  return null;
}

export function upsertDocument(doc: Partial<CompanyDocument> & { id: string; companyId: string }) {
  const db = loadDb();
  if ((db.deletedDocumentIds || []).includes(doc.id)) return null;
  if (!db.documents) db.documents = [];
  const now = new Date().toISOString();
  const idx = db.documents.findIndex(d => d.id === doc.id);
  if (idx !== -1) {
    const existing = db.documents[idx];
    db.documents[idx] = {
      ...existing,
      ...doc,
      id: existing.id,
      companyId: doc.companyId || existing.companyId,
      fileBase64: doc.fileBase64 !== undefined ? doc.fileBase64 : existing.fileBase64,
      hasOriginalFile: Boolean(
        doc.fileBase64 !== undefined
          ? doc.fileBase64
          : existing.fileBase64 || doc.hasOriginalFile || existing.hasOriginalFile
      ),
      updatedAt: doc.updatedAt || existing.updatedAt || now,
    };
    saveDb(db);
    return db.documents[idx];
  }
  const newDoc: CompanyDocument = {
    id: doc.id,
    companyId: doc.companyId,
    fileName: doc.fileName || 'documento.pdf',
    mimeType: doc.mimeType || 'application/pdf',
    fileSize: Number(doc.fileSize || 0),
    category: doc.category || 'outro',
    status: doc.status || 'pendente',
    competenceMonth: doc.competenceMonth || now.slice(0, 7),
    documentDate: doc.documentDate,
    issuerOrBank: doc.issuerOrBank,
    documentNumber: doc.documentNumber,
    amount: doc.amount,
    detectedCnpj: doc.detectedCnpj,
    summary: doc.summary,
    aiClassified: Boolean(doc.aiClassified),
    confidence: doc.confidence,
    notes: doc.notes,
    uploadedBy: doc.uploadedBy,
    uploadedAt: doc.uploadedAt || now,
    updatedAt: doc.updatedAt || now,
    fileBase64: doc.fileBase64,
    hasOriginalFile: Boolean(doc.fileBase64 || doc.hasOriginalFile),
    ofxStatus: doc.ofxStatus,
    ofxStatementId: doc.ofxStatementId,
    ofxError: doc.ofxError,
    sourceGroupLabel: doc.sourceGroupLabel,
  };
  db.documents.unshift(newDoc);
  saveDb(db);
  return newDoc;
}

export function deleteDocument(id: string) {
  const db = loadDb();
  if (!db.documents) db.documents = [];
  if (!db.deletedDocumentIds) db.deletedDocumentIds = [];

  const initialLen = db.documents.length;
  db.documents = db.documents.filter(d => d.id !== id);
  const removedFromDocs = db.documents.length !== initialLen;

  const alreadyTombstoned = db.deletedDocumentIds.includes(id);
  if (id && !alreadyTombstoned) {
    db.deletedDocumentIds = [id, ...db.deletedDocumentIds].slice(0, 1000);
  }

  if (removedFromDocs || !alreadyTombstoned) {
    saveDb(db);
  }
  return removedFromDocs;
}


