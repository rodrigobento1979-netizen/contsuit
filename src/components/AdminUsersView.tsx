import React, { useState, useEffect } from 'react';
import { 
  Users, 
  UserPlus, 
  Mail, 
  Building2, 
  ShieldCheck, 
  Copy, 
  Check, 
  CheckCircle2, 
  Clock, 
  Eye, 
  AlertCircle,
  Search,
  Filter,
  X,
  Send,
  Briefcase,
  KeyRound,
  Lock,
  RotateCw,
  Trash2,
  ExternalLink,
  ChevronRight,
  Settings,
  HelpCircle,
  Inbox
} from 'lucide-react';
import { User, Company } from '../types';
import { saveEmailSettingToFirestore, fetchEmailSettingsFromFirestore } from '../firebase/service';

export interface InviteCopyOptions {
  copyContSuite?: boolean;
  copyAdmin?: boolean;
  extraCc?: string;
}

interface AdminUsersViewProps {
  currentUser: User;
  allUsers: (User & { company?: Company })[];
  allCompanies: Company[];
  onInviteUser: (payload: {
    name: string;
    email: string;
    role: 'admin' | 'accountant' | 'client';
    companyName?: string;
    cnpj?: string;
    existingCompanyId?: string;
    copyContSuite?: boolean;
    copyAdmin?: boolean;
    extraCc?: string;
  }) => Promise<{ user: User; emailPreview: any }>;
  onSwitchUserContext: (userId: string) => void;
  onRefreshUsers: () => void;
  onUpdateUserStatus?: (userId: string, newStatus: 'active' | 'pending') => Promise<void>;
  onDeleteUser?: (userId: string) => Promise<void>;
  onResendInvite?: (userId: string, copyOptions?: InviteCopyOptions) => Promise<{ user: User; emailPreview: any }>;
}

