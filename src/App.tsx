import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Header } from './components/Header';
import { LoginScreen } from './components/LoginScreen';
import { AssetsView } from './components/AssetsView';
import { AssetModal } from './components/AssetModal';
import { DepreciationView } from './components/DepreciationView';
import { OfxConverterView } from './components/OfxConverterView';
import { AdminUsersView } from './components/AdminUsersView';
import { UserProfileModal } from './components/UserProfileModal';
import { CompanyModal } from './components/CompanyModal';
import { AiGuideHomeView } from './components/AiGuideHomeView';
import { HonorariosView } from './components/HonorariosView';
import { ChartOfAccountsView } from './components/ChartOfAccountsView';
import { DatabaseView } from './components/DatabaseView';
import { CompaniesView } from './components/CompaniesView';
import { DocumentsView } from './components/DocumentsView';
import { EscalaView } from './components/EscalaView';
import { Sidebar, AppNavTab } from './components/Sidebar';
import { HelpCenterModal } from './components/HelpCenterModal';
import { DocumentScannerModal } from './components/DocumentScannerModal';
import { AssetSmartImportModal } from './components/AssetSmartImportModal';
import { OfxAgentProvider } from './context/OfxAgentContext';
import { User, Company, Asset, DepreciationSummary, ConvertedStatement } from './types';
import { isMasterUser, filterCompaniesForUser } from './utils/auth';
import { Loader2, AlertCircle, CheckCircle } from 'lucide-react';
import { 
  loginWithGoogle, 
  logoutFirebase, 
  subscribeToAuth,
  saveCompanyToFirestore,
  fetchCompaniesFromFirestore,
  fetchAssetsFromFirestore,
  saveAssetToFirestore,
  deleteAssetFromFirestore,
  saveStatementToFirestore,
  fetchStatementsFromFirestore,
  deleteStatementFromFirestore,
  syncUserToFirestore,
  fetchUsersFromFirestore,
  deleteUserFromFirestore,
  fetchEmailSettingsFromFirestore
} from './firebase/service';

const DEFAULT_MASTER_USER: User = {
  id: 'usr-admin-1',
  name: 'Rodrigo Bento',
  email: 'rodrigobento1979@gmail.com',
  role: 'admin',
  companyId: 'comp-master',
  createdAt: '2026-01-01T08:00:00.000Z',
  status: 'active',
};

const DEFAULT_MASTER_COMPANY: Company = {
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
};

const EMPTY_USER: User = {
  id: '',
  name: '',
  email: '',
  role: 'client',
  companyId: '',
  createdAt: '',
  status: 'active',
};

function createEmptyCompanyForUser(u?: Partial<User>): Company {
  return {
    id: u?.companyId || '',
    name: u?.name ? `Empresa de ${u.name}` : 'Minha Empresa',
    cnpj: '',
    fantasyName: u?.name ? `Empresa de ${u.name}` : 'Minha Empresa',
    contactEmail: u?.email || '',
    phone: '',
    accountingSystem: 'dominio',
    chartOfAccounts: {
      assetDefaultAccount: '1.2.3.01.0001',
      depreciationExpenseAccount: '3.1.2.04.0010',
      accumulatedDepreciationAccount: '1.2.3.09.0001',
    },
    createdAt: new Date().toISOString(),
  };
}

function readInitialSession(): {
  isAuthenticated: boolean;
  user: User;
  company: Company;
} {
  try {
    const loggedIn = localStorage.getItem('contsuite_logged_in') === 'true';
    const rawUser = localStorage.getItem('contsuite_current_user');
    const rawCompany = localStorage.getItem('contsuite_current_company');

    if (loggedIn && rawUser) {
      const parsedUser = JSON.parse(rawUser) as User;
      if (parsedUser && parsedUser.email) {
        const master = isMasterUser(parsedUser);
        let parsedCompany: Company | null = null;
        if (rawCompany) {
          try {
            const c = JSON.parse(rawCompany) as Company;
            if (c && c.id && (master || c.id !== 'comp-master' || parsedUser.companyId === 'comp-master')) {
              parsedCompany = c;
            }
          } catch {}
        }
        return {
          isAuthenticated: true,
          user: parsedUser,
          company: parsedCompany || (master ? DEFAULT_MASTER_COMPANY : createEmptyCompanyForUser(parsedUser)),
        };
      }
    }
    if (loggedIn && !rawUser) {
      localStorage.removeItem('contsuite_logged_in');
    }
  } catch {}

  return {
    isAuthenticated: false,
    user: EMPTY_USER,
    company: createEmptyCompanyForUser(),
  };
}

export default function App() {
  const initialSessionRef = useRef<ReturnType<typeof readInitialSession> | null>(null);
  if (!initialSessionRef.current) {
    initialSessionRef.current = readInitialSession();
  }

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(
    initialSessionRef.current.isAuthenticated
  );

  // Default tab is 'home' so the user is greeted by the AI agent without entering any raw tables
  const [activeTab, setActiveTab] = useState<AppNavTab>('home');

  const [currentUser, setCurrentUser] = useState<User>(initialSessionRef.current.user);

  const [currentCompany, setCurrentCompany] = useState<Company>(
    initialSessionRef.current.company
  );

  const [allCompanies, setAllCompanies] = useState<Company[]>([]);
  const [allUsers, setAllUsers] = useState<(User & { company?: Company })[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [depreciationSummary, setDepreciationSummary] = useState<DepreciationSummary | null>(null);
  const [statements, setStatements] = useState<ConvertedStatement[]>([]);

  // Firebase auth user
  const [firebaseUser, setFirebaseUser] = useState<any>(null);

  // Period for depreciation
  const [selectedMonth, setSelectedMonth] = useState<string>(() => new Date().toISOString().slice(0, 7));

  // Modals
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [assetToEdit, setAssetToEdit] = useState<Asset | null>(null);
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [companyToEdit, setCompanyToEdit] = useState<Company | null>(null);
  const [companyPrefill, setCompanyPrefill] = useState<{ name?: string; cnpj?: string; fantasyName?: string } | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [isScannerModalOpen, setIsScannerModalOpen] = useState(false);
  const [isAssetSmartImportOpen, setIsAssetSmartImportOpen] = useState(false);
  const [pendingOfxFile, setPendingOfxFile] = useState<File | null>(null);

  const handleOpenCompanyModalWithPrefill = (prefill: { name?: string; cnpj?: string; fantasyName?: string }) => {
    setCompanyToEdit(null);
    setCompanyPrefill(prefill);
    setIsCompanyModalOpen(true);
  };

  const handleOpenNewCompanyModal = () => {
    setCompanyToEdit(null);
    setCompanyPrefill(null);
    setIsCompanyModalOpen(true);
  };

  // Global Toast
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [loading, setLoading] = useState(true);

  // Synchronize document title and icon in browser tab
  useEffect(() => {
    document.title = 'ContSuite v1.3 - Sistema Contábil';
  }, []);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3500);
  };

  const currentCompanyIdRef = useRef(currentCompany.id);
  const currentUserRef = useRef(currentUser);
  const isAuthenticatedRef = useRef(isAuthenticated);
  useEffect(() => {
    currentCompanyIdRef.current = currentCompany.id;
  }, [currentCompany.id]);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);
  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  // Persist active user & company across browser reloads (prevents resetting to Master Admin)
  useEffect(() => {
    if (!isAuthenticated || !currentUser?.email) return;
    try {
      localStorage.setItem('contsuite_logged_in', 'true');
      localStorage.setItem('contsuite_current_user', JSON.stringify(currentUser));
      if (currentCompany?.id) {
        if (isMasterUser(currentUser) || currentCompany.id !== 'comp-master' || currentUser.companyId === 'comp-master') {
          localStorage.setItem('contsuite_current_company', JSON.stringify(currentCompany));
        }
      }
    } catch {}
  }, [isAuthenticated, currentUser, currentCompany]);

  // Resilient fetch wrapper for transient dev-server restarts or cold starts
  const fetchWithRetry = useCallback(async (
    input: RequestInfo | URL,
    init?: RequestInit,
    retries = 2,
    delayMs = 500
  ): Promise<Response> => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(input, { cache: 'no-store', ...init });
        if (res.status >= 502 && res.status <= 504 && attempt < retries) {
          await new Promise(resolve => setTimeout(resolve, delayMs * (attempt + 1)));
          continue;
        }
        return res;
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise(resolve => setTimeout(resolve, delayMs * (attempt + 1)));
        }
      }
    }
    throw lastError;
  }, []);

  // Safe JSON response parser that prevents crashes when servers return HTML 404 or text errors
  const safeJson = async <T,>(res: Response): Promise<T | null> => {
    try {
      if (!res.ok) return null;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const text = await res.text();
        console.warn('API returned non-JSON response:', text.slice(0, 80));
        return null;
      }
      return (await res.json()) as T;
    } catch (e) {
      console.warn('Failed parsing JSON from response:', e);
      return null;
    }
  };

  // 1. Fetch Companies and Users (Somente Usuário Master vê TODAS as empresas; demais usuários veem estritamente suas próprias empresas)
  const fetchCompaniesAndUsers = useCallback(async (targetUser?: User) => {
    const effectiveUser = targetUser || currentUserRef.current;
    const normCurrentEmail = (effectiveUser?.email || '').toLowerCase().trim();
    if (!normCurrentEmail) {
      setAllCompanies([]);
      setAllUsers([]);
      return;
    }
    const canViewAllCompanies = isMasterUser(effectiveUser);

    let apiComps: Company[] = [];
    let apiUsers: User[] = [];
    try {
      const companyUrl = canViewAllCompanies
        ? `/api/companies?role=admin&email=${encodeURIComponent(normCurrentEmail)}`
        : `/api/companies?role=client&companyId=${encodeURIComponent(effectiveUser.companyId || '')}&userId=${encodeURIComponent(effectiveUser.id || '')}&email=${encodeURIComponent(normCurrentEmail)}`;

      const requests: Promise<Response>[] = [fetchWithRetry(companyUrl)];
      if (canViewAllCompanies) {
        requests.push(fetchWithRetry('/api/users'));
      }

      const responses = await Promise.all(requests);
      apiComps = (await safeJson<Company[]>(responses[0])) || [];
      if (canViewAllCompanies && responses[1]) {
        apiUsers = (await safeJson<User[]>(responses[1])) || [];
      }
    } catch (err) {
      console.warn('API temporarily unreachable when fetching companies/users, using cache/Firestore:', err);
    }

    // Fetch from Firestore in parallel for bulletproof resilience
    let firestoreUsers: User[] = [];
    let firestoreCompanies: Company[] = [];
    try {
      if (canViewAllCompanies) {
        const [fUsers, fComps] = await Promise.all([
          fetchUsersFromFirestore(),
          fetchCompaniesFromFirestore(),
        ]);
        firestoreUsers = fUsers || [];
        firestoreCompanies = fComps || [];
      } else {
        firestoreCompanies = (await fetchCompaniesFromFirestore()) || [];
      }
    } catch (fErr) {
      console.warn('Could not load users/companies from Firestore:', fErr);
    }

    // Merge Companies from API, Firestore, and LocalStorage (cache only for Master)
    let localComps: Company[] = [];
    if (canViewAllCompanies) {
      try {
        const cached = localStorage.getItem('contsuite_cached_companies');
        if (cached) localComps = JSON.parse(cached);
      } catch {}
    }

    const compMap = new Map<string, Company>();
    const rawCompanySources = canViewAllCompanies
      ? [...localComps, ...firestoreCompanies, ...apiComps]
      : filterCompaniesForUser([...firestoreCompanies, ...apiComps], effectiveUser).filter(
          (c) => c.id !== 'comp-master' || effectiveUser.companyId === 'comp-master'
        );

    rawCompanySources.forEach(c => {
      if (c && c.id) {
        compMap.set(c.id, { ...compMap.get(c.id), ...c });
      }
    });
    const mergedComps = Array.from(compMap.values());

    // 2-way sync so companies created in Firestore also stay mirrored on backend API after system restarts
    if (mergedComps.length > 0) {
      const apiIds = new Set(apiComps.map(c => c.id));
      const missingInApi = mergedComps.filter(c => !apiIds.has(c.id));
      if (missingInApi.length > 0) {
        fetch('/api/companies/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ companies: missingInApi }),
        }).catch(() => {});
      }

      if (canViewAllCompanies) {
        const firestoreIds = new Set(firestoreCompanies.map(c => c.id));
        const missingInFirestore = mergedComps.filter(c => !firestoreIds.has(c.id));
        if (missingInFirestore.length > 0) {
          missingInFirestore.forEach(c => {
            saveCompanyToFirestore(c).catch(() => {});
          });
        }
      }
    }

    if (canViewAllCompanies) {
      if (mergedComps.length > 0) {
        setAllCompanies(mergedComps);
        try {
          localStorage.setItem('contsuite_cached_companies', JSON.stringify(mergedComps));
        } catch {}

        const found = mergedComps.find(c => c.id === currentCompanyIdRef.current);
        if (found) {
          setCurrentCompany(found);
        } else {
          setCurrentCompany(mergedComps[0]);
        }
      }
    } else {
      // Strict isolation for non-Master users: NEVER retain Master's companies or unscoped caches
      try {
        localStorage.removeItem('contsuite_cached_companies');
        localStorage.removeItem('contsuite_cached_users');
      } catch {}

      setAllCompanies(mergedComps);
      if (mergedComps.length > 0) {
        const foundCurrent = mergedComps.find(c => c.id === currentCompanyIdRef.current);
        const foundAssigned = mergedComps.find(c => c.id === effectiveUser.companyId);
        const chosen = foundCurrent || foundAssigned || mergedComps[0];
        setCurrentCompany(chosen);
        currentCompanyIdRef.current = chosen.id;
      } else {
        setCurrentCompany(createEmptyCompanyForUser(effectiveUser));
      }
    }

    if (canViewAllCompanies) {
      // Merge Users from API, Firestore, and LocalStorage (Master Admin only)
      let localUsers: User[] = [];
      try {
        const cached = localStorage.getItem('contsuite_cached_users');
        if (cached) localUsers = JSON.parse(cached);
      } catch {}

      const userMap = new Map<string, any>();
      [...apiUsers, ...firestoreUsers, ...localUsers].forEach(u => {
        if (u && (u.id || u.email)) {
          const key = (u.email || u.id).toLowerCase().trim();
          const existing = userMap.get(key) || {};
          userMap.set(key, { ...existing, ...u });
        }
      });

      const mergedUsers = Array.from(userMap.values()).map(u => ({
        ...u,
        company: mergedComps.find(c => c.id === u.companyId) || u.company,
      }));

      if (mergedUsers.length > 0) {
        setAllUsers(mergedUsers);
        try {
          localStorage.setItem('contsuite_cached_users', JSON.stringify(mergedUsers));
        } catch {}
      }
    } else {
      // Non-master user only sees their own profile record
      const ownCompany = mergedComps.find(c => c.id === effectiveUser.companyId) || mergedComps[0];
      setAllUsers([{ ...effectiveUser, company: ownCompany }]);
    }
  }, [fetchWithRetry]);

  // 2. Fetch Assets for current company (Merges API + Firestore + Cache with Tombstones)
  const fetchAssets = useCallback(async () => {
    const companyId = currentCompany.id;
    if (!companyId) return;

    let apiAssets: Asset[] = [];
    try {
      const res = await fetchWithRetry(`/api/assets?companyId=${companyId}`);
      const data = await safeJson<Asset[]>(res);
      if (data && Array.isArray(data)) {
        apiAssets = data;
      }
    } catch (err) {
      console.warn('Could not fetch assets from API right now:', err);
    }

    let firestoreAssets: Asset[] = [];
    try {
      firestoreAssets = await fetchAssetsFromFirestore(companyId);
    } catch (err) {
      console.warn('Could not fetch assets from Firestore:', err);
    }

    let localAssets: Asset[] = [];
    try {
      const raw = localStorage.getItem(`contsuite_cached_assets_${companyId}`);
      if (raw) localAssets = JSON.parse(raw);
    } catch {}

    let deletedIds = new Set<string>();
    try {
      const rawDel = localStorage.getItem(`contsuite_deleted_assets_${companyId}`);
      if (rawDel) deletedIds = new Set<string>(JSON.parse(rawDel));
    } catch {}

    // Also sync Firestore assets to backend /api/assets/sync to retrieve server tombstones
    const candidateForSync = firestoreAssets.filter((a) => a && a.id && !deletedIds.has(a.id));
    if (candidateForSync.length > 0) {
      try {
        const syncRes = await fetch('/api/assets/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ companyId, assets: candidateForSync }),
        });
        const syncJson = await safeJson<{ assets?: Asset[]; deletedIds?: string[] }>(syncRes);
        if (syncJson?.deletedIds) {
          syncJson.deletedIds.forEach((did) => deletedIds.add(did));
          try {
            localStorage.setItem(
              `contsuite_deleted_assets_${companyId}`,
              JSON.stringify(Array.from(deletedIds).slice(0, 300))
            );
          } catch {}
        }
        if (Array.isArray(syncJson?.assets)) {
          apiAssets = syncJson.assets;
        }
      } catch {}
    }

    const map = new Map<string, Asset>();
    [...localAssets, ...firestoreAssets, ...apiAssets].forEach((a) => {
      if (!a || !a.id) return;
      if (deletedIds.has(a.id)) return;
      if (a.companyId && a.companyId !== companyId) return;
      map.set(a.id, { ...map.get(a.id), ...a, companyId });
    });

    const merged = Array.from(map.values()).sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tb - ta;
    });

    setAssets(merged);
    try {
      localStorage.setItem(`contsuite_cached_assets_${companyId}`, JSON.stringify(merged));
    } catch {}
  }, [currentCompany.id, fetchWithRetry]);

  // 3. Fetch Depreciation Summary for current company & month
  const fetchDepreciation = useCallback(async () => {
    if (!currentCompany.id) return;
    try {
      const res = await fetchWithRetry(`/api/assets/depreciation?companyId=${currentCompany.id}&month=${selectedMonth}`);
      const data = await safeJson<DepreciationSummary>(res);
      if (data) {
        setDepreciationSummary(data);
      }
    } catch (err) {
      console.warn('Could not fetch depreciation right now:', err);
    }
  }, [currentCompany.id, selectedMonth, fetchWithRetry]);

  // 4. Fetch Converted Statements (Merges API + Firestore + LocalStorage for instant reliability)
  const fetchStatements = useCallback(async () => {
    const companyId = currentCompany.id;
    if (!companyId) return;

    let apiStmts: ConvertedStatement[] = [];
    try {
      const res = await fetchWithRetry(`/api/ofx/history?companyId=${companyId}`);
      const data = await safeJson<ConvertedStatement[]>(res);
      if (data && Array.isArray(data)) {
        apiStmts = data;
      }
    } catch (err) {
      console.warn('Could not fetch statements from API right now:', err);
    }

    let firestoreStmts: ConvertedStatement[] = [];
    try {
      firestoreStmts = await fetchStatementsFromFirestore(companyId);
    } catch (err) {
      console.warn('Could not fetch statements from Firestore:', err);
    }

    let localStmts: ConvertedStatement[] = [];
    try {
      const raw = localStorage.getItem(`contsuite_cached_statements_${companyId}`);
      if (raw) localStmts = JSON.parse(raw);
    } catch {}

    let deletedIds = new Set<string>();
    try {
      const rawDel = localStorage.getItem(`contsuite_deleted_statements_${companyId}`);
      if (rawDel) deletedIds = new Set<string>(JSON.parse(rawDel));
    } catch {}

    const map = new Map<string, ConvertedStatement>();
    [...localStmts, ...firestoreStmts, ...apiStmts].forEach((s) => {
      if (!s || !s.id) return;
      if (deletedIds.has(s.id)) return;
      if (s.companyId && s.companyId !== companyId) return;
      const existing = map.get(s.id);
      map.set(s.id, {
        ...existing,
        ...s,
        companyId: s.companyId || companyId,
        hasOriginalFile: Boolean(s.hasOriginalFile || existing?.hasOriginalFile || s.sourceDocId || existing?.sourceDocId),
      });
    });

    const merged = Array.from(map.values()).sort((a, b) => {
      const ta = a.uploadedAt ? new Date(a.uploadedAt).getTime() : 0;
      const tb = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0;
      return tb - ta;
    });

    setStatements(merged);
    try {
      localStorage.setItem(
        `contsuite_cached_statements_${companyId}`,
        JSON.stringify(merged.map(({ fileBase64, ...rest }) => rest))
      );
    } catch {}
  }, [currentCompany.id, fetchWithRetry]);

  const handleStatementCreated = useCallback((stmt: ConvertedStatement) => {
    if (!stmt || !stmt.id) return;
    const targetCompanyId = stmt.companyId || currentCompanyIdRef.current;
    const { fileBase64, ...compact } = stmt;
    const normalized: ConvertedStatement = {
      ...compact,
      companyId: targetCompanyId,
      hasOriginalFile: Boolean(fileBase64 || compact.hasOriginalFile || compact.sourceDocId),
    };

    try {
      const delRaw = localStorage.getItem(`contsuite_deleted_statements_${targetCompanyId}`);
      if (delRaw) {
        const nextDel = (JSON.parse(delRaw) as string[]).filter((id) => id !== normalized.id);
        localStorage.setItem(`contsuite_deleted_statements_${targetCompanyId}`, JSON.stringify(nextDel));
      }
    } catch {}

    if (targetCompanyId === currentCompanyIdRef.current) {
      setStatements((prev) => [normalized, ...prev.filter((s) => s.id !== normalized.id)]);
    }
  }, []);

  const handleStatementDeleted = useCallback(async (statementId: string) => {
    const companyId = currentCompanyIdRef.current;
    if (!companyId || !statementId) return;

    setStatements((prev) => prev.filter((s) => s.id !== statementId));
    try {
      const cacheKey = `contsuite_cached_statements_${companyId}`;
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const next = (JSON.parse(raw) as ConvertedStatement[]).filter((s) => s.id !== statementId);
        localStorage.setItem(cacheKey, JSON.stringify(next));
      }
      const delKey = `contsuite_deleted_statements_${companyId}`;
      const rawDel = localStorage.getItem(delKey);
      const delArr: string[] = rawDel ? JSON.parse(rawDel) : [];
      if (!delArr.includes(statementId)) {
        localStorage.setItem(delKey, JSON.stringify([statementId, ...delArr].slice(0, 200)));
      }
    } catch {}

    try {
      await deleteStatementFromFirestore(companyId, statementId);
    } catch {}
  }, []);

  // Initial load (only load workspace data when authenticated)
  useEffect(() => {
    const init = async () => {
      if (!isAuthenticated || !currentUser?.email) {
        setLoading(false);
        return;
      }
      setLoading(true);
      await fetchCompaniesAndUsers(currentUser);
      if (isMasterUser(currentUser)) {
        try {
          const cloudEmail = await fetchEmailSettingsFromFirestore();
          if (cloudEmail.smtp || cloudEmail.imap) {
            await fetch('/api/email/sync-settings', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                adminEmail: currentUser.email,
                smtp: cloudEmail.smtp,
                imap: cloudEmail.imap,
              }),
            });
          }
        } catch {}
      }
      setLoading(false);
    };
    init();
  }, [isAuthenticated, currentUser.email, fetchCompaniesAndUsers]);

  // Listen to Firebase Authentication state once on mount (handles Google OAuth & reloads without stale closures)
  useEffect(() => {
    const unsubscribe = subscribeToAuth(async (user) => {
      setFirebaseUser(user);
      if (user && user.email) {
        const normEmail = user.email.toLowerCase().trim();
        const isMasterEmail = isMasterUser({ email: normEmail });

        let matchedUser: User | null = null;
        let matchedCompany: Company | null = null;

        try {
          const loginRes = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: normEmail }),
          });
          if (loginRes.ok) {
            const loginData = await loginRes.json();
            if (loginData?.user) matchedUser = loginData.user;
            if (loginData?.company) matchedCompany = loginData.company;
          }
        } catch {}

        if (!matchedUser) {
          try {
            const fUsers = await fetchUsersFromFirestore();
            matchedUser = fUsers.find(u => u.email?.toLowerCase().trim() === normEmail) || null;
          } catch {}
        }

        if (!matchedCompany && !isMasterEmail) {
          try {
            const fComps = await fetchCompaniesFromFirestore();
            matchedCompany =
              fComps.find(
                (c) =>
                  c.id !== 'comp-master' &&
                  ((matchedUser?.companyId && c.id === matchedUser.companyId) ||
                    c.contactEmail?.toLowerCase().trim() === normEmail ||
                    c.createdByEmail?.toLowerCase().trim() === normEmail)
              ) || null;
          } catch {}
        }

        const resolvedRole: User['role'] = isMasterEmail
          ? 'admin'
          : (matchedUser?.role || 'client');
        const resolvedCompanyId = isMasterEmail
          ? (matchedUser?.companyId || 'comp-master')
          : (matchedUser?.companyId || matchedCompany?.id || '');

        const syncedUser: User = {
          id: matchedUser?.id || (isMasterEmail ? 'usr-admin-1' : user.uid),
          name: matchedUser?.name || user.displayName || user.email.split('@')[0],
          email: normEmail,
          role: resolvedRole,
          companyId: resolvedCompanyId,
          createdAt: matchedUser?.createdAt || new Date().toISOString(),
          status: 'active',
        };

        const wasAlreadySameSession =
          isAuthenticatedRef.current &&
          currentUserRef.current?.email?.toLowerCase().trim() === normEmail;

        setCurrentUser(syncedUser);
        if (matchedCompany && (isMasterEmail || matchedCompany.id !== 'comp-master')) {
          setCurrentCompany(matchedCompany);
          currentCompanyIdRef.current = matchedCompany.id;
        } else if (!isMasterEmail && !wasAlreadySameSession) {
          const fallbackComp = createEmptyCompanyForUser(syncedUser);
          setCurrentCompany(fallbackComp);
          currentCompanyIdRef.current = fallbackComp.id;
        }

        setIsAuthenticated(true);
        try {
          localStorage.setItem('contsuite_logged_in', 'true');
          localStorage.setItem('contsuite_current_user', JSON.stringify(syncedUser));
        } catch {}

        if (!wasAlreadySameSession) {
          setActiveTab('home');
        }

        try {
          await syncUserToFirestore(syncedUser);
        } catch (e) {
          console.warn('Could not sync user to Firestore:', e);
        }
        if (isMasterEmail) {
          try {
            const cloudEmail = await fetchEmailSettingsFromFirestore();
            if (cloudEmail.smtp || cloudEmail.imap) {
              await fetch('/api/email/sync-settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  adminEmail: normEmail,
                  smtp: cloudEmail.smtp,
                  imap: cloudEmail.imap,
                }),
              });
            }
          } catch {}
        }
        await fetchCompaniesAndUsers(syncedUser);
        if (!wasAlreadySameSession) {
          showToast(`Conectado com Google: ${user.email}`);
        }
      }
    });

    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Login handler with resilient multi-tier lookup (API -> cached/Firestore) and strict isolation
  const handleLogin = async (email: string) => {
    const normEmail = email.toLowerCase().trim();

    const applyAuthenticatedUser = async (activeUser: User, companyObj?: Company | null) => {
      const master = isMasterUser(activeUser);
      setAssets([]);
      setDepreciationSummary(null);
      setStatements([]);
      setCurrentUser(activeUser);
      currentUserRef.current = activeUser;

      let chosenComp: Company =
        companyObj && (master || companyObj.id !== 'comp-master' || activeUser.companyId === 'comp-master')
          ? companyObj
          : master
            ? DEFAULT_MASTER_COMPANY
            : createEmptyCompanyForUser(activeUser);

      setCurrentCompany(chosenComp);
      currentCompanyIdRef.current = chosenComp.id;
      if (!master) {
        setAllCompanies(chosenComp.id ? [chosenComp] : []);
        try {
          localStorage.removeItem('contsuite_cached_companies');
          localStorage.removeItem('contsuite_cached_users');
        } catch {}
      }

      try {
        localStorage.setItem('contsuite_logged_in', 'true');
        localStorage.setItem('contsuite_current_user', JSON.stringify(activeUser));
        if (chosenComp.id) {
          localStorage.setItem('contsuite_current_company', JSON.stringify(chosenComp));
        }
      } catch {}

      setIsAuthenticated(true);
      setActiveTab('home');
      await fetchCompaniesAndUsers(activeUser);
      showToast(`Bem-vindo ao ContSuite, ${activeUser.name}!`);
    };

    // 1. Try backend authentication
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normEmail }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.user) {
          await applyAuthenticatedUser(data.user, data.company);
          return;
        }
      }
    } catch (apiErr) {
      console.warn('Backend login attempt error:', apiErr);
    }

    // 2. Resilient fallback: lookup in Firestore, API users, and cached users
    let userCandidate: (User & { company?: Company }) | undefined = allUsers.find(
      u => u.email.toLowerCase().trim() === normEmail
    );

    if (!userCandidate) {
      try {
        const fUsers = await fetchUsersFromFirestore();
        userCandidate = fUsers.find(u => u.email.toLowerCase().trim() === normEmail);
      } catch {}
    }

    if (!userCandidate) {
      try {
        const usersRes = await fetch('/api/users', { cache: 'no-store' });
        const apiUsersList = await safeJson<User[]>(usersRes);
        if (apiUsersList) {
          userCandidate = apiUsersList.find(u => u.email.toLowerCase().trim() === normEmail);
        }
      } catch {}
    }

    if (!userCandidate) {
      try {
        const cached = localStorage.getItem('contsuite_cached_users');
        if (cached) {
          const parsed = JSON.parse(cached);
          userCandidate = parsed.find((u: any) => u.email.toLowerCase().trim() === normEmail);
        }
      } catch {}
    }

    if (userCandidate) {
      let comp: Company | undefined =
        allCompanies.find(c => c.id === userCandidate!.companyId) || (userCandidate as any).company;
      if (!comp && userCandidate.companyId) {
        try {
          const fComps = await fetchCompaniesFromFirestore();
          comp = fComps.find(c => c.id === userCandidate!.companyId);
        } catch {}
      }

      try {
        await fetch('/api/users/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user: userCandidate, company: comp }),
        });
      } catch {}

      const activeUser = { ...userCandidate, status: 'active' as const };
      await applyAuthenticatedUser(activeUser, comp);
      return;
    }

    throw new Error('Usuário ou e-mail não encontrado. Solicite convite ao Administrador (Rodrigo Bento).');
  };

  // Google Login / Logout handlers
  const handleGoogleSignIn = async () => {
    try {
      await loginWithGoogle();
      setIsAuthenticated(true);
      setActiveTab('home');
      localStorage.setItem('contsuite_logged_in', 'true');
    } catch (err: any) {
      console.error('Google Sign In error:', err);
      showToast(err.message || 'Erro ao conectar com Google', 'error');
      throw err;
    }
  };

  const handleLogout = async () => {
    try {
      await logoutFirebase();
    } catch (e) {
      // ignore
    }
    setIsAuthenticated(false);
    setActiveTab('home');
    setCurrentUser(EMPTY_USER);
    setCurrentCompany(createEmptyCompanyForUser());
    currentCompanyIdRef.current = '';
    setAllCompanies([]);
    setAllUsers([]);
    setAssets([]);
    setDepreciationSummary(null);
    setStatements([]);
    localStorage.removeItem('contsuite_logged_in');
    localStorage.removeItem('contsuite_current_user');
    localStorage.removeItem('contsuite_current_company');
    localStorage.removeItem('contsuite_cached_companies');
    localStorage.removeItem('contsuite_cached_users');
    localStorage.removeItem('contsuite_manual_ofx_job_v1');
    showToast('Sessão encerrada com sucesso.');
  };

  // Clear stale company data and reload whenever company changes
  useEffect(() => {
    if (isAuthenticated && currentCompany.id) {
      setAssets([]);
      setDepreciationSummary(null);
      setStatements([]);
      fetchAssets();
      fetchDepreciation();
      fetchStatements();
    }
  }, [isAuthenticated, currentCompany.id, fetchAssets, fetchDepreciation, fetchStatements]);

  // Handlers for switching company (Strictly Master Admin only)
  const handleSwitchCompany = (companyId: string) => {
    if (!isMasterUser(currentUser)) {
      showToast('Apenas o Usuário Master pode alternar entre empresas.', 'error');
      return;
    }
    const target = allCompanies.find(c => c.id === companyId);
    if (target) {
      setAssets([]);
      setDepreciationSummary(null);
      setStatements([]);
      currentCompanyIdRef.current = target.id;
      setCurrentCompany(target);
      showToast(`Contexto alterado para a empresa: ${target.fantasyName || target.name}`);
    }
  };

  // Handlers for switching user profile (Master Admin testing/support)
  const handleSwitchUser = async (user: User) => {
    setAssets([]);
    setDepreciationSummary(null);
    setStatements([]);
    setCurrentUser(user);
    currentUserRef.current = user;
    const allowedCompanies = filterCompaniesForUser(allCompanies, user);
    if (!isMasterUser(user)) {
      setAllCompanies(allowedCompanies);
    }
    const company =
      allowedCompanies.find(c => c.id === user.companyId) ||
      allowedCompanies[0] ||
      createEmptyCompanyForUser(user);
    currentCompanyIdRef.current = company.id;
    setCurrentCompany(company);
    if (!isMasterUser(user) && (activeTab === 'admin' || activeTab === 'database')) {
      setActiveTab('home');
    }
    await fetchCompaniesAndUsers(user);
    showToast(`Perfil alternado para: ${user.name} (${company?.fantasyName || 'Empresa'})`);
  };

  // Asset actions (Dual save to backend and Firebase Firestore)
  const handleSaveAsset = async (assetData: Partial<Asset>) => {
    const targetCompanyId = assetData.companyId || currentCompany.id;
    const payload = { ...assetData, companyId: targetCompanyId };

    if (assetToEdit) {
      const res = await fetch(`/api/assets/${assetToEdit.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Falha ao atualizar bem');
      const updated = await res.json();

      try {
        await saveAssetToFirestore(targetCompanyId, updated);
      } catch (e) {
        console.warn('Firestore sync asset warning:', e);
      }
      showToast('Bem patrimonial atualizado e salvo no Firebase!');
    } else {
      const res = await fetch('/api/assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Falha ao cadastrar bem');
      }
      const created = await res.json();

      try {
        await saveAssetToFirestore(targetCompanyId, created);
      } catch (e) {
        console.warn('Firestore sync asset warning:', e);
      }
      showToast('Novo bem imobilizado cadastrado com sucesso!');
    }
    await fetchAssets();
    await fetchDepreciation();
    setAssetToEdit(null);
  };

  const handleDeleteAsset = async (id: string) => {
    const targetAsset = assets.find((a) => a.id === id);
    const targetCompanyId = targetAsset?.companyId || currentCompany.id;

    // 1. Optimistic local removal + tombstone so UI responds cleanly and never resurrects
    setAssets((prev) => prev.filter((a) => a.id !== id));
    if (targetCompanyId) {
      try {
        const cacheKey = `contsuite_cached_assets_${targetCompanyId}`;
        const raw = localStorage.getItem(cacheKey);
        if (raw) {
          const next = (JSON.parse(raw) as Asset[]).filter((a) => a.id !== id);
          localStorage.setItem(cacheKey, JSON.stringify(next));
        }
        const delKey = `contsuite_deleted_assets_${targetCompanyId}`;
        const rawDel = localStorage.getItem(delKey);
        const delArr: string[] = rawDel ? JSON.parse(rawDel) : [];
        if (!delArr.includes(id)) {
          localStorage.setItem(delKey, JSON.stringify([id, ...delArr].slice(0, 300)));
        }
      } catch {}
    }

    try {
      const res = await fetch(`/api/assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Falha ao excluir ativo no servidor');
      }

      if (targetCompanyId) {
        try {
          await deleteAssetFromFirestore(targetCompanyId, id);
        } catch (e) {
          console.warn('Firestore delete asset warning:', e);
        }
      }
      showToast('Ativo excluído definitivamente do inventário e do Firebase.');
      await fetchAssets();
      await fetchDepreciation();
    } catch (err: any) {
      showToast(err.message || 'Erro ao excluir ativo', 'error');
      await fetchAssets();
    }
  };

  const handleSaveAssetsBatch = async (assetsData: Partial<Asset>[]) => {
    if (!Array.isArray(assetsData) || assetsData.length === 0) return;
    const targetCompanyId = currentCompany.id;
    const prepared = assetsData.map((a) => ({
      ...a,
      companyId: a.companyId || targetCompanyId,
    }));

    const res = await fetch('/api/assets/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId: targetCompanyId, assets: prepared }),
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || 'Falha ao cadastrar bens em lote');
    }
    const data = await res.json();
    const createdAssets: Asset[] = Array.isArray(data?.assets) ? data.assets : [];

    // Sync created assets to Firestore in concurrent chunks of 10
    for (let i = 0; i < createdAssets.length; i += 10) {
      const chunk = createdAssets.slice(i, i + 10);
      await Promise.allSettled(
        chunk.map((item) => saveAssetToFirestore(item.companyId || targetCompanyId, item))
      );
    }

    await fetchAssets();
    await fetchDepreciation();
    showToast(`${createdAssets.length} bem(ns) cadastrado(s) em lote com sucesso!`);
  };

  const handleDeleteAssetsBatch = async (ids: string[]) => {
    const cleanIds = Array.from(new Set((ids || []).filter(Boolean)));
    if (cleanIds.length === 0) return;
    const idSet = new Set(cleanIds);

    const affectedCompanies = new Set<string>();
    assets.forEach((a) => {
      if (idSet.has(a.id) && a.companyId) {
        affectedCompanies.add(a.companyId);
      }
    });
    if (currentCompany.id) {
      affectedCompanies.add(currentCompany.id);
    }

    // 1. Optimistic local removal + tombstones per company
    setAssets((prev) => prev.filter((a) => !idSet.has(a.id)));
    affectedCompanies.forEach((compId) => {
      try {
        const cacheKey = `contsuite_cached_assets_${compId}`;
        const raw = localStorage.getItem(cacheKey);
        if (raw) {
          const next = (JSON.parse(raw) as Asset[]).filter((a) => !idSet.has(a.id));
          localStorage.setItem(cacheKey, JSON.stringify(next));
        }
        const delKey = `contsuite_deleted_assets_${compId}`;
        const rawDel = localStorage.getItem(delKey);
        const delArr: string[] = rawDel ? JSON.parse(rawDel) : [];
        const mergedDel = Array.from(new Set([...cleanIds, ...delArr])).slice(0, 1000);
        localStorage.setItem(delKey, JSON.stringify(mergedDel));
      } catch {}
    });

    try {
      const res = await fetch('/api/assets/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: cleanIds }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Falha ao excluir bens em lote no servidor');
      }

      // 2. Delete from Firestore across affected companies in parallel chunks
      for (const compId of affectedCompanies) {
        for (let i = 0; i < cleanIds.length; i += 10) {
          const chunk = cleanIds.slice(i, i + 10);
          await Promise.allSettled(
            chunk.map((assetId) => deleteAssetFromFirestore(compId, assetId))
          );
        }
      }

      showToast(`${cleanIds.length} bem(ns) excluído(s) definitivamente do inventário e do Firebase.`);
      await fetchAssets();
      await fetchDepreciation();
    } catch (err: any) {
      showToast(err.message || 'Erro ao excluir bens em lote', 'error');
      await fetchAssets();
    }
  };

  const handleUpdateAssetStatus = async (id: string, status: Asset['status'], notes?: string) => {
    try {
      const res = await fetch(`/api/assets/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, notes }),
      });
      if (!res.ok) throw new Error('Falha ao alterar status');
      const updated = (await res.json()) as Asset;
      try {
        await saveAssetToFirestore(updated.companyId || currentCompany.id, updated);
      } catch (e) {
        console.warn('Firestore update asset status warning:', e);
      }
      showToast(`Status do bem alterado para: ${status}`);
      await fetchAssets();
      await fetchDepreciation();
    } catch (err: any) {
      showToast(err.message || 'Erro ao atualizar status', 'error');
    }
  };

  // Invite user action (Optimistic UI + API + Firestore + LocalStorage)
  const handleInviteUser = async (payload: {
    name: string;
    email: string;
    role: 'admin' | 'accountant' | 'client';
    companyName?: string;
    cnpj?: string;
    existingCompanyId?: string;
    copyContSuite?: boolean;
    copyAdmin?: boolean;
    extraCc?: string;
  }) => {
    const res = await fetch('/api/users/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Falha ao convidar usuário');
    }

    const newUserWithCompany = {
      ...data.user,
      company: data.company,
    };

    // 1. Optimistically update local users state immediately so it renders without delay
    setAllUsers(prev => {
      const filtered = prev.filter(u => u.email.toLowerCase() !== payload.email.toLowerCase());
      const updated = [newUserWithCompany, ...filtered];
      try {
        localStorage.setItem('contsuite_cached_users', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (data.company) {
      setAllCompanies(prev => {
        const filtered = prev.filter(c => c.id !== data.company.id);
        const updated = [...filtered, data.company];
        try {
          localStorage.setItem('contsuite_cached_companies', JSON.stringify(updated));
        } catch {}
        return updated;
      });
    }

    // 2. Dual persist to Firebase Firestore
    try {
      if (data.company) {
        await saveCompanyToFirestore(data.company);
      }
      await syncUserToFirestore(data.user);
    } catch (fErr) {
      console.warn('Could not sync invited user to Firestore:', fErr);
    }

    // 3. Re-fetch in background
    await fetchCompaniesAndUsers();
    if (data.directDelivery?.sent) {
      const ccLabel = Array.isArray(data.ccList) && data.ccList.length > 0 ? ` com cópia para ${data.ccList.join(', ')}` : '';
      showToast(`Convite enviado para ${data.user.email}${ccLabel}!`);
    } else {
      showToast(`Convite gerado para ${data.user.email}! Confira os detalhes e opções de envio.`);
    }
    return { user: data.user, emailPreview: data.emailPreview };
  };

  // Update user status (e.g. activate pending invitation)
  const handleUpdateUserStatus = async (userId: string, newStatus: 'active' | 'pending') => {
    try {
      const res = await fetch(`/api/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      await safeJson<User>(res);
      
      setAllUsers(prev => {
        const next = prev.map(u => u.id === userId ? { ...u, status: newStatus } : u);
        try {
          localStorage.setItem('contsuite_cached_users', JSON.stringify(next));
        } catch {}
        return next;
      });

      const target = allUsers.find(u => u.id === userId);
      if (target) {
        try {
          await syncUserToFirestore({ ...target, status: newStatus });
        } catch (e) {
          console.warn('Error syncing status to Firestore:', e);
        }
      }

      showToast(`Status do usuário alterado para ${newStatus === 'active' ? 'Ativo' : 'Aguardando Convite'}`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao atualizar status', 'error');
    }
  };

  // Delete user or cancel invitation (Multi-layer cleanup: API + Firestore + LocalStorage)
  const handleDeleteUser = async (userId: string) => {
    try {
      try {
        await fetch(`/api/users/${userId}`, { method: 'DELETE' });
      } catch (apiErr) {
        console.warn('API delete user warning:', apiErr);
      }

      try {
        await deleteUserFromFirestore(userId);
      } catch (fErr) {
        console.warn('Firestore delete user warning:', fErr);
      }

      setAllUsers(prev => {
        const next = prev.filter(u => u.id !== userId && u.email !== userId);
        try {
          localStorage.setItem('contsuite_cached_users', JSON.stringify(next));
        } catch {}
        return next;
      });
      showToast('Convite / Usuário excluído com sucesso!');
    } catch (err: any) {
      showToast(err.message || 'Erro ao remover usuário', 'error');
    }
  };

  // Resend invitation with configurable CC copy (ContSuite, Rodrigo Bento, and optional extra email)
  const handleResendInvite = async (
    userId: string,
    copyOptions?: { copyContSuite?: boolean; copyAdmin?: boolean; extraCc?: string }
  ) => {
    try {
      const targetUser = allUsers.find(u => u.id === userId || u.email === userId);
      const res = await fetch(`/api/users/${userId}/resend-invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user: targetUser,
          adminEmail: 'rodrigobento1979@gmail.com',
          copyContSuite: copyOptions?.copyContSuite ?? true,
          copyAdmin: copyOptions?.copyAdmin ?? true,
          extraCc: copyOptions?.extraCc || '',
        }),
      });
      const data = await safeJson<any>(res);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Falha ao reenviar convite');

      setAllUsers(prev => {
        const next = prev.map(u => (u.id === userId || u.email === userId) ? { ...u, ...data.user } : u);
        try {
          localStorage.setItem('contsuite_cached_users', JSON.stringify(next));
        } catch {}
        return next;
      });

      if (data.user) {
        try {
          await syncUserToFirestore(data.user);
        } catch {}
      }

      const ccLabel = Array.isArray(data.ccList) && data.ccList.length > 0
        ? ` com cópia para ${data.ccList.join(', ')}`
        : '';
      if (data.directDelivery?.sent) {
        showToast(`Convite reenviado para ${data.user.email}${ccLabel}!`);
      } else {
        showToast(`Convite atualizado para ${data.user.email}${ccLabel} (verifique o SMTP no modal).`, 'error');
      }
      return data;
    } catch (err: any) {
      showToast(err.message || 'Erro ao reenviar convite', 'error');
      throw err;
    }
  };

  // Save or update company (always anchored to Master Admin Rodrigo Bento and tracking creator user)
  const handleSaveCompany = async (companyData: Partial<Company>) => {
    if (companyToEdit) {
      const res = await fetch(`/api/companies/${companyToEdit.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...companyData,
          adminEmail: companyToEdit.adminEmail || 'rodrigobento1979@gmail.com',
          adminName: companyToEdit.adminName || 'Rodrigo Bento',
        }),
      });
      if (!res.ok) throw new Error('Falha ao atualizar empresa');
      const updatedComp = await res.json();
      await fetchCompaniesAndUsers();
      if (currentCompany.id === updatedComp.id) {
        setCurrentCompany(updatedComp);
      }
      try {
        await saveCompanyToFirestore(updatedComp);
      } catch (e) {
        console.warn('Firestore update company warning:', e);
      }
      showToast(`Empresa "${updatedComp.fantasyName || updatedComp.name}" atualizada com sucesso!`);
    } else {
      const res = await fetch('/api/companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...companyData,
          adminEmail: 'rodrigobento1979@gmail.com',
          adminName: 'Rodrigo Bento',
          createdByUserId: currentUser.id,
          createdByEmail: currentUser.email,
          createdByName: currentUser.name,
        }),
      });
      if (!res.ok) throw new Error('Falha ao cadastrar empresa');
      const newComp = await res.json();

      currentCompanyIdRef.current = newComp.id;
      setCurrentCompany(newComp);
      if (!isMasterUser(currentUser) && !currentUser.companyId) {
        const updatedUser = { ...currentUser, companyId: newComp.id };
        setCurrentUser(updatedUser);
        syncUserToFirestore(updatedUser).catch(() => {});
      }

      try {
        await saveCompanyToFirestore(newComp);
      } catch (e) {
        console.warn('Firestore save company warning:', e);
      }
      await fetchCompaniesAndUsers();
      showToast(`Empresa "${newComp.fantasyName || newComp.name}" cadastrada com sucesso!`);
    }
  };

  // If not logged in, render the clean Login Screen first
  if (!isAuthenticated) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        onGoogleSignIn={handleGoogleSignIn}
        allCompanies={allCompanies}
      />
    );
  }

  return (
    <OfxAgentProvider
      currentUser={currentUser}
      currentCompany={currentCompany}
      allCompanies={allCompanies}
      onStatementsChanged={fetchStatements}
      onStatementCreated={handleStatementCreated}
      showToast={showToast}
    >
      <div className="min-h-[100dvh] bg-slate-100/70 text-slate-900 flex font-sans antialiased w-full overflow-x-clip">
        {/* Toast notification */}
        {toastMessage && (
          <div className="print:hidden fixed bottom-4 left-3 right-3 sm:left-auto sm:bottom-5 sm:right-5 sm:max-w-md z-[90] flex items-center gap-2 px-4 py-3 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-2xl border border-slate-700 animate-in fade-in slide-in-from-bottom-5">
            {toastMessage.type === 'success' ? (
              <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span className="min-w-0 break-words">{toastMessage.text}</span>
          </div>
        )}

        {/* Desktop Left Sidebar: Sticky to viewport while main content scrolls with browser */}
        <div className="hidden md:flex shrink-0 sticky top-0 h-screen z-30 print:hidden">
          <Sidebar
            currentUser={currentUser}
            currentCompany={currentCompany}
            activeTab={activeTab}
            setActiveTab={(tab) => {
              setActiveTab(tab);
              setIsMobileSidebarOpen(false);
            }}
            onOpenCompanyModal={handleOpenNewCompanyModal}
            onOpenUserModal={() => setIsUserModalOpen(true)}
            onOpenHelpModal={() => setIsHelpModalOpen(true)}
            onOpenScanner={() => setIsScannerModalOpen(true)}
            onLogout={handleLogout}
          />
        </div>

      {/* Mobile Sidebar Overlay Drawer */}
      {isMobileSidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex animate-in fade-in">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
          <div className="relative z-10 w-64 h-[100dvh] flex shadow-2xl">
            <Sidebar
              currentUser={currentUser}
              currentCompany={currentCompany}
              activeTab={activeTab}
              setActiveTab={(tab) => {
                setActiveTab(tab);
                setIsMobileSidebarOpen(false);
              }}
              onOpenCompanyModal={() => {
                handleOpenNewCompanyModal();
                setIsMobileSidebarOpen(false);
              }}
              onOpenUserModal={() => {
                setIsUserModalOpen(true);
                setIsMobileSidebarOpen(false);
              }}
              onOpenHelpModal={() => {
                setIsHelpModalOpen(true);
                setIsMobileSidebarOpen(false);
              }}
              onOpenScanner={() => {
                setIsScannerModalOpen(true);
                setIsMobileSidebarOpen(false);
              }}
              onLogout={handleLogout}
            />
          </div>
        </div>
      )}

      {/* Right Column: Uses native browser window scroll at the exact right edge of the screen */}
      <div className="flex-1 flex flex-col min-w-0 min-h-[100dvh] w-full">
        <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-slate-200 print:hidden">
          <Header
            currentUser={currentUser}
            currentCompany={currentCompany}
            allCompanies={allCompanies}
            activeTab={activeTab}
            onSwitchCompany={handleSwitchCompany}
            onOpenUserModal={() => setIsUserModalOpen(true)}
            onLogout={handleLogout}
            onToggleMobileMenu={() => setIsMobileSidebarOpen(true)}
          />
        </div>

        {/* Main Content Area - Natural height, zero internal scrollbar, zero horizontal overflow */}
        <main className="flex-1 max-w-6xl w-full mx-auto p-3.5 sm:p-5 lg:p-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500 gap-2.5">
              <Loader2 className="w-7 h-7 animate-spin text-[#00897b]" />
              <p className="text-xs font-semibold">Carregando ambiente ContSuite...</p>
            </div>
          ) : (
            <>
              {/* 1. Unpolluted Home Screen with Interactive AI Guide Agent */}
              {activeTab === 'home' && (
                <AiGuideHomeView
                  currentUser={currentUser}
                  currentCompany={currentCompany}
                  onNavigate={(tab) => setActiveTab(tab)}
                  onOpenCompanyModal={handleOpenNewCompanyModal}
                />
              )}

              {/* 2. Cadastros: Carteira de Empresas */}
              {activeTab === 'companies' && (
                <CompaniesView
                  currentCompany={currentCompany}
                  allCompanies={allCompanies}
                  allUsers={allUsers}
                  currentUser={currentUser}
                  onSelectCompany={(comp) => handleSwitchCompany(comp.id)}
                  onQuickNavigate={(comp, tab) => {
                    handleSwitchCompany(comp.id);
                    setActiveTab(tab);
                  }}
                  onRefreshCompanies={fetchCompaniesAndUsers}
                  onOpenNewCompanyModal={() => {
                    setCompanyToEdit(null);
                    setCompanyPrefill(null);
                    setIsCompanyModalOpen(true);
                  }}
                  onEditCompany={(comp) => {
                    setCompanyToEdit(comp);
                    setCompanyPrefill(null);
                    setIsCompanyModalOpen(true);
                  }}
                />
              )}

              {/* 3. Ativo Imobilizado Unificado (Inventário, Depreciação Mensal/Trimestral/Anual, Projeção, Baixas e Integração NG/Domínio) */}
              {(activeTab === 'assets' || activeTab === 'depreciation') && (
                <AssetsView
                  assets={assets}
                  currentCompany={currentCompany}
                  initialSubTab={activeTab === 'depreciation' ? 'depreciacao' : 'inventario'}
                  onOpenNewAsset={() => {
                    setAssetToEdit(null);
                    setIsAssetModalOpen(true);
                  }}
                  onOpenSmartImport={() => setIsAssetSmartImportOpen(true)}
                  onEditAsset={(asset) => {
                    setAssetToEdit(asset);
                    setIsAssetModalOpen(true);
                  }}
                  onDeleteAsset={handleDeleteAsset}
                  onDeleteAssetsBatch={handleDeleteAssetsBatch}
                  onUpdateAssetStatus={handleUpdateAssetStatus}
                  onAssetUpdated={async (updatedAsset) => {
                    try {
                      await saveAssetToFirestore(updatedAsset.companyId || currentCompany.id, updatedAsset);
                    } catch (e) {
                      console.warn('Firestore disposal sync warning:', e);
                    }
                  }}
                  onRefreshAssets={fetchAssets}
                />
              )}

              {/* 4. Streamlined Conversor OFX com IA */}
              {activeTab === 'ofx' && (
                <OfxConverterView
                  currentCompany={currentCompany}
                  allCompanies={allCompanies}
                  onOpenCompanyModalWithData={handleOpenCompanyModalWithPrefill}
                  onSelectCompany={handleSwitchCompany}
                  historyStatements={statements}
                  onRefreshHistory={fetchStatements}
                  onStatementDeleted={handleStatementDeleted}
                  initialFile={pendingOfxFile}
                  onConsumeInitialFile={() => setPendingOfxFile(null)}
                />
              )}

              {/* 4b. Ferramentas > Arquivos (Documentos Contábeis em Kanban & Lista) */}
              {activeTab === 'documents' && (
                <DocumentsView
                  currentUser={currentUser}
                  currentCompany={currentCompany}
                  allCompanies={allCompanies}
                  onSelectCompany={handleSwitchCompany}
                  onOpenInOfxConverter={(file) => {
                    setPendingOfxFile(file);
                    setActiveTab('ofx');
                  }}
                  onNavigateToOfx={() => setActiveTab('ofx')}
                  showToast={showToast}
                />
              )}

              {/* 5. Plano de Contas & Parâmetros */}
              {activeTab === 'accounts' && (
                <ChartOfAccountsView
                  currentCompany={currentCompany}
                  allCompanies={allCompanies}
                />
              )}

              {/* 6. Controle Financeiro de Honorários Contábeis */}
              {activeTab === 'fees' && (
                <HonorariosView
                  currentUser={currentUser}
                  currentCompany={currentCompany}
                  allCompanies={allCompanies}
                  showToast={showToast}
                />
              )}

              {/* 6b. Ferramentas > Escala de Folgas */}
              {activeTab === 'escala' && (
                <EscalaView currentCompany={currentCompany} />
              )}

              {/* 7. Gestão de Banco de Dados, Backups & Limpeza (Master Admin Only) */}
              {activeTab === 'database' && isMasterUser(currentUser) && (
                <DatabaseView
                  currentUser={currentUser}
                  currentCompany={currentCompany}
                  onDataChanged={async () => {
                    await fetchCompaniesAndUsers();
                    await fetchAssets();
                    await fetchDepreciation();
                    await fetchStatements();
                  }}
                  showToast={showToast}
                />
              )}

              {/* 8. Gestão de Usuários & Convites (Master Admin Only) */}
              {activeTab === 'admin' && isMasterUser(currentUser) && (
                <AdminUsersView
                  currentUser={currentUser}
                  allUsers={allUsers}
                  allCompanies={allCompanies}
                  onInviteUser={handleInviteUser}
                  onSwitchUserContext={(userId) => {
                    const targetUser = allUsers.find(u => u.id === userId);
                    if (targetUser) handleSwitchUser(targetUser);
                  }}
                  onRefreshUsers={fetchCompaniesAndUsers}
                  onUpdateUserStatus={handleUpdateUserStatus}
                  onDeleteUser={handleDeleteUser}
                  onResendInvite={handleResendInvite}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Asset Modal */}
      <AssetModal
        isOpen={isAssetModalOpen}
        onClose={() => {
          setIsAssetModalOpen(false);
          setAssetToEdit(null);
        }}
        onSave={handleSaveAsset}
        assetToEdit={assetToEdit}
        company={currentCompany}
      />

      {/* Asset Smart Import Modal */}
      <AssetSmartImportModal
        isOpen={isAssetSmartImportOpen}
        onClose={() => setIsAssetSmartImportOpen(false)}
        currentCompany={currentCompany}
        onSaveAsset={handleSaveAsset}
        onSaveAssetsBatch={handleSaveAssetsBatch}
        showToast={showToast}
      />

      {/* User Profile / Testing Modal */}
      <UserProfileModal
        isOpen={isUserModalOpen}
        onClose={() => setIsUserModalOpen(false)}
        currentUser={currentUser}
        currentCompany={currentCompany}
        allUsers={allUsers}
        onSelectUser={handleSwitchUser}
      />

      {/* New Company Modal */}
      <CompanyModal
        isOpen={isCompanyModalOpen}
        onClose={() => {
          setIsCompanyModalOpen(false);
          setCompanyPrefill(null);
          setCompanyToEdit(null);
        }}
        onSave={async (data) => {
          await handleSaveCompany(data);
          setCompanyPrefill(null);
          setCompanyToEdit(null);
        }}
        adminEmail={currentUser.email}
        prefillData={companyPrefill}
        companyToEdit={companyToEdit}
      />

      {/* Help Center & Changelog Modal (v1.3) */}
      <HelpCenterModal
        isOpen={isHelpModalOpen}
        onClose={() => setIsHelpModalOpen(false)}
        onNavigate={(tab) => setActiveTab(tab)}
        isAdmin={isMasterUser(currentUser)}
      />

      {/* Document Scanner / Camera Modal */}
      <DocumentScannerModal
        isOpen={isScannerModalOpen}
        onClose={() => setIsScannerModalOpen(false)}
        currentUser={currentUser}
        currentCompany={currentCompany}
        allCompanies={allCompanies}
        showToast={showToast}
        onDocumentSaved={(doc) => {
          if (activeTab !== 'documents') setActiveTab('documents');
        }}
      />
      </div>
    </OfxAgentProvider>
  );
}