export const AdminUsersView: React.FC<AdminUsersViewProps> = ({
  currentUser,
  allUsers,
  allCompanies,
  onInviteUser,
  onSwitchUserContext,
  onRefreshUsers,
  onUpdateUserStatus,
  onDeleteUser,
  onResendInvite,
}) => {
  // Tabs: 'users' (Todos), 'pending' (Aguardando Convite), 'companies' (Carteira)
  const [activeSubTab, setActiveSubTab] = useState<'users' | 'pending' | 'companies'>('users');
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending'>('all');

  // Modal for inviting user (replaces the cramped side column)
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'accountant' | 'client'>('client');
  const [companyOption, setCompanyOption] = useState<'new' | 'existing'>('existing');
  const [existingCompanyId, setExistingCompanyId] = useState<string>(allCompanies[0]?.id || '');
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanyCnpj, setNewCompanyCnpj] = useState('');
  const [copyContSuite, setCopyContSuite] = useState(true);
  const [copyAdmin, setCopyAdmin] = useState(true);
  const [extraCc, setExtraCc] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [emailModalData, setEmailModalData] = useState<any | null>(null);
  const [previewUserId, setPreviewUserId] = useState<string | null>(null);
  const [previewCopyContSuite, setPreviewCopyContSuite] = useState(true);
  const [previewCopyAdmin, setPreviewCopyAdmin] = useState(true);
  const [previewExtraCc, setPreviewExtraCc] = useState('');
  const [previewSending, setPreviewSending] = useState(false);
  const [previewActionFeedback, setPreviewActionFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);

  // SMTP Direct Email Dispatch State
  const [showSmtpModal, setShowSmtpModal] = useState(false);
  const [emailModalTab, setEmailModalTab] = useState<'smtp' | 'imap'>('smtp');
  const [smtpHost, setSmtpHost] = useState('smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUser, setSmtpUser] = useState('rodrigobento1979@gmail.com');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpPassHint, setSmtpPassHint] = useState('');
  const [smtpFromName, setSmtpFromName] = useState('ContSuite Contábil - Rodrigo Bento');
  const [smtpFromEmail, setSmtpFromEmail] = useState('');
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpSaving, setSmtpSaving] = useState(false);
  const [smtpStatusMessage, setSmtpStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showSmtpHelpModal, setShowSmtpHelpModal] = useState(false);

  // IMAP Automatic Inbox Ingestion State (contsuitesistemas@gmail.com)
  const [imapEnabled, setImapEnabled] = useState(true);
  const [imapHost, setImapHost] = useState('imap.gmail.com');
  const [imapPort, setImapPort] = useState('993');
  const [imapUser, setImapUser] = useState('contsuitesistemas@gmail.com');
  const [imapPass, setImapPass] = useState('');
  const [imapPassHint, setImapPassHint] = useState('');
  const [imapAutoOfx, setImapAutoOfx] = useState(true);
  const [imapConfigured, setImapConfigured] = useState(false);
  const [imapLastInfo, setImapLastInfo] = useState<string>('');
  const [imapSaving, setImapSaving] = useState(false);
  const [imapStatusMessage, setImapStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadEmailSettings = async () => {
    let apiSmtpConfigured = false;
    let apiImapConfigured = false;

    try {
      const [smtpRes, imapRes] = await Promise.all([
        fetch('/api/email/settings', { cache: 'no-store' }),
        fetch('/api/email/inbox-settings', { cache: 'no-store' }),
      ]);
      const d = await smtpRes.json().catch(() => null);
      if (d && (d.configured || d.hasPassword)) {
        apiSmtpConfigured = true;
        setSmtpConfigured(true);
        if (d.host) setSmtpHost(d.host);
        if (d.port) setSmtpPort(String(d.port));
        if (d.secure !== undefined) setSmtpSecure(Boolean(d.secure));
        if (d.user) setSmtpUser(d.user);
        if (d.fromName) setSmtpFromName(d.fromName);
        if (d.fromEmail) setSmtpFromEmail(d.fromEmail);
        if (d.passHint) setSmtpPassHint(d.passHint);
      }
      const im = await imapRes.json().catch(() => null);
      if (im) {
        apiImapConfigured = Boolean(im.configured || im.hasPassword);
        setImapConfigured(apiImapConfigured);
        if (im.enabled !== undefined) setImapEnabled(Boolean(im.enabled));
        if (im.host) setImapHost(im.host);
        if (im.port) setImapPort(String(im.port));
        if (im.user) setImapUser(im.user);
        if (im.autoTriggerOfx !== undefined) setImapAutoOfx(Boolean(im.autoTriggerOfx));
        if (im.lastMessage) setImapLastInfo(im.lastMessage);
        if (im.passHint) setImapPassHint(im.passHint);
      }
    } catch {}

    // If backend memory/disk restarted cleanly, hydrate from Firestore automatically
    if (!apiSmtpConfigured || !apiImapConfigured) {
      try {
        const cloud = await fetchEmailSettingsFromFirestore();
        if (cloud.smtp || cloud.imap) {
          await fetch('/api/email/sync-settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              adminEmail: currentUser.email,
              smtp: cloud.smtp,
              imap: cloud.imap,
            }),
          });
          if (!apiSmtpConfigured && cloud.smtp?.pass) {
            setSmtpConfigured(true);
            setSmtpHost(cloud.smtp.host);
            setSmtpPort(String(cloud.smtp.port));
            setSmtpSecure(Boolean(cloud.smtp.secure));
            setSmtpUser(cloud.smtp.user);
            if (cloud.smtp.fromName) setSmtpFromName(cloud.smtp.fromName);
            if (cloud.smtp.fromEmail) setSmtpFromEmail(cloud.smtp.fromEmail);
            setSmtpPassHint(`•••• •••• •••• ${cloud.smtp.pass.slice(-4)}`);
          }
          if (!apiImapConfigured && cloud.imap?.pass) {
            setImapConfigured(true);
            setImapEnabled(Boolean(cloud.imap.enabled));
            setImapHost(cloud.imap.host);
            setImapPort(String(cloud.imap.port));
            setImapUser(cloud.imap.user);
            if (cloud.imap.autoTriggerOfx !== undefined) setImapAutoOfx(Boolean(cloud.imap.autoTriggerOfx));
            setImapPassHint(`•••• •••• •••• ${cloud.imap.pass.slice(-4)}`);
          }
        }
      } catch {}
    }
  };

  useEffect(() => {
    loadEmailSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (showSmtpModal) {
      loadEmailSettings();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSmtpModal]);

  const handleSaveSmtp = async (testNow: boolean = false) => {
    if (!smtpHost.trim() || !smtpUser.trim() || (!smtpPass.trim() && !smtpConfigured)) {
      setSmtpStatusMessage({ type: 'error', text: 'Preencha o Host SMTP, o Usuário e a Senha de Aplicativo.' });
      return;
    }
    setSmtpSaving(true);
    setSmtpStatusMessage(null);
    const typedPass = smtpPass.trim();
    const numericPort = Number(smtpPort) || 587;
    try {
      const res = await fetch('/api/email/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: smtpHost.trim(),
          port: numericPort,
          secure: numericPort === 465 ? true : smtpSecure,
          user: smtpUser.trim(),
          pass: typedPass || '__KEEP__',
          fromName: smtpFromName.trim(),
          fromEmail: smtpFromEmail.trim() || smtpUser.trim(),
          testNow,
        }),
      });
      const data = await res.json();

      if (data?.saved) {
        setSmtpConfigured(true);
        if (data.passHint) setSmtpPassHint(data.passHint);
        if (typedPass) {
          setSmtpPass('');
          try {
            const cleanCloudPass = smtpHost.toLowerCase().includes('gmail') || smtpUser.toLowerCase().endsWith('@gmail.com')
              ? typedPass.replace(/\s+/g, '')
              : typedPass;
            await saveEmailSettingToFirestore('email_smtp', {
              enabled: true,
              host: smtpHost.trim(),
              port: numericPort,
              secure: numericPort === 465 ? true : smtpSecure,
              user: smtpUser.trim(),
              pass: cleanCloudPass,
              fromName: smtpFromName.trim() || 'ContSuite Contábil',
              fromEmail: smtpFromEmail.trim() || smtpUser.trim(),
              updatedBy: currentUser.email,
            });
          } catch {}
        }
      }

      if (!res.ok) {
        const prefix = data?.saved
          ? 'Configuração e Senha de App salvas! Porém o teste retornou: '
          : '';
        throw new Error(prefix + (data.error || 'Falha ao validar configurações de e-mail.'));
      }

      setSmtpStatusMessage({
        type: 'success',
        text: data.testResult?.message || data.message || 'Configurações de e-mail e Senha de App salvas com sucesso!',
      });
    } catch (err: any) {
      setSmtpStatusMessage({ type: 'error', text: err.message || 'Erro ao conectar ou salvar servidor SMTP.' });
    } finally {
      setSmtpSaving(false);
    }
  };

  const handleSaveImap = async (testNow: boolean = false, syncNow: boolean = false) => {
    if (!imapHost.trim() || !imapUser.trim() || (!imapPass.trim() && !imapConfigured)) {
      setImapStatusMessage({
        type: 'error',
        text: 'Preencha o Servidor IMAP, o E-mail (contsuitesistemas@gmail.com) e a Senha de App.',
      });
      return;
    }
    setImapSaving(true);
    setImapStatusMessage(null);
    const typedPass = imapPass.trim();
    const numericPort = Number(imapPort) || 993;
    try {
      const res = await fetch('/api/email/inbox-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: imapEnabled,
          host: imapHost.trim(),
          port: numericPort,
          secure: numericPort !== 143,
          user: imapUser.trim(),
          pass: typedPass || '__KEEP__',
          autoTriggerOfx: imapAutoOfx,
          testNow,
          syncNow,
        }),
      });
      const data = await res.json();

      if (data?.saved) {
        setImapConfigured(true);
        if (data.passHint) setImapPassHint(data.passHint);
        if (typedPass) {
          setImapPass('');
          try {
            const cleanCloudPass = imapHost.toLowerCase().includes('gmail') || imapUser.toLowerCase().endsWith('@gmail.com')
              ? typedPass.replace(/\s+/g, '')
              : typedPass;
            await saveEmailSettingToFirestore('email_imap', {
              enabled: imapEnabled,
              host: imapHost.trim(),
              port: numericPort,
              secure: numericPort !== 143,
              user: imapUser.trim(),
              pass: cleanCloudPass,
              autoTriggerOfx: imapAutoOfx,
              pollIntervalSeconds: 60,
              updatedBy: currentUser.email,
            });
          } catch {}
        }
      }

      if (!res.ok) {
        if (data?.error) setImapLastInfo(data.error);
        const prefix = data?.saved
          ? 'Senha de App e dados IMAP salvos no sistema! Porém o teste falhou: '
          : '';
        throw new Error(prefix + (data.error || 'Falha ao conectar caixa de e-mail IMAP.'));
      }

      if (data.message) setImapLastInfo(data.message);
      setImapStatusMessage({
        type: 'success',
        text: data.message || 'Configurações IMAP e Senha de App salvas com sucesso!',
      });
    } catch (err: any) {
      setImapStatusMessage({
        type: 'error',
        text: err.message || 'Erro ao salvar ou validar recebimento automático via IMAP.',
      });
    } finally {
      setImapSaving(false);
    }
  };

  // Simulation Password Challenge State
  const [passwordTargetUser, setPasswordTargetUser] = useState<(User & { company?: Company }) | null>(null);
  const [switchPassword, setSwitchPassword] = useState('');
  const [switchError, setSwitchError] = useState<string | null>(null);

  const isMasterAdmin = (u: User) => {
    const email = u.email.toLowerCase().trim();
    return email === 'rodrigobento1979@gmail.com' || email === 'contsuitesistemas@gmail.com' || (u.role === 'admin' && email.includes('rodrigobento'));
  };

  const handleInitiateSimulate = (targetUser: User & { company?: Company }) => {
    if (targetUser.id === currentUser.id) return;

    // Master Admin bypasses password challenge
    if (isMasterAdmin(targetUser)) {
      onSwitchUserContext(targetUser.id);
      return;
    }

    // Other profiles require password
    setPasswordTargetUser(targetUser);
    setSwitchPassword('');
    setSwitchError(null);
  };

  const handleConfirmSwitchPassword = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!passwordTargetUser) return;

    const validPasswords = ['ContSuite@2026', '123456', 'contsuite'];
    if (!switchPassword.trim()) {
      setSwitchError('Informe a senha do usuário para acessar o perfil.');
      return;
    }

    if (validPasswords.includes(switchPassword.trim())) {
      onSwitchUserContext(passwordTargetUser.id);
      setPasswordTargetUser(null);
      setSwitchPassword('');
      setSwitchError(null);
    } else {
      setSwitchError('Senha incorreta! Digite a senha padrão ContSuite@2026.');
    }
  };

  const pendingUsers = allUsers.filter(u => u.status === 'pending');
  const activeUsers = allUsers.filter(u => u.status !== 'pending');

  // Filtered users
  const filteredUsers = allUsers.filter(u => {
    const matchSearch =
      u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.company?.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.company?.fantasyName || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchRole = roleFilter === 'all' || u.role === roleFilter;
    const matchStatus =
      statusFilter === 'all' ||
      (statusFilter === 'pending' ? u.status === 'pending' : u.status === 'active');
    return matchSearch && matchRole && matchStatus;
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      setFormError('Nome e E-mail são obrigatórios.');
      return;
    }
    if (companyOption === 'new' && !newCompanyName.trim()) {
      setFormError('Informe a Razão Social da nova empresa.');
      return;
    }

    setIsSubmitting(true);
    setFormError(null);

    try {
      const res = await onInviteUser({
        name: name.trim(),
        email: email.trim(),
        role,
        existingCompanyId: companyOption === 'existing' ? existingCompanyId : undefined,
        companyName: companyOption === 'new' ? newCompanyName.trim() : undefined,
        cnpj: companyOption === 'new' ? newCompanyCnpj.trim() : undefined,
        copyContSuite,
        copyAdmin,
        extraCc: extraCc.trim(),
      });

      setShowInviteModal(false);
      setPreviewUserId(res.user?.id || null);
      setPreviewCopyContSuite(copyContSuite);
      setPreviewCopyAdmin(copyAdmin);
      setPreviewExtraCc(extraCc.trim());
      setPreviewActionFeedback(null);
      setEmailModalData(res.emailPreview);
      setActiveSubTab('pending'); // Switched to "Aguardando Convite" so admin immediately sees it!
      onRefreshUsers();

      // Reset form
      setName('');
      setEmail('');
      setNewCompanyName('');
      setNewCompanyCnpj('');
      setExtraCc('');
    } catch (err: any) {
      setFormError(err.message || 'Erro ao convidar usuário.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyLink = async (link: string) => {
    await navigator.clipboard.writeText(link);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleCopyText = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2500);
  };

  return (
    <div className="w-full max-w-full overflow-hidden space-y-4">
      {/* Clean Light Header (No Dark Banner) */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 border border-teal-200/60">
            <Users className="w-5 h-5 text-[#00897b]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate">
              Gestão de Usuários & Controle de Acessos
            </h1>
            <p className="text-xs text-slate-500 truncate">
              Administrador Master: <strong>{currentUser.email}</strong> • Isolamento estrito por empresa
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          <button
            onClick={() => {
              setEmailModalTab('smtp');
              setShowSmtpModal(true);
            }}
            className={`px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
              smtpConfigured
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
            }`}
            title="Configurar servidor SMTP para envio direto de e-mails em segundo plano"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>{smtpConfigured ? '✓ Envio Direto Ativo' : 'Configurar E-mail (SMTP)'}</span>
          </button>

          <button
            onClick={() => {
              setEmailModalTab('imap');
              setShowSmtpModal(true);
            }}
            className={`px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
              imapConfigured
                ? 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100'
                : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
            }`}
            title="Receber extratos enviados para contsuitesistemas@gmail.com direto em Arquivos"
          >
            <Inbox className="w-3.5 h-3.5" />
            <span>{imapConfigured ? '✓ Caixa Entrada Ativa' : 'Receber Extratos por E-mail'}</span>
          </button>

          <button
            onClick={() => setShowInviteModal(true)}
            className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>+ Convidar Novo Usuário</span>
          </button>
        </div>
      </div>

      {/* Tabs Navigation: Fits tightly in view without scroll */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
        <div className="flex items-center gap-2 overflow-x-auto">
          <button
            onClick={() => setActiveSubTab('users')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              activeSubTab === 'users'
                ? 'bg-[#00897b] text-white shadow-2xs'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Todos os Usuários ({allUsers.length})</span>
          </button>

          <button
            onClick={() => setActiveSubTab('pending')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap relative ${
              activeSubTab === 'pending'
                ? 'bg-amber-600 text-white shadow-2xs'
                : 'bg-white text-slate-700 hover:bg-amber-50/60 border border-slate-200'
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-amber-500" />
            <span>Aguardando Convite</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
              activeSubTab === 'pending' ? 'bg-white text-amber-800' : 'bg-amber-500 text-white'
            }`}>
              {pendingUsers.length}
            </span>
          </button>

          <button
            onClick={() => setActiveSubTab('companies')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              activeSubTab === 'companies'
                ? 'bg-[#00897b] text-white shadow-2xs'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Carteira de Empresas ({allCompanies.length})</span>
          </button>
        </div>

        <span className="hidden sm:inline-block text-[11px] font-semibold text-teal-800 bg-teal-50 px-2 py-0.5 rounded-md border border-teal-200/60 shrink-0">
          Multi-Tenant Seguro
        </span>
      </div>

      {/* SUB-TAB 1: TODOS OS USUÁRIOS */}
      {activeSubTab === 'users' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          {/* Banner notice if there are pending invitations */}
          {pendingUsers.length > 0 && (
            <div className="p-3 bg-amber-50/90 border-b border-amber-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-amber-900">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Você possui <strong>{pendingUsers.length}</strong> usuário(s) aguardando ativação de convite.
                </span>
              </div>
              <button
                onClick={() => setActiveSubTab('pending')}
                className="text-xs font-bold text-amber-800 hover:text-amber-950 underline flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>Ver Convites Pendentes</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Search & Filter Toolbar */}
          <div className="p-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-0 w-full sm:w-auto sm:min-w-[200px] max-w-md">
              <div className="relative w-full">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar usuário por nome, e-mail ou empresa..."
                  className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 shadow-2xs"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer shadow-2xs"
              >
                <option value="all">Todos os Status ({allUsers.length})</option>
                <option value="active">Apenas Ativos ({activeUsers.length})</option>
                <option value="pending">Aguardando Convite ({pendingUsers.length})</option>
              </select>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer shadow-2xs"
              >
                <option value="all">Todos os Papéis</option>
                <option value="admin">Administrador Geral</option>
                <option value="accountant">Contador / Operador</option>
                <option value="client">Cliente da Empresa</option>
              </select>
            </div>
          </div>

          {/* Users Table without horizontal scroll */}
          <div className="w-full max-w-full overflow-hidden">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px]">
                  <th className="py-2.5 px-3 sm:px-4">Usuário</th>
                  <th className="py-2.5 px-3 hidden md:table-cell">Empresa Vinculada</th>
                  <th className="py-2.5 px-2 text-center">Papel</th>
                  <th className="py-2.5 px-2 text-center">Status</th>
                  <th className="py-2.5 px-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400 text-xs">
                      Nenhum usuário encontrado com os filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const isCurrentUser = u.id === currentUser.id;
                    const isPending = u.status === 'pending';
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70 transition">
                        <td className="py-2.5 px-3 sm:px-4">
                          <div className="font-bold text-slate-900 truncate max-w-[180px] sm:max-w-xs flex items-center gap-1.5">
                            <span>{u.name}</span>
                            {isCurrentUser && (
                              <span className="text-[9px] font-bold bg-teal-100 text-teal-800 px-1.5 py-0.2 rounded shrink-0">
                                Você
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1 truncate max-w-[180px] sm:max-w-xs">
                            <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate">{u.email}</span>
                          </div>
                          {/* Show company on mobile where column is hidden */}
                          <div className="text-[10px] text-teal-700 font-medium md:hidden truncate max-w-[180px]">
                            {u.company?.fantasyName || u.company?.name || 'Sem empresa'}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 hidden md:table-cell">
                          <div className="font-semibold text-slate-800 truncate max-w-[200px]">
                            {u.company?.fantasyName || u.company?.name || 'Não vinculada'}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            CNPJ: {u.company?.cnpj || 'N/A'}
                          </div>
                        </td>

                        <td className="py-2.5 px-2 text-center whitespace-nowrap">
                          {u.role === 'admin' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800 border border-teal-200">
                              Admin Master
                            </span>
                          )}
                          {u.role === 'accountant' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                              Contador
                            </span>
                          )}
                          {u.role === 'client' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              Cliente
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-2 text-center whitespace-nowrap">
                          {u.status === 'active' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              Ativo
                            </span>
                          ) : (
                            <button
                              onClick={() => setActiveSubTab('pending')}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 cursor-pointer transition"
                              title="Clique para ver os detalhes do convite"
                            >
                              <Clock className="w-3 h-3 text-amber-600" />
                              Aguardando Convite
                            </button>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                          {isPending && onUpdateUserStatus && (
                            <button
                              onClick={() => onUpdateUserStatus(u.id, 'active')}
                              className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-[11px] inline-flex items-center gap-1 transition cursor-pointer"
                              title="Ativar usuário imediatamente"
                            >
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              <span className="hidden sm:inline">Ativar</span>
                            </button>
                          )}

                          {onResendInvite && !isCurrentUser && (
                            <button
                              onClick={async () => {
                                try {
                                  const res = await onResendInvite(u.id, { copyContSuite: true, copyAdmin: true });
                                  setPreviewUserId(u.id);
                                  setPreviewCopyContSuite(true);
                                  setPreviewCopyAdmin(true);
                                  setPreviewExtraCc('');
                                  setPreviewActionFeedback(null);
                                  if (res?.emailPreview) setEmailModalData(res.emailPreview);
                                } catch {}
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 font-semibold text-[11px] inline-flex items-center gap-1 transition cursor-pointer"
                              title="Reenviar convite de acesso com cópia para ContSuite (contsuitesistemas@gmail.com) e Rodrigo Bento"
                            >
                              <RotateCw className="w-3 h-3 text-amber-600 shrink-0" />
                              <span className="hidden sm:inline">Reenviar Convite</span>
                            </button>
                          )}

                          <button
                            onClick={() => handleInitiateSimulate(u)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-teal-50 hover:text-teal-800 hover:border-teal-200 border border-transparent text-slate-700 font-semibold text-[11px] inline-flex items-center gap-1 transition cursor-pointer"
                            title="Simular sessão e ver a tela exatamente como este usuário enxerga"
                          >
                            <Eye className="w-3 h-3 text-teal-600 shrink-0" />
                            <span className="hidden sm:inline">Simular</span>
                          </button>

                          {onDeleteUser && !isCurrentUser && !isMasterAdmin(u) && (
                            confirmDeleteUserId === u.id ? (
                              <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-1.5 py-0.5 ml-1">
                                <span className="text-[10px] font-bold text-rose-800">Remover?</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteUserId(null);
                                    onDeleteUser(u.id);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Sim
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUserId(null)}
                                  className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 text-[10px] font-semibold cursor-pointer"
                                >
                                  Não
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => setConfirmDeleteUserId(u.id)}
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer inline-flex items-center"
                                title="Excluir usuário"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: AGUARDANDO CONVITE (PAINEL DEDICADO) */}
      {activeSubTab === 'pending' && (
        <div className="space-y-4">
          {/* Header Explanation Card */}
          <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-amber-100 text-amber-800 rounded-xl shrink-0 mt-0.5 sm:mt-0">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-xs sm:text-sm flex items-center gap-2">
                  <span>Painel de Convites & Primeiro Acesso</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200 text-amber-900">
                    {pendingUsers.length} {pendingUsers.length === 1 ? 'convite pendente' : 'convites pendentes'}
                  </span>
                </h3>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Estes usuários receberam o convite com a senha padrão provisória <code className="bg-white px-1.5 py-0.5 rounded border border-amber-300 font-bold text-amber-900">ContSuite@2026</code>. Você pode copiar o link direto, simular o acesso ou ativá-los imediatamente.
                </p>
              </div>
            </div>

            <button
              onClick={() => setShowInviteModal(true)}
              className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>+ Convidar Novo Usuário</span>
            </button>
          </div>

          {/* Pending Cards */}
          {pendingUsers.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-2xs">
              <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h4 className="font-bold text-slate-900 text-sm">Nenhum convite pendente no momento</h4>
                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                  Todos os usuários convidados já estão cadastrados com status <strong>Ativo</strong>.
                </p>
              </div>
              <button
                onClick={() => setShowInviteModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>+ Convidar Novo Usuário</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {pendingUsers.map((u) => {
                const inviteLink = `${window.location.origin}/?email=${encodeURIComponent(u.email)}`;
                return (
                  <div
                    key={u.id}
                    className="bg-white rounded-2xl border border-amber-200/90 shadow-2xs p-4 flex flex-col justify-between space-y-3 relative hover:border-amber-400 transition"
                  >
                    <div>
                      {/* Top Header */}
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="min-w-0">
                          <h4 className="font-bold text-slate-900 text-sm truncate flex items-center gap-1.5">
                            <span>{u.name}</span>
                          </h4>
                          <div className="text-xs text-slate-500 flex items-center gap-1.5 truncate mt-0.5">
                            <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="font-mono text-slate-700 font-semibold">{u.email}</span>
                          </div>
                        </div>

                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1 shrink-0">
                          <Clock className="w-2.5 h-2.5" />
                          Aguardando Primeiro Acesso
                        </span>
                      </div>

                      {/* Details Box */}
                      <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 text-xs space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-500 flex items-center gap-1">
                            <Building2 className="w-3 h-3 text-slate-400" />
                            Empresa:
                          </span>
                          <span className="font-bold text-slate-800 truncate max-w-[180px]">
                            {u.company?.fantasyName || u.company?.name || 'Não vinculada'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-500">Papel:</span>
                          <span className="font-semibold text-teal-800">
                            {u.role === 'admin' ? 'Administrador' : u.role === 'accountant' ? 'Contador' : 'Cliente da Empresa'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-500">Senha Provisória:</span>
                          <span className="font-mono font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                            ContSuite@2026
                          </span>
                        </div>
                        {u.invitedAt && (
                          <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-200/50">
                            <span>Convidado em:</span>
                            <span>{new Date(u.invitedAt).toLocaleString('pt-BR')}</span>
                          </div>
                        )}
                      </div>

                      {/* Direct link copy */}
                      <div className="mt-2.5 p-2 bg-amber-50/60 rounded-lg border border-amber-100 flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono text-slate-600 truncate flex-1" title={inviteLink}>
                          {inviteLink}
                        </span>
                        <button
                          onClick={() => handleCopyLink(inviteLink)}
                          className="px-2 py-1 rounded bg-white hover:bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-bold flex items-center gap-1 transition cursor-pointer shrink-0"
                          title="Copiar link direto de login"
                        >
                          {copiedLink ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedLink ? 'Copiado!' : 'Copiar Link'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleInitiateSimulate(u)}
                          className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 font-semibold text-[11px] inline-flex items-center gap-1 transition cursor-pointer"
                          title="Simular visualização deste usuário"
                        >
                          <Eye className="w-3 h-3 text-teal-600" />
                          <span>Simular</span>
                        </button>

                        {onUpdateUserStatus && (
                          <button
                            onClick={() => onUpdateUserStatus(u.id, 'active')}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] inline-flex items-center gap-1 transition cursor-pointer shadow-2xs"
                            title="Ativar usuário imediatamente"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Ativar Agora</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {onResendInvite && (
                          <button
                            onClick={async () => {
                              try {
                                const res = await onResendInvite(u.id, { copyContSuite: true, copyAdmin: true });
                                setPreviewUserId(u.id);
                                setPreviewCopyContSuite(true);
                                setPreviewCopyAdmin(true);
                                setPreviewExtraCc('');
                                setPreviewActionFeedback(null);
                                if (res?.emailPreview) setEmailModalData(res.emailPreview);
                              } catch {}
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 font-bold text-[11px] inline-flex items-center gap-1 transition cursor-pointer"
                            title="Reenviar convite com cópia de confirmação para contsuitesistemas@gmail.com e rodrigobento1979@gmail.com"
                          >
                            <RotateCw className="w-3 h-3 text-amber-600" />
                            <span>Reenviar (c/ Cópia ContSuite)</span>
                          </button>
                        )}

                        {onDeleteUser && (
                          confirmDeleteUserId === u.id ? (
                            <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-1.5 py-0.5">
                              <span className="text-[10px] font-bold text-rose-800">Cancelar?</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteUserId(null);
                                  onDeleteUser(u.id);
                                }}
                                className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer"
                              >
                                Sim
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserId(null)}
                                className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 text-[10px] font-semibold cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteUserId(u.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Cancelar convite"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: CARTEIRA DE EMPRESAS */}
      {activeSubTab === 'companies' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-bold text-slate-900 text-xs sm:text-sm flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#00897b]" />
                Empresas sob Gestão de {currentUser.email}
              </h3>
              <p className="text-xs text-slate-500">
                Cada empresa possui base e parametrizações contábeis 100% isoladas
              </p>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-teal-50 text-[#00695c] border border-teal-200">
              {allCompanies.length} empresas
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {allCompanies.map((comp) => {
              const usersCount = allUsers.filter(u => u.companyId === comp.id).length;
              const isMaster = comp.id === 'comp-master';
              return (
                <div
                  key={comp.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-teal-300 transition flex flex-col justify-between space-y-2"
                >
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="font-bold text-slate-900 text-xs truncate" title={comp.fantasyName || comp.name}>
                        {comp.fantasyName || comp.name}
                      </span>
                      {isMaster && (
                        <span className="text-[9px] font-bold bg-[#00897b] text-white px-1.5 py-0.5 rounded shrink-0">
                          Sede Master
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono truncate">
                      CNPJ: {comp.cnpj}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate">
                      Sistema: {comp.accountingSystem.toUpperCase()}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="flex items-center gap-1">
                      <Users className="w-3 h-3 text-teal-600" />
                      {usersCount} {usersCount === 1 ? 'usuário' : 'usuários'}
                    </span>
                    <span className="text-teal-800 font-semibold text-[10px]">
                      Isolamento Ativo
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* MODAL: CONVIDAR NOVO USUÁRIO */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-teal-100 text-teal-800">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Convidar Novo Usuário</h3>
                  <p className="text-xs text-slate-500">Gera credencial e link de cadastramento por e-mail</p>
                </div>
              </div>
              <button
                onClick={() => setShowInviteModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nome do Usuário *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: João da Silva (Diretor Financeiro)"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">E-mail para Recebimento do Convite *</label>
                <input
                  type="email"
                  required
                  placeholder="diretoria@cliente.com.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Papel / Nível de Acesso</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as any)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
                >
                  <option value="client">Cliente da Empresa (Vê estritamente sua própria empresa)</option>
                  <option value="accountant">Contador / Operador (Acesso operacional)</option>
                  <option value="admin">Administrador Master (Acesso total)</option>
                </select>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <label className="block font-semibold text-slate-700 mb-1.5">Vincular a qual Empresa?</label>
                <div className="flex items-center gap-4 mb-2">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="compSelectOption"
                      checked={companyOption === 'existing'}
                      onChange={() => setCompanyOption('existing')}
                      className="text-teal-600 focus:ring-teal-500"
                    />
                    <span>Empresa Cadastrada</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="compSelectOption"
                      checked={companyOption === 'new'}
                      onChange={() => setCompanyOption('new')}
                      className="text-teal-600 focus:ring-teal-500"
                    />
                    <span>Nova Empresa</span>
                  </label>
                </div>

                {companyOption === 'existing' ? (
                  <select
                    value={existingCompanyId}
                    onChange={(e) => setExistingCompanyId(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 bg-white"
                  >
                    {allCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fantasyName || c.name} ({c.cnpj})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-2 p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <div>
                      <label className="block font-medium text-slate-600 mb-0.5">Razão Social *</label>
                      <input
                        type="text"
                        placeholder="Ex: Alfa Logística Ltda"
                        value={newCompanyName}
                        onChange={(e) => setNewCompanyName(e.target.value)}
                        className="w-full p-2 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-0.5">CNPJ</label>
                      <input
                        type="text"
                        placeholder="00.000.000/0001-00"
                        value={newCompanyCnpj}
                        onChange={(e) => setNewCompanyCnpj(e.target.value)}
                        className="w-full p-2 rounded-lg border border-slate-300 bg-white font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Confirmation Copy (CC) Options */}
              <div className="p-3 bg-teal-50/70 rounded-xl border border-teal-200 text-slate-800 text-xs space-y-2">
                <div className="font-bold flex items-center gap-1.5 text-teal-900">
                  <Mail className="w-4 h-4 text-[#00897b]" />
                  <span>Cópia de Confirmação do Envio (CC)</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Selecione quem deve receber uma cópia idêntica do convite para confirmar que o e-mail foi disparado:
                </p>
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={copyContSuite}
                      onChange={(e) => setCopyContSuite(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                    />
                    <span>Copiar ContSuite (contsuitesistemas@gmail.com)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={copyAdmin}
                      onChange={(e) => setCopyAdmin(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                    />
                    <span>Copiar Administrador Master (rodrigobento1979@gmail.com)</span>
                  </label>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Outro e-mail em cópia (opcional):
                  </label>
                  <input
                    type="text"
                    value={extraCc}
                    onChange={(e) => setExtraCc(e.target.value)}
                    placeholder="ex: socio@empresa.com.br (separe múltiplos com vírgula)"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              {/* Notice about default password and tenant isolation */}
              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-950 text-xs space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-emerald-800">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Segurança e Senha Padrão de Primeiro Acesso</span>
                </div>
                <p className="text-[11px] text-emerald-800 leading-relaxed">
                  O sistema gerará a senha padrão inicial <strong>ContSuite@2026</strong>. Ao realizar o primeiro login com seu e-mail, o cliente poderá alterar para sua senha pessoal. O usuário terá acesso <strong>somente</strong> à empresa vinculada e às movimentações que realizar.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-bold transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSubmitting ? 'Enviando...' : 'Gerar e Enviar Convite'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PREVIEW DO E-MAIL DE CONVITE */}
      {emailModalData && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Convite e Credenciais Geradas</h3>
                  <p className="text-xs text-slate-500">Destinatário: <strong>{emailModalData.to}</strong></p>
                </div>
              </div>
              <button
                onClick={() => setEmailModalData(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Direct Delivery or Pending SMTP Badge */}
            {emailModalData.directDelivery?.sent ? (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <span className="font-bold text-emerald-900 block truncate">
                      ✓ E-mail disparado diretamente para {emailModalData.to}!
                    </span>
                    <span className="text-emerald-700 font-mono text-[11px] block break-all">
                      {emailModalData.cc
                        ? `Cópia de confirmação enviada para: ${emailModalData.cc}`
                        : 'Sem destinatários em cópia (CC)'}
                    </span>
                    {emailModalData.directDelivery?.messageId && (
                      <span className="text-emerald-600 font-mono text-[10px] block truncate">
                        ID da entrega: {emailModalData.directDelivery.messageId}
                      </span>
                    )}
                  </div>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white shrink-0">
                  Entregue via SMTP
                </span>
              </div>
            ) : (
              <div className="p-3 bg-amber-50/90 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex items-start sm:items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                  <div className="min-w-0">
                    <span className="font-bold text-amber-900 block">
                      Disparo Direto em Segundo Plano Pendente
                    </span>
                    <span className="text-amber-700 text-[11px] block">
                      {emailModalData.directDelivery?.error && !String(emailModalData.directDelivery.error).includes('não configurado')
                        ? `Motivo: ${emailModalData.directDelivery.error}`
                        : 'Para a nuvem enviar automaticamente sem abrir o Gmail, configure sua Senha de App SMTP.'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEmailModalTab('smtp');
                    setShowSmtpModal(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] shrink-0 cursor-pointer self-start sm:self-auto transition shadow-2xs"
                >
                  Configurar SMTP
                </button>
              </div>
            )}

            <div className="space-y-3 text-xs">
              {/* Default Password Card */}
              <div className="p-3.5 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold text-emerald-900 block">Senha Padrão Provisória Gerada:</span>
                  <span className="font-mono text-sm font-black text-emerald-900 bg-white px-2 py-0.5 rounded border border-emerald-300">
                    {emailModalData.defaultPassword || 'ContSuite@2026'}
                  </span>
                  <span className="text-[10px] text-emerald-700 block mt-1">
                    O cliente usará o e-mail cadastrado + esta senha para acessar.
                  </span>
                </div>
                <button
                  onClick={() => handleCopyLink(emailModalData.defaultPassword || 'ContSuite@2026')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1 shrink-0 transition cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar Senha</span>
                </button>
              </div>

              {/* Quick Send / Resend Copy Box */}
              {onResendInvite && previewUserId && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800 text-[11px]">
                      Enviar / Reenviar Cópia de Confirmação Agora (SMTP):
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={previewCopyContSuite}
                        onChange={(e) => setPreviewCopyContSuite(e.target.checked)}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                      />
                      <span>contsuitesistemas@gmail.com</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={previewCopyAdmin}
                        onChange={(e) => setPreviewCopyAdmin(e.target.checked)}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                      />
                      <span>rodrigobento1979@gmail.com</span>
                    </label>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={previewExtraCc}
                      onChange={(e) => setPreviewExtraCc(e.target.value)}
                      placeholder="Outro e-mail em cópia (opcional)"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <button
                      type="button"
                      disabled={previewSending}
                      onClick={async () => {
                        setPreviewSending(true);
                        setPreviewActionFeedback(null);
                        try {
                          const res = await onResendInvite(previewUserId, {
                            copyContSuite: previewCopyContSuite,
                            copyAdmin: previewCopyAdmin,
                            extraCc: previewExtraCc.trim(),
                          });
                          if (res?.emailPreview) {
                            setEmailModalData(res.emailPreview);
                            if (res.emailPreview.directDelivery?.sent) {
                              setPreviewActionFeedback({
                                type: 'success',
                                text: `Disparo confirmado! Cópia enviada para: ${res.emailPreview.cc || 'destinatário principal'}.`,
                              });
                            } else {
                              setPreviewActionFeedback({
                                type: 'error',
                                text: res.emailPreview.directDelivery?.error || 'Não foi possível enviar via SMTP. Verifique as configurações de e-mail.',
                              });
                            }
                          }
                        } catch (err: any) {
                          setPreviewActionFeedback({
                            type: 'error',
                            text: err?.message || 'Erro ao reenviar convite com cópias.',
                          });
                        } finally {
                          setPreviewSending(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#00897b] hover:bg-[#00796b] text-white font-bold text-[11px] inline-flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <Send className="w-3 h-3" />
                      <span>{previewSending ? 'Enviando...' : 'Enviar Cópia Agora'}</span>
                    </button>
                  </div>
                  {previewActionFeedback && (
                    <div
                      className={`p-2 rounded-lg text-[11px] font-medium flex items-center gap-1.5 ${
                        previewActionFeedback.type === 'success'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-rose-50 text-rose-800 border border-rose-200'
                      }`}
                    >
                      {previewActionFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      )}
                      <span>{previewActionFeedback.text}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Safe structured email preview (no raw HTML injection) */}
              <div className="p-4 bg-white rounded-xl border border-slate-200 text-slate-800 max-h-56 overflow-y-auto space-y-2.5">
                <div className="bg-[#004d40] text-white rounded-lg px-3 py-2 text-center">
                  <div className="font-bold text-sm">ContSuite Contábil</div>
                  <div className="text-[11px] text-teal-100">{emailModalData.subject || 'Convite de Acesso'}</div>
                </div>
                <div className="text-[11px] text-slate-600 space-y-0.5 border-b border-slate-100 pb-2">
                  <div><strong>Para:</strong> {emailModalData.to}</div>
                  {emailModalData.cc && <div><strong>Cópia (CC):</strong> {emailModalData.cc}</div>}
                </div>
                <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed">
                  {emailModalData.plainText || `Acesso liberado para ${emailModalData.to}. Senha provisória: ${emailModalData.defaultPassword || 'ContSuite@2026'}.`}
                </p>
              </div>

              {(() => {
                const displayLink = emailModalData.invitationLink?.startsWith('http')
                  ? emailModalData.invitationLink
                  : `${window.location.origin}${emailModalData.invitationLink?.startsWith('/') ? '' : '/'}${emailModalData.invitationLink || ''}`;
                
                const fallbackCc = 'contsuitesistemas@gmail.com,rodrigobento1979@gmail.com';
                const mailtoUrl = emailModalData.mailtoLink || `mailto:${encodeURIComponent(emailModalData.to)}?cc=${encodeURIComponent(emailModalData.cc || fallbackCc)}&subject=${encodeURIComponent(emailModalData.subject || 'Convite de Acesso ContSuite')}&body=${encodeURIComponent(emailModalData.plainText || `Acesse o ContSuite com o e-mail: ${emailModalData.to} e senha ContSuite@2026 pelo link: ${displayLink}`)}`;

                return (
                  <div className="space-y-2">
                    <div className="p-3 bg-teal-50 rounded-xl border border-teal-200 flex items-center justify-between gap-2">
                      <div className="truncate">
                        <span className="text-teal-900 font-bold block text-[11px]">Link Real de Acesso ao Sistema:</span>
                        <span className="text-teal-800 text-[10px] font-mono truncate block">
                          {displayLink}
                        </span>
                      </div>
                      <button
                        onClick={() => handleCopyLink(displayLink)}
                        className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center gap-1 shrink-0 transition cursor-pointer"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedLink ? 'Copiado!' : 'Copiar Link'}</span>
                      </button>
                    </div>

                    {/* Quick Action Buttons: Send via Gmail and Copy formatted text */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <a
                        href={mailtoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#00897b] hover:bg-[#00796b] text-white rounded-xl font-bold text-xs transition cursor-pointer shadow-2xs"
                        title="Abrir no seu Gmail ou cliente de e-mail padrão já com o destinatário e cópia CC selecionada"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Abrir no Gmail / E-mail (c/ Cópia CC)</span>
                        <ExternalLink className="w-3 h-3 text-teal-200" />
                      </a>

                      <button
                        onClick={() => {
                          const fullText = emailModalData.plainText || `Olá!\n\nSuas credenciais de acesso ao ContSuite Contábil foram geradas:\n\nE-mail de Login: ${emailModalData.to}\nSenha Padrão Provisória: ${emailModalData.defaultPassword || 'ContSuite@2026'}\nLink de Acesso: ${displayLink}\n\n* Cópia de confirmação enviada para: ${emailModalData.cc || 'contsuitesistemas@gmail.com, rodrigobento1979@gmail.com'}`;
                          handleCopyText(fullText);
                        }}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer"
                        title="Copiar texto formatado com dados de login para colar no WhatsApp ou chat"
                      >
                        {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
                        <span>{copiedText ? 'Texto Copiado!' : 'Copiar Mensagem p/ WhatsApp'}</span>
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setEmailModalData(null)}
                className="px-4 py-2 bg-slate-900 text-white rounded-xl font-bold text-xs hover:bg-slate-800 cursor-pointer transition"
              >
                Concluir & Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE SENHA PARA SIMULAR PERFIL (EXCETO ADMIN MASTER) */}
      {passwordTargetUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center border border-amber-200">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Autenticação Requerida</h3>
                  <p className="text-[11px] text-slate-500">Acesso protegido por credencial</p>
                </div>
              </div>
              <button
                onClick={() => setPasswordTargetUser(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Perfil Selecionado:</span>
                <span className="font-bold text-slate-900">{passwordTargetUser.name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">E-mail:</span>
                <span className="font-mono text-slate-700">{passwordTargetUser.email}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Empresa:</span>
                <span className="font-semibold text-teal-700">
                  {passwordTargetUser.company?.fantasyName || passwordTargetUser.company?.name || 'Não vinculada'}
                </span>
              </div>
            </div>

            <form onSubmit={handleConfirmSwitchPassword} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Digite a senha de acesso do perfil:
                </label>
                <input
                  type="password"
                  value={switchPassword}
                  onChange={(e) => {
                    setSwitchPassword(e.target.value);
                    setSwitchError(null);
                  }}
                  placeholder="Senha (padrão: ContSuite@2026)"
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#00897b] focus:border-transparent outline-none bg-white"
                  autoFocus
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Dica: Senha padrão de convite gerada pelo sistema: <strong>ContSuite@2026</strong>
                </p>
              </div>

              {switchError && (
                <div className="p-2 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center gap-1.5 font-medium">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{switchError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPasswordTargetUser(null)}
                  className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Confirmar & Entrar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIGURAÇÃO DE E-MAIL (ENVIO SMTP & RECEBIMENTO AUTOMÁTICO IMAP) */}
      {showSmtpModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-teal-50 text-teal-700 border border-teal-200">
                  {emailModalTab === 'smtp' ? (
                    <Mail className="w-5 h-5 text-[#00897b]" />
                  ) : (
                    <Inbox className="w-5 h-5 text-[#00897b]" />
                  )}
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    {emailModalTab === 'smtp'
                      ? 'Disparo Direto de E-mails (SMTP)'
                      : 'Recebimento Automático de Extratos (IMAP)'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {emailModalTab === 'smtp'
                      ? 'Envio automático pela nuvem com template ContSuite'
                      : 'Anexos enviados para contsuitesistemas@gmail.com vão direto para Arquivos'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSmtpHelpModal(true)}
                  title="Como configurar"
                  aria-label="Como configurar"
                  className="p-1.5 rounded-full text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 transition cursor-pointer"
                >
                  <HelpCircle className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    setShowSmtpModal(false);
                    setSmtpStatusMessage(null);
                    setImapStatusMessage(null);
                    setShowSmtpHelpModal(false);
                  }}
                  className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Sub-tabs: Envio SMTP vs Recebimento IMAP */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setEmailModalTab('smtp')}
                className={`py-1.5 px-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  emailModalTab === 'smtp'
                    ? 'bg-white text-teal-800 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Envio (SMTP)</span>
              </button>
              <button
                type="button"
                onClick={() => setEmailModalTab('imap')}
                className={`py-1.5 px-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  emailModalTab === 'imap'
                    ? 'bg-white text-teal-800 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Inbox className="w-3.5 h-3.5" />
                <span>Receber Extratos (IMAP)</span>
              </button>
            </div>

            {emailModalTab === 'smtp' ? (
              <>
                {/* Presets */}
                <div>
                  <span className="text-[11px] font-semibold text-slate-500 block mb-1.5">Provedores Rápidos:</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSmtpHost('smtp.gmail.com');
                        setSmtpPort('587');
                        setSmtpSecure(false);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium transition cursor-pointer"
                    >
                      Gmail (smtp.gmail.com)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSmtpHost('smtp.office365.com');
                        setSmtpPort('587');
                        setSmtpSecure(false);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium transition cursor-pointer"
                    >
                      Outlook / 365
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSmtpHost('smtp.resend.com');
                        setSmtpPort('587');
                        setSmtpSecure(false);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium transition cursor-pointer"
                    >
                      Resend
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSmtpHost('smtp.sendgrid.net');
                        setSmtpPort('587');
                        setSmtpSecure(false);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium transition cursor-pointer"
                    >
                      SendGrid
                    </button>
                  </div>
                </div>

                {/* Form SMTP */}
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label className="text-slate-700 font-semibold block mb-1">Servidor SMTP (Host):</label>
                      <input
                        type="text"
                        value={smtpHost}
                        onChange={(e) => setSmtpHost(e.target.value)}
                        placeholder="smtp.gmail.com"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#00897b]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 font-semibold block mb-1">Porta:</label>
                      <input
                        type="text"
                        value={smtpPort}
                        onChange={(e) => setSmtpPort(e.target.value)}
                        placeholder="587"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#00897b]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-slate-700 font-semibold block mb-1">Usuário / E-mail Remetente:</label>
                    <input
                      type="email"
                      value={smtpUser}
                      onChange={(e) => setSmtpUser(e.target.value)}
                      placeholder="rodrigobento1979@gmail.com"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#00897b]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-slate-700 font-semibold">
                        Senha de Aplicativo (App Password):
                      </label>
                      {smtpConfigured && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>Salva {smtpPassHint ? `(${smtpPassHint})` : ''}</span>
                        </span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={smtpPass}
                      onChange={(e) => setSmtpPass(e.target.value)}
                      placeholder={smtpConfigured ? '•••••••••••••••• (salva — digite apenas para trocar)' : 'ex: abcd efgh ijkl mnop'}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#00897b] font-mono"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      * No Gmail: acesse <strong>Conta Google &gt; Segurança &gt; Senhas de App</strong> e crie uma senha de 16 caracteres.
                    </p>
                  </div>

                  <div>
                    <label className="text-slate-700 font-semibold block mb-1">Nome Exibido no E-mail:</label>
                    <input
                      type="text"
                      value={smtpFromName}
                      onChange={(e) => setSmtpFromName(e.target.value)}
                      placeholder="ContSuite Contábil - Rodrigo Bento"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#00897b]"
                    />
                  </div>

                  {/* Status feedback */}
                  {smtpStatusMessage && (
                    <div
                      className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                        smtpStatusMessage.type === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-red-50 border-red-200 text-red-700'
                      }`}
                    >
                      {smtpStatusMessage.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                      <span>{smtpStatusMessage.text}</span>
                    </div>
                  )}
                </div>

                {/* Modal Actions */}
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSmtpModal(false);
                      setSmtpStatusMessage(null);
                    }}
                    className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-800 text-xs font-semibold cursor-pointer w-full sm:w-auto"
                  >
                    Fechar
                  </button>

                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <button
                      type="button"
                      disabled={smtpSaving}
                      onClick={() => handleSaveSmtp(false)}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Salvar
                    </button>
                    <button
                      type="button"
                      disabled={smtpSaving}
                      onClick={() => handleSaveSmtp(true)}
                      className="px-4 py-1.5 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{smtpSaving ? 'Testando Conexão...' : 'Testar & Salvar'}</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-900 space-y-1">
                  <p className="font-bold">Ingestão Automática para Arquivos & Conversor OFX</p>
                  <p className="text-[11px] text-teal-800 leading-relaxed">
                    Sempre que um cliente enviar um extrato bancário (PDF/OFX/imagem), nota fiscal ou recibo para{' '}
                    <strong>{imapUser || 'contsuitesistemas@gmail.com'}</strong>, o sistema lê o anexo, separa documentos misturados, vincula à empresa pelo e-mail/CNPJ e gera o OFX automaticamente.
                  </p>
                </div>

                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                    <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={imapEnabled}
                        onChange={(e) => setImapEnabled(e.target.checked)}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                      />
                      <span>Monitoramento automático ativo (a cada 60s)</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-teal-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={imapAutoOfx}
                        onChange={(e) => setImapAutoOfx(e.target.checked)}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                      />
                      <span>Gerar OFX na entrada</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label className="text-slate-700 font-semibold block mb-1">Servidor IMAP (Host):</label>
                      <input
                        type="text"
                        value={imapHost}
                        onChange={(e) => setImapHost(e.target.value)}
                        placeholder="imap.gmail.com"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#00897b]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 font-semibold block mb-1">Porta:</label>
                      <input
                        type="text"
                        value={imapPort}
                        onChange={(e) => setImapPort(e.target.value)}
                        placeholder="993"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#00897b]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-slate-700 font-semibold block mb-1">Caixa de Entrada Monitorada:</label>
                    <input
                      type="email"
                      value={imapUser}
                      onChange={(e) => setImapUser(e.target.value)}
                      placeholder="contsuitesistemas@gmail.com"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#00897b]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-slate-700 font-semibold">
                        Senha de Aplicativo Gmail ({imapUser || 'contsuitesistemas@gmail.com'}):
                      </label>
                      {imapConfigured && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>Salva {imapPassHint ? `(${imapPassHint})` : ''}</span>
                        </span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={imapPass}
                      onChange={(e) => setImapPass(e.target.value)}
                      placeholder={imapConfigured ? '•••••••••••••••• (salva — digite apenas para trocar)' : 'ex: abcd efgh ijkl mnop'}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-[#00897b] font-mono"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      * Crie a Senha de App logado exatamente na conta <strong>contsuitesistemas@gmail.com</strong> em Conta Google &gt; Segurança &gt; Senhas de App.
                    </p>
                    <div className="flex flex-wrap gap-2 mt-2 pt-2 border-t border-slate-200">
                      <a
                        href="https://mail.google.com/mail/u/0/#settings/fwdandpop"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3 text-teal-700" />
                        <span>1. Ativar IMAP no Gmail</span>
                      </a>
                      <a
                        href="https://myaccount.google.com/apppasswords"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3 text-amber-700" />
                        <span>2. Gerar Senha de App (Google)</span>
                      </a>
                    </div>
                  </div>

                  {imapLastInfo && !imapStatusMessage && (
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                      <strong>Último status:</strong> {imapLastInfo}
                    </div>
                  )}

                  {imapStatusMessage && (
                    <div
                      className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                        imapStatusMessage.type === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-red-50 border-red-200 text-red-700'
                      }`}
                    >
                      {imapStatusMessage.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                      <span>{imapStatusMessage.text}</span>
                    </div>
                  )}
                </div>

                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSmtpModal(false);
                      setImapStatusMessage(null);
                    }}
                    className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-800 text-xs font-semibold cursor-pointer w-full sm:w-auto"
                  >
                    Fechar
                  </button>

                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                    <button
                      type="button"
                      disabled={imapSaving}
                      onClick={() => handleSaveImap(false, false)}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Salvar
                    </button>
                    <button
                      type="button"
                      disabled={imapSaving}
                      onClick={() => handleSaveImap(true, false)}
                      className="px-3.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Testar Conexão
                    </button>
                    <button
                      type="button"
                      disabled={imapSaving}
                      onClick={() => handleSaveImap(true, true)}
                      className="px-4 py-1.5 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
                    >
                      <Inbox className="w-3.5 h-3.5" />
                      <span>{imapSaving ? 'Conectando...' : 'Salvar & Sincronizar Agora'}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* MODAL: GUIA PASSO A PASSO DE CONFIGURAÇÃO DE E-MAIL (SMTP) */}
      {showSmtpHelpModal && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowSmtpHelpModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-teal-50 text-teal-700 border border-teal-200">
                  <HelpCircle className="w-5 h-5 text-[#00897b]" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Como configurar o envio de e-mail</h3>
                  <p className="text-xs text-slate-500">Passo a passo e atalhos diretos para gerar a Senha de App</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSmtpHelpModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Gmail Section */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-slate-900 text-xs">1. Gmail (Passo a passo recomendado)</h4>
                <span className="text-[11px] font-mono text-teal-700 font-semibold">smtp.gmail.com · Porta 587</span>
              </div>

              <ol className="space-y-2 text-slate-700 list-decimal list-inside leading-relaxed">
                <li>
                  Acesse a conta Google exata que fará os disparos (dica: abra uma <strong>aba anônima</strong> se tiver mais de um Gmail conectado, para não gerar a senha na conta errada).
                </li>
                <li>
                  Em <strong>Segurança</strong>, confirme que a <strong>Verificação em duas etapas</strong> está ativada.
                </li>
                <li>
                  Acesse <strong>Senhas de app</strong>, dê um nome (ex: <code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">ContSuite</code>) e gere o código de <strong>16 caracteres</strong>.
                </li>
                <li>
                  No formulário anterior, informe o e-mail completo no campo <strong>Usuário</strong>, cole os 16 caracteres em <strong>Senha de Aplicativo</strong> e clique em <strong>Testar &amp; Salvar</strong>.
                </li>
                <li>
                  Se aparecer erro <code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">535 BadCredentials</code>, confira se a Senha de App foi criada na mesma conta do campo Usuário e clique abaixo em <strong>Liberar acesso em nuvem</strong> caso o Google tenha bloqueado o primeiro login do servidor.
                </li>
              </ol>

              <div className="pt-2 flex flex-wrap gap-2">
                <a
                  href="https://myaccount.google.com/apppasswords"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-lg bg-[#00897b] hover:bg-[#00796b] text-white font-semibold text-xs inline-flex items-center gap-1.5 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Ir direto para Senhas de App (Google)</span>
                </a>
                <a
                  href="https://myaccount.google.com/security"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 font-semibold text-xs inline-flex items-center gap-1.5 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-teal-700" />
                  <span>Segurança / 2FA (Google)</span>
                </a>
                <a
                  href="https://accounts.google.com/DisplayUnlockCaptcha"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 font-semibold text-xs inline-flex items-center gap-1.5 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-amber-600" />
                  <span>Liberar Acesso em Nuvem</span>
                </a>
              </div>
            </div>

            {/* Other Providers */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
              <h4 className="font-bold text-slate-900 text-xs">2. Outros Provedores (Outlook, Resend e SendGrid)</h4>
              <div className="space-y-2 text-slate-600">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div>
                    <p className="font-semibold text-slate-800">Outlook / Microsoft 365</p>
                    <p className="text-[11px]">Host <code className="font-mono">smtp.office365.com</code> · Porta <code className="font-mono">587</code> · Use seu e-mail e Senha de App Microsoft.</p>
                  </div>
                  <a
                    href="https://account.live.com/proofs/manage/additional"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-[11px] inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Abrir Microsoft</span>
                  </a>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div>
                    <p className="font-semibold text-slate-800">Resend</p>
                    <p className="text-[11px]">Host <code className="font-mono">smtp.resend.com</code> · Porta <code className="font-mono">587</code> · Usuário: <code className="font-mono">resend</code> · Senha: API Key.</p>
                  </div>
                  <a
                    href="https://resend.com/api-keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-[11px] inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Abrir Resend</span>
                  </a>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-800">SendGrid</p>
                    <p className="text-[11px]">Host <code className="font-mono">smtp.sendgrid.net</code> · Porta <code className="font-mono">587</code> · Usuário: <code className="font-mono">apikey</code> · Senha: API Key.</p>
                  </div>
                  <a
                    href="https://app.sendgrid.com/settings/api_keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-[11px] inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Abrir SendGrid</span>
                  </a>
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowSmtpHelpModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                Entendi, voltar para configuração
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
