import express, { Request, Response } from 'express';
import {
  getCompanies,
  getCompanyById,
  createCompany,
  updateCompany,
  upsertCompany,
  getUsers,
  getUserById,
  getUserByEmail,
  createUser,
  updateUser,
  deleteUser,
  getAssets,
  getDeletedAssetIds,
  getAssetById,
  createAsset,
  createBulkAssets,
  updateAsset,
  upsertAsset,
  deleteAsset,
  deleteBulkAssets,
  getStatements,
  getStatementById,
  saveStatement,
  deleteStatement,
  getFees,
  getFeeById,
  createFee,
  updateFee,
  recordFeePayment,
  getFeePayments,
  getAccounts,
  createAccount,
  createBulkAccounts,
  deleteAccount,
  getDatabaseStats,
  exportBackup,
  restoreBackup,
  clearDemoData,
  getDocuments,
  getDocumentById,
  getDeletedDocumentIds,
  createDocument,
  updateDocument,
  upsertDocument,
  deleteDocument,
} from './db.ts';
import {
  classifyDocumentWithAI,
  analyzePdfPagesWithAI,
  processNonExtratoDocumentWithAI,
  matchRegisteredCompanyServer,
} from './document-ai.ts';
import {
  calculateDepreciationForPeriod,
  exportToDominioSistemas,
  exportToNgKeevo,
  exportToUniversalCsv,
  exportAssetFichaCsv,
  calculateAssetDisposal,
  DepreciationPeriodType,
} from './depreciation.ts';
import {
  parseStatementWithAI,
  mergeExtractionResults,
  generateOfxFile,
  suggestAssetClassificationWithAI,
  StatementExtractionResult,
} from './ofx-ai.ts';
import { analyzeAssetFileWithAI } from './asset-ai.ts';
import { askContSuiteAgent } from './guide-ai.ts';
import { adjustScheduleWithAI } from './schedule-ai.ts';
import {
  sendEmail,
  getSmtpConfig,
  saveSmtpConfig,
  testSmtpConnection,
  SmtpConfig,
  getInboxConfig,
  saveInboxConfig,
  InboxImapConfig,
} from './email.ts';
import {
  testInboxConnection,
  syncEmailInbox,
  startInboxBackgroundPoller,
} from './email-ingest.ts';

export const apiRouter = express.Router();

// Start automatic IMAP inbox polling in the background (dev & prod)
startInboxBackgroundPoller();

// Stream-safe body parser compatible with both Vite Connect, Vercel Serverless, and standalone Express
apiRouter.use((req: any, res: any, next: any) => {
  if (
    req._body ||
    req.readableEnded ||
    (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0)
  ) {
    if (!req.body) req.body = {};
    return next();
  }
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    req.body = {};
    return next();
  }

  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => {
    chunks.push(chunk);
  });
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf-8');
    if (raw) {
      try {
        req.body = JSON.parse(raw);
      } catch {
        req.body = { rawText: raw };
      }
    } else {
      req.body = {};
    }
    next();
  });
  req.on('error', (err: any) => {
    next(err);
  });

  if (typeof req.resume === 'function') {
    req.resume();
  }
});

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Helper to dynamically resolve the real origin/base URL of the app
function getAppBaseUrl(req: Request): string {
  const origin = req.get('origin');
  if (origin && !origin.includes('localhost:3000')) return origin;
  const referer = req.get('referer');
  if (referer) {
    try {
      const u = new URL(referer);
      return u.origin;
    } catch {}
  }
  const host = req.get('host');
  if (host) {
    const proto = req.secure || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
    return `${proto}://${host}`;
  }
  return '';
}

const EMAIL_BASIC_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function maskAppPasswordHint(pass?: string): string {
  if (!pass) return '';
  if (pass.length >= 4) {
    return `•••• •••• •••• ${pass.slice(-4)}`;
  }
  return '••••••••';
}

function buildInviteCopyList(recipientEmail: string, body: any): { ccList: string[]; ccString: string } {
  const normRecipient = String(recipientEmail || '').toLowerCase().trim();
  const candidates: string[] = [];

  // Default: send copies to ContSuite and Master Admin unless explicitly disabled
  if (body?.copyContSuite !== false) {
    candidates.push('contsuitesistemas@gmail.com');
  }
  if (body?.copyAdmin !== false) {
    candidates.push('rodrigobento1979@gmail.com');
  }
  if (typeof body?.extraCc === 'string' && body.extraCc.trim()) {
    body.extraCc
      .split(/[,;\s]+/)
      .map((s: string) => s.trim())
      .filter(Boolean)
      .forEach((s: string) => candidates.push(s));
  }
  if (Array.isArray(body?.ccEmails)) {
    body.ccEmails
      .map((s: any) => String(s || '').trim())
      .filter(Boolean)
      .forEach((s: string) => candidates.push(s));
  }

  const seen = new Set<string>();
  const ccList: string[] = [];
  for (const raw of candidates) {
    const clean = raw.toLowerCase().trim();
    if (!clean || clean === normRecipient || seen.has(clean)) continue;
    if (EMAIL_BASIC_REGEX.test(clean)) {
      seen.add(clean);
      ccList.push(clean);
    }
  }
  return { ccList, ccString: ccList.join(', ') };
}

// Health check
apiRouter.get('/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ---------------------------------------------------------
// AUTH & CONTEXT
// ---------------------------------------------------------
apiRouter.post('/auth/login', (req: Request, res: Response) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: 'E-mail obrigatório' });
    }

    const normEmail = email.toLowerCase().trim();
    let user = getUserByEmail(normEmail);

    // If master admin email, ensure active admin
    if (normEmail === 'rodrigobento1979@gmail.com') {
      if (!user) {
        user = createUser({
          name: 'Rodrigo Bento',
          email: 'rodrigobento1979@gmail.com',
          role: 'admin',
          companyId: 'comp-master',
          status: 'active',
        });
      }
    }

    if (!user) {
      return res.status(404).json({
        error: 'Usuário não encontrado. Solicite o convite ao Administrador (Rodrigo Bento).',
      });
    }

    // Auto-activate user on first login if status was pending
    if (user.status === 'pending') {
      user = updateUser(user.id, { status: 'active' }) || user;
    }

    const company = getCompanyById(user.companyId);

    return res.json({
      user,
      company,
    });
  } catch (err: any) {
    console.error('Error in login:', err);
    return res.status(500).json({ error: err.message || 'Erro ao autenticar' });
  }
});

// ---------------------------------------------------------
// USERS & INVITATIONS (ADMIN ONLY)
// ---------------------------------------------------------
apiRouter.get('/users', (req: Request, res: Response) => {
  try {
    const users = getUsers();
    const companies = getCompanies();
    const usersWithCompany = users.map(u => ({
      ...u,
      company: companies.find(c => c.id === u.companyId),
    }));
    return res.json(usersWithCompany);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/users/invite', async (req: Request, res: Response) => {
  try {
    const { name, email, role, companyName, cnpj, existingCompanyId } = req.body;

    if (!email || !name) {
      return res.status(400).json({ error: 'Nome e E-mail são obrigatórios.' });
    }

    const existingUser = getUserByEmail(email);
    if (existingUser) {
      return res.status(400).json({ error: 'Já existe um usuário cadastrado com este e-mail.' });
    }

    let targetCompanyId = existingCompanyId;

    // Se for cadastrar uma nova empresa para o usuário
    if (!targetCompanyId) {
      const newComp = createCompany({
        name: companyName || `Empresa de ${name}`,
        cnpj: cnpj || '00.000.000/0001-00',
        fantasyName: companyName || name,
        contactEmail: email,
        phone: '',
        accountingSystem: 'dominio',
        createdByEmail: email.toLowerCase().trim(),
        createdByName: name,
        chartOfAccounts: {
          assetDefaultAccount: '1.2.3.01.0001',
          depreciationExpenseAccount: '3.1.2.04.0010',
          accumulatedDepreciationAccount: '1.2.3.09.0001',
        },
      });
      targetCompanyId = newComp.id;
    }

    const invitationToken = 'inv-' + Math.random().toString(36).substring(2, 10) + '-' + Date.now().toString(36);
    const defaultPassword = 'ContSuite@2026';

    const newUser = createUser({
      name,
      email: email.toLowerCase().trim(),
      role: role || 'client',
      companyId: targetCompanyId,
      status: 'pending',
      invitationToken,
      invitedAt: new Date().toISOString(),
      defaultPassword,
    } as any);

    const company = getCompanyById(targetCompanyId);
    const baseUrl = getAppBaseUrl(req);
    const invitationLink = baseUrl ? `${baseUrl}/?email=${encodeURIComponent(newUser.email)}` : `/?email=${encodeURIComponent(newUser.email)}`;

    // Template do e-mail de convite com cópias de confirmação (ContSuite e Administrador Master)
    const { ccList, ccString } = buildInviteCopyList(newUser.email, req.body);
    const adminCopyEmail = ccString || 'contsuitesistemas@gmail.com, rodrigobento1979@gmail.com';
    const ccCopyNoticeText = ccList.length > 0
      ? `\n\n* Cópia de confirmação enviada para: ${ccString}`
      : '';
    const emailSubject = `Convite de Acesso ao ContSuite Contábil - ${company?.fantasyName || 'Sua Empresa'}`;
    const plainText = `Olá, ${newUser.name}!\n\nO Administrador Rodrigo Bento liberou o seu acesso exclusivo ao ContSuite Contábil para a empresa ${company?.fantasyName || company?.name || 'sua empresa'}.\n\nCredenciais de Acesso:\nE-mail: ${newUser.email}\nSenha Padrão Provisória: ${defaultPassword}\nLink de Acesso Direto: ${invitationLink}${ccCopyNoticeText}`;
    const mailtoCcParam = ccList.length > 0 ? `cc=${encodeURIComponent(ccList.join(','))}&` : '';
    const mailtoLink = `mailto:${encodeURIComponent(newUser.email)}?${mailtoCcParam}subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(plainText)}`;

    const ccHtmlBanner = ccList.length > 0
      ? `<div style="background-color: #ecfeff; border: 1px solid #a5f3fc; border-radius: 8px; padding: 10px 14px; margin-bottom: 16px; font-size: 12px; color: #0e7490;">
            <strong>✓ Cópia de Confirmação (CC):</strong> Enviada para <code>${escapeHtml(ccString)}</code>.
          </div>`
      : '';

    const emailPreview = {
      to: newUser.email,
      cc: ccString,
      ccList,
      from: 'sistema@contsuite.com.br (Rodrigo Bento - Administrador)',
      subject: emailSubject,
      invitationLink,
      defaultPassword,
      adminCopy: ccString,
      adminCopySent: ccList.length > 0,
      plainText,
      mailtoLink,
      sentAt: new Date().toISOString(),
      bodyHtml: `
        <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; background: #ffffff;">
          <div style="background-color: #004d40; padding: 16px; border-radius: 8px; text-align: center; margin-bottom: 20px;">
            <h2 style="color: #ffffff; margin: 0; font-size: 20px;">ContSuite Contábil</h2>
            <p style="color: #a7ffeb; margin: 4px 0 0 0; font-size: 12px;">Acesso Corporativo Exclusivo</p>
          </div>

          ${ccHtmlBanner}

          <p>Olá, <strong>${escapeHtml(newUser.name)}</strong>!</p>
          <p>O Administrador <strong>Rodrigo Bento</strong> cadastrou o seu acesso corporativo exclusivo para a empresa <strong>${escapeHtml(company?.name || 'sua empresa')}</strong>.</p>
          
          <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; margin: 20px 0;">
            <p style="margin: 0 0 8px 0; font-weight: bold; color: #166534; font-size: 14px;">Suas Credenciais de Acesso Inicial:</p>
            <p style="margin: 4px 0; font-size: 13px;"><strong>E-mail de Login:</strong> <code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px;">${escapeHtml(newUser.email)}</code></p>
            <p style="margin: 4px 0; font-size: 13px;"><strong>Senha Padrão Provisória:</strong> <code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-weight: bold; color: #004d40;">${escapeHtml(defaultPassword)}</code></p>
            <p style="margin: 8px 0 0 0; font-size: 11px; color: #15803d;">* Ao realizar o primeiro login, você poderá alterar esta senha para sua senha pessoal.</p>
          </div>

          <p>No sistema você terá acesso estrito e isolado somente à sua empresa cadastrada:</p>
          <ul style="font-size: 13px; line-height: 1.6; color: #334155;">
            <li>Controle de Ativo Permanente e Cálculo de Depreciação (CPC 27)</li>
            <li>Exportação Contábil para sistemas NG (Keevo), Domínio, Questor</li>
            <li>Conversor de Extratos Bancários (PDF e Foto) para arquivo OFX com Inteligência Artificial</li>
            <li>Controle Financeiro de Honorários Contábeis</li>
          </ul>

          <div style="margin: 28px 0; text-align: center;">
            <a href="${escapeHtml(invitationLink)}" style="background-color: #00897b; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block;">
              Acessar ContSuite com E-mail e Senha
            </a>
          </div>

          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
          <p style="font-size: 11px; color: #94a3b8; text-align: center;">
            ContSuite Contábil • Segurança e Isolamento de Dados por Empresa${ccList.length > 0 ? ` • Cópia CC: ${escapeHtml(ccString)}` : ''}
          </p>
        </div>
      `,
    };

    // Tenta envio direto para a caixa postal via SMTP (se configurado)
    let directDelivery: { sent: boolean; error?: string; messageId?: string; senderAddress?: string } = {
      sent: false,
      error: 'SMTP não configurado',
    };
    try {
      directDelivery = await sendEmail({
        to: newUser.email,
        cc: ccString || undefined,
        subject: emailSubject,
        html: emailPreview.bodyHtml,
        text: plainText,
      });
    } catch (e: any) {
      directDelivery = { sent: false, error: e.message };
    }

    const emailPreviewWithDelivery = {
      ...emailPreview,
      directDelivery,
    };

    const message = directDelivery.sent
      ? ccList.length > 0
        ? `E-mail enviado diretamente para ${newUser.email} com cópia de confirmação para ${ccString}!`
        : `E-mail enviado diretamente para ${newUser.email}!`
      : `Convite gerado para ${newUser.email}. Configure os dados de SMTP nas configurações para envio 100% automático pela nuvem.`;

    return res.json({
      success: true,
      user: newUser,
      company,
      emailPreview: emailPreviewWithDelivery,
      adminCopyEmail,
      ccList,
      directDelivery,
      message,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Update user (e.g. activate pending user, change role or name)
apiRouter.patch('/users/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updates = req.body;
    const updated = updateUser(id, updates);
    if (!updated) {
      return res.status(404).json({ error: 'Usuário não encontrado' });
    }
    const companies = getCompanies();
    return res.json({
      ...updated,
      company: companies.find(c => c.id === updated.companyId),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Delete user or cancel invitation (resilient: returns success even if already deleted from db.json)
apiRouter.delete('/users/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const deleted = deleteUser(id);
    return res.json({ success: true, deletedUser: deleted || { id } });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Sync user from client / Firestore to backend memory & disk
apiRouter.post('/users/sync', (req: Request, res: Response) => {
  try {
    const { user, company } = req.body;
    if (!user || !user.email) {
      return res.status(400).json({ error: 'Dados do usuário inválidos' });
    }
    const normEmail = user.email.toLowerCase().trim();
    let syncedCompany = company?.id ? getCompanyById(company.id) : undefined;
    if (company && !syncedCompany) {
      syncedCompany = company.id ? upsertCompany(company) : createCompany(company);
    }

    let existing = getUserByEmail(normEmail);
    if (!existing) {
      existing = createUser({
        name: user.name || normEmail.split('@')[0],
        email: normEmail,
        role: user.role || 'client',
        companyId: user.companyId || syncedCompany?.id || 'comp-master',
        status: user.status || 'active',
        invitationToken: user.invitationToken,
        invitedAt: user.invitedAt,
      });
    }
    const targetComp = getCompanyById(existing.companyId) || syncedCompany;
    return res.json({ success: true, user: existing, company: targetComp });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Resend / regenerate invitation with administrative copy to rodrigobento1979@gmail.com
apiRouter.post('/users/:id/resend-invite', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    let user = getUserById(id) || getUserByEmail(id);

    // If running on a stateless lambda and user was passed in body
    if (!user && req.body?.user?.email) {
      const bUser = req.body.user;
      user = createUser({
        name: bUser.name || bUser.email.split('@')[0],
        email: bUser.email.toLowerCase().trim(),
        role: bUser.role || 'client',
        companyId: bUser.companyId || 'comp-master',
        status: bUser.status || 'active',
      });
    }

    if (!user) {
      return res.status(404).json({ error: 'Usuário não encontrado' });
    }

    const newToken = 'inv-' + Math.random().toString(36).substring(2, 10) + '-' + Date.now().toString(36);
    // Keep user's active status if they have already activated, so resending doesn't lock them out
    const currentStatus = user.status || 'active';
    const updated = updateUser(user.id, {
      invitationToken: newToken,
      invitedAt: new Date().toISOString(),
      status: currentStatus,
    }) || user;

    const company = getCompanyById(user.companyId);
    const defaultPassword = 'ContSuite@2026';
    const baseUrl = getAppBaseUrl(req);
    const invitationLink = baseUrl ? `${baseUrl}/?email=${encodeURIComponent(user.email)}` : `/?email=${encodeURIComponent(user.email)}`;

    const { ccList, ccString } = buildInviteCopyList(user.email, req.body);
    const adminCopyEmail = ccString || 'contsuitesistemas@gmail.com, rodrigobento1979@gmail.com';
    const ccCopyNoticeText = ccList.length > 0
      ? `\n\n* Cópia de confirmação enviada para: ${ccString}`
      : '';
    const emailSubject = `[Reenvio de Convite] Acesso ao ContSuite Contábil - ${company?.fantasyName || 'Sua Empresa'}`;
    const plainText = `Olá, ${user.name}!\n\nO Administrador Rodrigo Bento reenviou o seu convite de acesso ao ContSuite Contábil para a empresa ${company?.fantasyName || company?.name || 'sua empresa'}.\n\nCredenciais de Acesso:\nE-mail de Login: ${user.email}\nSenha Padrão Provisória: ${defaultPassword}\nLink de Acesso: ${invitationLink}${ccCopyNoticeText}`;
    const mailtoCcParam = ccList.length > 0 ? `cc=${encodeURIComponent(ccList.join(','))}&` : '';
    const mailtoLink = `mailto:${encodeURIComponent(user.email)}?${mailtoCcParam}subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(plainText)}`;

    const ccHtmlBanner = ccList.length > 0
      ? `<div style="background-color: #ecfeff; border: 1px solid #a5f3fc; border-radius: 8px; padding: 10px 14px; margin-bottom: 16px; font-size: 12px; color: #0e7490;">
            <strong>✓ Cópia de Confirmação (CC):</strong> Enviada para <code>${escapeHtml(ccString)}</code>.
          </div>`
      : '';

    const emailPreview = {
      to: user.email,
      cc: ccString,
      ccList,
      from: 'sistema@contsuite.com.br (Rodrigo Bento - Administrador)',
      subject: emailSubject,
      invitationLink,
      defaultPassword,
      adminCopy: ccString,
      adminCopySent: ccList.length > 0,
      plainText,
      mailtoLink,
      sentAt: new Date().toISOString(),
      bodyHtml: `
        <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; background: #ffffff;">
          <div style="background-color: #004d40; padding: 16px; border-radius: 8px; text-align: center; margin-bottom: 20px;">
            <h2 style="color: #ffffff; margin: 0; font-size: 20px;">ContSuite Contábil</h2>
            <p style="color: #a7ffeb; margin: 4px 0 0 0; font-size: 12px;">Reenvio de Convite de Acesso</p>
          </div>

          ${ccHtmlBanner}

          <p>Olá, <strong>${escapeHtml(user.name)}</strong>!</p>
          <p>O Administrador <strong>Rodrigo Bento</strong> reenviou suas credenciais de acesso corporativo exclusivo para a empresa <strong>${escapeHtml(company?.name || 'sua empresa')}</strong>.</p>
          
          <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; margin: 20px 0;">
            <p style="margin: 0 0 8px 0; font-weight: bold; color: #166534; font-size: 14px;">Suas Credenciais de Acesso:</p>
            <p style="margin: 4px 0; font-size: 13px;"><strong>E-mail de Login:</strong> <code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px;">${escapeHtml(user.email)}</code></p>
            <p style="margin: 4px 0; font-size: 13px;"><strong>Senha Padrão Provisória:</strong> <code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-weight: bold; color: #004d40;">${escapeHtml(defaultPassword)}</code></p>
          </div>

          <div style="margin: 28px 0; text-align: center;">
            <a href="${escapeHtml(invitationLink)}" style="background-color: #00897b; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block;">
              Acessar ContSuite com E-mail e Senha
            </a>
          </div>

          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
          <p style="font-size: 11px; color: #94a3b8; text-align: center;">
            ContSuite Contábil • Segurança e Isolamento de Dados por Empresa${ccList.length > 0 ? ` • Cópia CC: ${escapeHtml(ccString)}` : ''}
          </p>
        </div>
      `,
    };

    // Tenta envio direto para a caixa postal via SMTP (se configurado)
    let directDelivery: { sent: boolean; error?: string; messageId?: string; senderAddress?: string } = {
      sent: false,
      error: 'SMTP não configurado',
    };
    try {
      directDelivery = await sendEmail({
        to: user.email,
        cc: ccString || undefined,
        subject: emailSubject,
        html: emailPreview.bodyHtml,
        text: plainText,
      });
    } catch (e: any) {
      directDelivery = { sent: false, error: e.message };
    }

    const emailPreviewWithDelivery = {
      ...emailPreview,
      directDelivery,
    };

    const message = directDelivery.sent
      ? ccList.length > 0
        ? `E-mail reenviado diretamente para ${user.email} com cópia de confirmação para ${ccString}!`
        : `E-mail reenviado diretamente para ${user.email}!`
      : `Convite reenviado para ${user.email}${ccList.length > 0 ? ` com cópia para ${ccString}` : ''}.`;

    return res.json({
      success: true,
      user: { ...updated, company },
      emailPreview: emailPreviewWithDelivery,
      adminCopyEmail,
      ccList,
      directDelivery,
      message,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------
// EMAIL SETTINGS & SMTP CONFIGURATION
// ---------------------------------------------------------
apiRouter.get('/email/settings', (req: Request, res: Response) => {
  try {
    const cfg = getSmtpConfig();
    return res.json({
      configured: Boolean(cfg && cfg.pass && cfg.user),
      hasPassword: Boolean(cfg?.pass),
      passHint: maskAppPasswordHint(cfg?.pass),
      host: cfg?.host || '',
      port: cfg?.port || 587,
      secure: cfg?.secure || false,
      user: cfg?.user || '',
      fromName: cfg?.fromName || 'ContSuite Contábil',
      fromEmail: cfg?.fromEmail || '',
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/email/settings', async (req: Request, res: Response) => {
  try {
    const existing = getSmtpConfig();
    const { host, port, secure, user, pass, fromName, fromEmail, testNow, testRecipient } = req.body || {};

    const cleanHost = String(host || existing?.host || 'smtp.gmail.com').trim();
    const cleanUser = String(user || existing?.user || '').trim();
    const rawPass = typeof pass === 'string' && pass.trim() && pass !== '__KEEP__'
      ? pass
      : (existing?.pass || '');

    if (!cleanHost || !cleanUser || !rawPass) {
      return res.status(400).json({ error: 'Host SMTP, Usuário/E-mail e Senha de Aplicativo são obrigatórios.' });
    }

    const numericPort = Number(port) || existing?.port || 587;
    const isGmail = cleanHost.toLowerCase().includes('gmail') || cleanUser.toLowerCase().endsWith('@gmail.com');
    const cleanPass = isGmail ? rawPass.replace(/\s+/g, '') : rawPass.trim();

    const cfg: SmtpConfig = {
      host: cleanHost,
      port: numericPort,
      secure: numericPort === 465 ? true : Boolean(secure),
      user: cleanUser,
      pass: cleanPass,
      fromName: fromName?.trim() || existing?.fromName || 'ContSuite Contábil',
      fromEmail: fromEmail?.trim() || existing?.fromEmail || cleanUser,
    };

    // Persist first so credentials are never discarded even if SMTP verification fails
    saveSmtpConfig(cfg);

    let testResult: any = null;
    if (testNow) {
      const targetTestEmail = String(testRecipient || cfg.user || 'rodrigobento1979@gmail.com').trim();
      testResult = await testSmtpConnection(cfg, targetTestEmail);
      if (!testResult.success) {
        return res.status(400).json({
          error: testResult.message || 'Falha ao validar conexão SMTP.',
          saved: true,
          passHint: maskAppPasswordHint(cfg.pass),
          testResult,
        });
      }
    }

    return res.json({
      success: true,
      saved: true,
      passHint: maskAppPasswordHint(cfg.pass),
      message: testResult?.message || 'Configurações de e-mail SMTP salvas com sucesso no ContSuite!',
      testResult,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/email/test', async (req: Request, res: Response) => {
  try {
    const cfg = getSmtpConfig();
    if (!cfg) {
      return res.status(400).json({ error: 'Nenhum servidor SMTP configurado no momento.' });
    }
    const recipient = req.body?.recipient || cfg.user || 'rodrigobento1979@gmail.com';
    const result = await testSmtpConnection(cfg, recipient);
    if (!result.success) {
      return res.status(400).json({ error: result.message });
    }
    return res.json({ success: true, message: result.message });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------
// INBOX IMAP AUTO-INGEST (contsuitesistemas@gmail.com -> Arquivos)
// ---------------------------------------------------------
apiRouter.get('/email/inbox-settings', (req: Request, res: Response) => {
  try {
    const cfg = getInboxConfig();
    return res.json({
      configured: Boolean(cfg.pass && cfg.user),
      hasPassword: Boolean(cfg.pass),
      passHint: maskAppPasswordHint(cfg.pass),
      enabled: cfg.enabled,
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      user: cfg.user,
      pollIntervalSeconds: cfg.pollIntervalSeconds,
      autoTriggerOfx: cfg.autoTriggerOfx,
      lastCheckedAt: cfg.lastCheckedAt || null,
      lastStatus: cfg.lastStatus || 'idle',
      lastMessage: cfg.lastMessage || '',
      lastImportedCount: cfg.lastImportedCount || 0,
      totalImportedCount: cfg.totalImportedCount || 0,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/email/inbox-settings', async (req: Request, res: Response) => {
  try {
    const existing = getInboxConfig();
    const {
      enabled,
      host,
      port,
      secure,
      user,
      pass,
      pollIntervalSeconds,
      autoTriggerOfx,
      testNow,
      syncNow,
    } = req.body || {};

    const cleanHost = String(host || existing.host || 'imap.gmail.com').trim();
    const cleanUser = String(user || existing.user || 'contsuitesistemas@gmail.com').trim();
    const rawPass = typeof pass === 'string' && pass.trim() && pass !== '__KEEP__'
      ? pass
      : existing.pass;

    if (!cleanHost || !cleanUser || !rawPass) {
      return res.status(400).json({
        error: 'Informe o servidor IMAP, o e-mail (contsuitesistemas@gmail.com) e a Senha de Aplicativo.',
      });
    }

    const isGmail = cleanHost.toLowerCase().includes('gmail') || cleanUser.toLowerCase().endsWith('@gmail.com');
    const cleanPass = isGmail ? rawPass.replace(/\s+/g, '') : rawPass.trim();

    const numericPort = Number(port) || existing.port || 993;
    const nextCfg: InboxImapConfig = {
      ...existing,
      enabled: enabled !== undefined ? Boolean(enabled) : true,
      host: cleanHost,
      port: numericPort,
      secure: numericPort === 143 ? false : secure !== undefined ? Boolean(secure) : true,
      user: cleanUser,
      pass: cleanPass,
      pollIntervalSeconds: Math.max(30, Number(pollIntervalSeconds) || existing.pollIntervalSeconds || 60),
      autoTriggerOfx: autoTriggerOfx !== undefined ? Boolean(autoTriggerOfx) : true,
    };

    // Always persist the App Password and settings BEFORE testing so a failed test never erases saved credentials
    saveInboxConfig(nextCfg);

    if (testNow) {
      const testRes = await testInboxConnection(nextCfg);
      if (!testRes.success) {
        saveInboxConfig({
          ...nextCfg,
          lastStatus: 'error',
          lastMessage: testRes.message,
          lastCheckedAt: new Date().toISOString(),
        });
        return res.status(400).json({
          error: testRes.message,
          saved: true,
          passHint: maskAppPasswordHint(nextCfg.pass),
          testResult: testRes,
        });
      }
      saveInboxConfig({
        ...nextCfg,
        lastStatus: 'ok',
        lastMessage: testRes.message,
        lastCheckedAt: new Date().toISOString(),
      });

      let syncRes = null;
      if (syncNow) {
        syncRes = await syncEmailInbox({ maxMessages: 15 });
      }

      return res.json({
        success: true,
        saved: true,
        passHint: maskAppPasswordHint(nextCfg.pass),
        message: syncRes?.importedDocuments?.length
          ? `${testRes.message} ${syncRes.message}`
          : testRes.message,
        testResult: testRes,
        syncResult: syncRes,
      });
    }

    return res.json({
      success: true,
      saved: true,
      passHint: maskAppPasswordHint(nextCfg.pass),
      message: 'Configurações de recebimento automático (IMAP) e Senha de App salvas com sucesso!',
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Hydrate SMTP/IMAP settings stored in Firestore into backend memory & disk (e.g. after Cloud container restart)
apiRouter.post('/email/sync-settings', (req: Request, res: Response) => {
  try {
    const { adminEmail, smtp, imap, force } = req.body || {};
    const normEmail = String(adminEmail || '').toLowerCase().trim();
    if (normEmail !== 'rodrigobento1979@gmail.com' && normEmail !== 'contsuitesistemas@gmail.com') {
      return res.status(403).json({ error: 'Apenas o Administrador Master pode sincronizar configurações de e-mail.' });
    }

    let syncedSmtp = false;
    let syncedImap = false;

    if (smtp && smtp.host && smtp.user && smtp.pass) {
      const existingSmtp = getSmtpConfig();
      if (!existingSmtp?.pass || Boolean(force)) {
        const numericPort = Number(smtp.port) || 587;
        saveSmtpConfig({
          host: String(smtp.host).trim(),
          port: numericPort,
          secure: numericPort === 465 ? true : Boolean(smtp.secure),
          user: String(smtp.user).trim(),
          pass: String(smtp.pass),
          fromName: String(smtp.fromName || 'ContSuite Contábil').trim(),
          fromEmail: String(smtp.fromEmail || smtp.user).trim(),
        });
        syncedSmtp = true;
      }
    }

    if (imap && imap.host && imap.user && imap.pass) {
      const existingImap = getInboxConfig();
      if (!existingImap?.pass || Boolean(force)) {
        const numericPort = Number(imap.port) || 993;
        saveInboxConfig({
          ...existingImap,
          enabled: imap.enabled !== undefined ? Boolean(imap.enabled) : true,
          host: String(imap.host).trim(),
          port: numericPort,
          secure: numericPort === 143 ? false : Boolean(imap.secure !== false),
          user: String(imap.user).trim(),
          pass: String(imap.pass),
          pollIntervalSeconds: Math.max(30, Number(imap.pollIntervalSeconds) || 60),
          autoTriggerOfx: imap.autoTriggerOfx !== undefined ? Boolean(imap.autoTriggerOfx) : true,
        });
        syncedImap = true;
      }
    }

    return res.json({
      success: true,
      syncedSmtp,
      syncedImap,
      smtpConfigured: Boolean(getSmtpConfig()?.pass),
      imapConfigured: Boolean(getInboxConfig()?.pass),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/email/sync-inbox', async (req: Request, res: Response) => {
  try {
    const { forceAllRecent, maxMessages, silentIfUnconfigured } = req.body || {};
    const result = await syncEmailInbox({
      forceAllRecent: Boolean(forceAllRecent),
      maxMessages: maxMessages ? Number(maxMessages) : 20,
      silentIfUnconfigured: Boolean(silentIfUnconfigured),
    });
    if (!result.success && !silentIfUnconfigured) {
      return res.status(400).json({
        error: result.error || result.message,
        ...result,
      });
    }
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Erro ao sincronizar caixa de e-mail.' });
  }
});

// ---------------------------------------------------------
// COMPANIES
// ---------------------------------------------------------
apiRouter.get('/companies', (req: Request, res: Response) => {
  try {
    const { companyId, userId, email } = req.query;
    const all = getCompanies();
    const normEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';
    const isMaster = normEmail === 'rodrigobento1979@gmail.com' || normEmail === 'contsuitesistemas@gmail.com';
    // Strict isolation: only Master Admin receives ALL companies; every other user sees only their own company or companies they registered
    if (!isMaster) {
      const filtered = all.filter(c =>
        (companyId && c.id === companyId) ||
        (userId && c.createdByUserId === userId) ||
        (normEmail && c.createdByEmail?.toLowerCase().trim() === normEmail)
      );
      return res.json(filtered);
    }
    return res.json(all);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/companies', (req: Request, res: Response) => {
  try {
    const {
      name,
      cnpj,
      fantasyName,
      contactEmail,
      phone,
      accountingSystem,
      chartOfAccounts,
      adminEmail,
      adminName,
      createdByUserId,
      createdByEmail,
      createdByName,
    } = req.body;
    if (!name || !cnpj) {
      return res.status(400).json({ error: 'Razão Social e CNPJ são obrigatórios.' });
    }
    const newComp = createCompany({
      name,
      cnpj,
      fantasyName: fantasyName || name,
      contactEmail: contactEmail || '',
      phone: phone || '',
      accountingSystem: accountingSystem || 'dominio',
      chartOfAccounts,
      adminEmail: adminEmail || 'rodrigobento1979@gmail.com',
      adminName: adminName || 'Rodrigo Bento',
      createdByUserId,
      createdByEmail,
      createdByName,
    });
    return res.json(newComp);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/companies/sync', (req: Request, res: Response) => {
  try {
    const incoming = Array.isArray(req.body?.companies)
      ? req.body.companies
      : req.body?.company
        ? [req.body.company]
        : [];
    const synced = incoming
      .filter((c: any) => c && c.id && c.name)
      .map((c: any) => upsertCompany(c));
    return res.json({ success: true, count: synced.length, companies: getCompanies() });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.put('/companies/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updated = updateCompany(id, req.body);
    if (!updated) {
      return res.status(404).json({ error: 'Empresa não encontrada.' });
    }
    return res.json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------
// ASSETS (ATIVO PERMANENTE / IMOBILIZADO)
// ---------------------------------------------------------
apiRouter.get('/assets', (req: Request, res: Response) => {
  try {
    const { companyId } = req.query;
    const assets = getAssets(companyId as string);
    return res.json(assets);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/assets', (req: Request, res: Response) => {
  try {
    const {
      companyId,
      tagNumber,
      description,
      category,
      categoryLabel,
      acquisitionDate,
      depreciationStartDate,
      acquisitionValue,
      residualValue,
      annualRate,
      usefulLifeMonths,
      costCenter,
      location,
      supplier,
      invoiceNumber,
      debitAccount,
      creditAccount,
      assetAccount,
      status,
      initialAccumulatedDepreciation,
      initialAccumulatedDepreciationDate,
      assetGroup,
      assetClass,
      postToTrialBalance,
      notes,
    } = req.body;

    if (!companyId || !description || !acquisitionDate || acquisitionValue === undefined) {
      return res.status(400).json({ error: 'Empresa, descrição, data e valor de aquisição são obrigatórios.' });
    }

    const validStatus =
      status === 'baixado' || status === 'totalmente_depreciado' || status === 'em_manutencao'
        ? status
        : 'ativo';

    const newAsset = createAsset({
      companyId,
      tagNumber: tagNumber || `PAT-${Math.floor(1000 + Math.random() * 9000)}`,
      description,
      category: category || 'outro',
      categoryLabel: categoryLabel || 'Diversos',
      acquisitionDate,
      depreciationStartDate: depreciationStartDate || acquisitionDate,
      acquisitionValue: Number(acquisitionValue),
      residualValue: Number(residualValue || 0),
      annualRate: Number(annualRate || 10),
      usefulLifeMonths: Number(usefulLifeMonths || 120),
      costCenter: costCenter || 'Administrativo',
      location: location || 'Sede Principal',
      supplier: supplier || '',
      invoiceNumber: invoiceNumber || '',
      debitAccount: debitAccount || '3.1.2.04.0010',
      creditAccount: creditAccount || '1.2.3.09.0001',
      assetAccount: assetAccount || '1.2.3.01.0001',
      status: validStatus,
      initialAccumulatedDepreciation:
        initialAccumulatedDepreciation !== undefined && initialAccumulatedDepreciation !== null
          ? Number(initialAccumulatedDepreciation)
          : undefined,
      initialAccumulatedDepreciationDate: initialAccumulatedDepreciationDate || undefined,
      assetGroup: assetGroup || undefined,
      assetClass: assetClass || undefined,
      postToTrialBalance: postToTrialBalance !== undefined ? Boolean(postToTrialBalance) : undefined,
      notes: notes || '',
    });

    return res.json(newAsset);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.put('/assets/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updated = updateAsset(id, req.body);
    if (!updated) {
      return res.status(404).json({ error: 'Ativo não encontrado.' });
    }
    return res.json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.delete('/assets/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = deleteAsset(id);
    return res.json({
      success: true,
      removedFromServer: result.removed,
      tombstoned: result.tombstoned,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/assets/bulk', (req: Request, res: Response) => {
  try {
    const { companyId, assets: rawAssets } = req.body || {};
    if (!Array.isArray(rawAssets) || rawAssets.length === 0) {
      return res.status(400).json({ error: 'Informe uma lista de ativos para cadastro em lote.' });
    }
    const normalized = rawAssets
      .filter((a: any) => a && (a.companyId || companyId) && a.description)
      .map((a: any) => {
        const acqDate = a.acquisitionDate || a.depreciationStartDate || new Date().toISOString().slice(0, 10);
        const validStatus =
          a.status === 'baixado' || a.status === 'totalmente_depreciado' || a.status === 'em_manutencao'
            ? a.status
            : 'ativo';
        return {
          companyId: a.companyId || companyId,
          tagNumber: a.tagNumber || `PAT-${Math.floor(1000 + Math.random() * 9000)}`,
          description: String(a.description).trim(),
          category: a.category || 'outro',
          categoryLabel: a.categoryLabel || 'Diversos',
          acquisitionDate: acqDate,
          depreciationStartDate: a.depreciationStartDate || acqDate,
          acquisitionValue: Number(a.acquisitionValue || 0),
          residualValue: Number(a.residualValue || 0),
          annualRate: Number(a.annualRate || 10),
          usefulLifeMonths: Number(a.usefulLifeMonths || 120),
          costCenter: a.costCenter || 'Administrativo',
          location: a.location || 'Sede Principal',
          supplier: a.supplier || '',
          invoiceNumber: a.invoiceNumber || '',
          debitAccount: a.debitAccount || '3.1.2.04.0010',
          creditAccount: a.creditAccount || '1.2.3.09.0001',
          assetAccount: a.assetAccount || '1.2.3.01.0001',
          status: validStatus,
          initialAccumulatedDepreciation:
            a.initialAccumulatedDepreciation !== undefined && a.initialAccumulatedDepreciation !== null
              ? Number(a.initialAccumulatedDepreciation)
              : undefined,
          initialAccumulatedDepreciationDate: a.initialAccumulatedDepreciationDate || undefined,
          assetGroup: a.assetGroup || undefined,
          assetClass: a.assetClass || undefined,
          postToTrialBalance: a.postToTrialBalance !== undefined ? Boolean(a.postToTrialBalance) : undefined,
          notes: a.notes || '',
        };
      });

    if (normalized.length === 0) {
      return res.status(400).json({ error: 'Nenhum bem válido encontrado no lote enviado.' });
    }
    const created = createBulkAssets(normalized);
    return res.json({ success: true, count: created.length, assets: created });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/assets/bulk-delete', (req: Request, res: Response) => {
  try {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'Informe os IDs dos bens para exclusão em lote.' });
    }
    const result = deleteBulkAssets(ids);
    return res.json({
      success: true,
      removedCount: result.removedCount,
      tombstonedCount: result.tombstonedCount,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/assets/sync', (req: Request, res: Response) => {
  try {
    const { companyId, assets: incoming } = req.body || {};
    const deletedSet = new Set(getDeletedAssetIds());
    if (Array.isArray(incoming)) {
      incoming.forEach((a: any) => {
        if (a && a.id && (a.companyId || companyId) && !deletedSet.has(a.id)) {
          upsertAsset({ ...a, companyId: a.companyId || companyId });
        }
      });
    }
    return res.json({
      success: true,
      assets: getAssets(companyId as string),
      deletedIds: Array.from(deletedSet),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// IA extraction of multi-sheet spreadsheets (including summary tabs), PDFs, images, and XMLs for step-by-step review
apiRouter.post('/assets/analyze-file', async (req: Request, res: Response) => {
  try {
    const { fileName, mimeType, base64Data } = req.body || {};
    if (!base64Data || !fileName) {
      return res.status(400).json({ error: 'Arquivo (fileName e base64Data) é obrigatório para análise com IA.' });
    }
    const result = await analyzeAssetFileWithAI({
      fileName: String(fileName),
      mimeType: String(mimeType || 'application/octet-stream'),
      base64Data: String(base64Data),
    });
    return res.json(result);
  } catch (err: any) {
    console.error('Error analyzing asset file with AI:', err);
    return res.status(500).json({ error: err.message || 'Falha ao analisar arquivo do ativo com IA.' });
  }
});

// IA suggestion for asset classification and depreciation rate
apiRouter.post('/assets/suggest-ai', async (req: Request, res: Response) => {
  try {
    const { description } = req.body;
    if (!description) {
      return res.status(400).json({ error: 'Descrição do bem é necessária.' });
    }

    const suggestion = await suggestAssetClassificationWithAI(description);
    return res.json(suggestion);
  } catch (err: any) {
    console.error('Error suggesting asset classification:', err);
    return res.status(500).json({ error: err.message || 'Falha ao analisar com IA' });
  }
});

// Calculation of depreciation with periodType ('mensal' | 'trimestral' | 'anual')
apiRouter.get('/assets/depreciation', (req: Request, res: Response) => {
  try {
    const { companyId, month, competenceMonth, periodType } = req.query;
    const assets = getAssets(companyId as string);
    const competence = (month as string) || (competenceMonth as string) || new Date().toISOString().slice(0, 7);
    const pType = (periodType as DepreciationPeriodType) || 'mensal';
    const summary = calculateDepreciationForPeriod(assets, competence, pType);
    return res.json(summary);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/assets/depreciation', (req: Request, res: Response) => {
  try {
    const { companyId, month, competenceMonth, periodType, assets: bodyAssets } = req.body;
    const assets = Array.isArray(bodyAssets) && bodyAssets.length > 0 ? bodyAssets : getAssets(companyId as string);
    const competence = (month as string) || (competenceMonth as string) || new Date().toISOString().slice(0, 7);
    const pType = (periodType as DepreciationPeriodType) || 'mensal';
    const summary = calculateDepreciationForPeriod(assets, competence, pType);
    return res.json(summary);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Export depreciation files (NG Mastermaq/Keevo, Domínio, Questor/Universal, Ficha)
apiRouter.get('/assets/export', (req: Request, res: Response) => {
  try {
    const { companyId, month, format, periodType } = req.query;
    const assets = getAssets(companyId as string);
    const company = companyId ? getCompanyById(companyId as string) : undefined;
    const competence = (month as string) || new Date().toISOString().slice(0, 7);
    const pType = (periodType as DepreciationPeriodType) || 'mensal';
    const summary = calculateDepreciationForPeriod(assets, competence, pType);

    let fileContent = '';
    let fileName = '';
    let contentType = 'text/plain; charset=utf-8';

    if (format === 'ng') {
      fileContent = exportToNgKeevo(summary, company?.cnpj);
      fileName = `depreciacao_ng_keevo_${competence}.txt`;
    } else if (format === 'dominio') {
      fileContent = exportToDominioSistemas(summary, company?.cnpj);
      fileName = `depreciacao_dominio_${competence}.txt`;
    } else if (format === 'ficha') {
      fileContent = exportAssetFichaCsv(summary);
      fileName = `ficha_patrimonial_${competence}.csv`;
      contentType = 'text/csv; charset=utf-8';
    } else {
      // Universal CSV / Questor
      fileContent = exportToUniversalCsv(summary);
      fileName = `lancamentos_depreciacao_${competence}.csv`;
      contentType = 'text/csv; charset=utf-8';
    }

    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Type', contentType);
    return res.send(fileContent);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Baixa do Bem com cálculo de Ganho ou Perda de Capital
apiRouter.post('/assets/:id/disposal', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { disposalDate, salePrice, disposalReason, notes } = req.body;

    const asset = getAssetById(id);
    if (!asset) {
      return res.status(404).json({ error: 'Ativo não encontrado.' });
    }

    const price = Number(salePrice || 0);
    const date = disposalDate || new Date().toISOString().slice(0, 10);
    const reason = disposalReason || 'venda';

    const calculation = calculateAssetDisposal(asset, date, price, reason);

    const updated = updateAsset(id, {
      status: 'baixado',
      disposalDate: date,
      disposalReason: reason,
      salePrice: calculation.salePrice,
      gainOrLoss: calculation.gainOrLoss,
      notes: notes ? `${asset.notes ? asset.notes + ' | ' : ''}Baixa: ${notes}` : asset.notes,
    });

    return res.json({
      success: true,
      calculation,
      asset: updated,
      message: `Baixa efetuada com sucesso! ${calculation.isGain ? 'Ganho' : 'Perda'} de Capital apurado: R$ ${Math.abs(calculation.gainOrLoss).toFixed(2)}`,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------
// OFX CONVERTER & AI EXTRACTION
// ---------------------------------------------------------
function buildConvertedStatementRecord(
  extractionResult: StatementExtractionResult,
  ofxContent: string
) {
  const totalDebits = extractionResult.transactions
    .filter(t => t.type === 'DEBIT')
    .reduce((sum, t) => sum + Math.abs(t.amount), 0);

  const totalCredits = extractionResult.transactions
    .filter(t => t.type === 'CREDIT')
    .reduce((sum, t) => sum + Math.abs(t.amount), 0);

  return {
    bankName: extractionResult.bankName,
    bankCode: extractionResult.bankCode,
    agency: extractionResult.agency,
    accountNumber: extractionResult.accountNumber,
    accountType: extractionResult.accountType || 'CHECKING',
    startDate: extractionResult.startDate,
    endDate: extractionResult.endDate,
    openingBalance: extractionResult.openingBalance || 0,
    closingBalance: extractionResult.closingBalance || 0,
    extractedCnpj: extractionResult.extractedCnpj,
    extractedCompanyName: extractionResult.extractedCompanyName,
    totalPages: extractionResult.totalPages || 1,
    pagesProcessed: extractionResult.pagesProcessed || extractionResult.totalPages || 1,
    totalDebits: Number(totalDebits.toFixed(2)),
    totalCredits: Number(totalCredits.toFixed(2)),
    transactionsCount: extractionResult.transactions.length,
    transactions: extractionResult.transactions.map((t, idx) => ({
      id: `tx-${idx + 1}`,
      date: t.date,
      type: t.type,
      amount: Math.abs(t.amount),
      memo: t.memo,
      fitid: t.fitid || `${t.date.replace(/-/g, '')}${String(idx + 1).padStart(5, '0')}`,
      category: t.category,
    })),
    ofxContent,
  };
}

apiRouter.post('/ofx/convert', async (req: Request, res: Response) => {
  try {
    const { fileBase64, mimeType, rawText, bankHint, companyId, sourceDocId } = req.body;

    if (!fileBase64 && !rawText) {
      return res.status(400).json({ error: 'Nenhum arquivo ou texto de extrato fornecido.' });
    }

    // Call Gemini AI (automatically splits multi-page PDFs into batches)
    const extractionResult: StatementExtractionResult = await parseStatementWithAI({
      fileBase64,
      mimeType,
      rawText,
      bankHint,
    });

    const ofxContent = generateOfxFile(extractionResult);
    const convertedRecord = buildConvertedStatementRecord(extractionResult, ofxContent);

    let savedStatement = null;
    if (companyId) {
      savedStatement = saveStatement({
        companyId,
        sourceDocId: sourceDocId ? String(sourceDocId) : undefined,
        originalFileName: req.body.fileName || 'extrato_convertido.pdf',
        fileBase64: req.body.fileBase64 && req.body.fileBase64.length < 3_500_000 ? req.body.fileBase64 : undefined,
        fileMimeType: req.body.mimeType || 'application/pdf',
        ...convertedRecord,
      });

      if (sourceDocId && savedStatement?.id) {
        updateDocument(String(sourceDocId), {
          ofxStatus: 'done',
          ofxStatementId: savedStatement.id,
          ofxError: undefined,
        });
      }
    }

    return res.json({
      success: true,
      statement: savedStatement || convertedRecord,
    });
  } catch (err: any) {
    console.error('Error during OFX AI conversion:', err);
    const statusCode = err?.status === 429 || err?.status === 403 || err?.status === 400 ? err.status : 500;
    return res.status(statusCode).json({
      error: err.message || 'Falha ao processar o extrato com Inteligência Artificial.',
    });
  }
});

// Extract a single PDF page batch or text/XML file (used by multi-page reader and batch OFX merger)
apiRouter.post('/ofx/extract-chunk', async (req: Request, res: Response) => {
  try {
    const { fileBase64, mimeType, rawText, bankHint } = req.body;
    if (!fileBase64 && !rawText) {
      return res.status(400).json({ error: 'Bloco de páginas ou conteúdo do arquivo não enviado.' });
    }

    // parseStatementWithAI handles XML fiscal parsing, regex, and AI extraction
    const extraction = await parseStatementWithAI({
      fileBase64,
      mimeType: mimeType || (rawText ? 'text/plain' : 'application/pdf'),
      rawText,
      bankHint,
    });

    return res.json({
      success: true,
      extraction,
    });
  } catch (err: any) {
    console.error('Error during OFX chunk extraction:', err);
    const statusCode = err?.status === 429 || err?.status === 403 || err?.status === 400 ? err.status : 500;
    return res.status(statusCode).json({
      error: err.message || 'Falha ao ler bloco de páginas do documento.',
    });
  }
});

// Finalize and merge multiple extracted page chunks into a single OFX 1.02 statement
apiRouter.post('/ofx/finalize', async (req: Request, res: Response) => {
  try {
    const { chunks, totalPages, pagesProcessed, companyId, fileName, fileBase64, mimeType, sourceDocId } = req.body;
    if (!Array.isArray(chunks) || chunks.length === 0) {
      return res.status(400).json({ error: 'Nenhum lote de transações recebido para consolidação.' });
    }

    const merged = mergeExtractionResults(chunks, totalPages, pagesProcessed || totalPages);
    const ofxContent = generateOfxFile(merged);
    const convertedRecord = buildConvertedStatementRecord(merged, ofxContent);

    let savedStatement = null;
    if (companyId) {
      savedStatement = saveStatement({
        companyId,
        sourceDocId: sourceDocId ? String(sourceDocId) : undefined,
        originalFileName: fileName || 'extrato_multipagina.pdf',
        fileBase64: fileBase64 && fileBase64.length < 1_800_000 ? fileBase64 : undefined,
        fileMimeType: mimeType || 'application/pdf',
        ...convertedRecord,
      });

      if (sourceDocId && savedStatement?.id) {
        updateDocument(String(sourceDocId), {
          ofxStatus: 'done',
          ofxStatementId: savedStatement.id,
          ofxError: undefined,
        });
      }

      // Disparar notificação por e-mail para contsuitesistemas@gmail.com
      const compObj = getCompanyById(companyId);
      void sendEmail({
        to: 'contsuitesistemas@gmail.com',
        subject: `[ContSuite] Novo Extrato Importado - ${compObj?.fantasyName || compObj?.name || companyId}`,
        html: `
          <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 550px; margin: 0 auto; border: 1px solid #14b8a6; border-radius: 12px; padding: 24px; background: #ffffff;">
            <h2 style="color: #004d40; margin-top: 0;">Novo Extrato Bancário Importado</h2>
            <p>Um novo extrato foi convertido e importado no ContSuite:</p>
            <ul>
              <li><strong>Empresa:</strong> ${escapeHtml(compObj?.fantasyName || compObj?.name || companyId)} (CNPJ: ${escapeHtml(compObj?.cnpj || '—')})</li>
              <li><strong>Banco:</strong> ${escapeHtml(convertedRecord.bankName)} (Ag: ${escapeHtml(convertedRecord.agency)} CC: ${escapeHtml(convertedRecord.accountNumber)})</li>
              <li><strong>Período:</strong> ${escapeHtml(convertedRecord.startDate)} a ${escapeHtml(convertedRecord.endDate)}</li>
              <li><strong>Lançamentos:</strong> ${convertedRecord.transactionsCount} transações processadas</li>
              <li><strong>Arquivo:</strong> ${escapeHtml(fileName || 'extrato_multipagina.pdf')}</li>
            </ul>
            <p style="font-size: 11px; color: #64748b; margin-top: 20px;">Notificação automática enviada pelo ContSuite Contábil.</p>
          </div>
        `,
      }).catch(e => console.warn('Failed to send notification email for statement:', e));
    }

    return res.json({
      success: true,
      statement: savedStatement || convertedRecord,
    });
  } catch (err: any) {
    console.error('Error during OFX finalize:', err);
    return res.status(500).json({
      error: err.message || 'Falha ao consolidar as páginas do extrato em OFX.',
    });
  }
});

// Re-generate OFX from edited transactions
apiRouter.post('/ofx/generate', (req: Request, res: Response) => {
  try {
    const data: StatementExtractionResult = req.body;
    if (!data || !data.transactions) {
      return res.status(400).json({ error: 'Dados de transações inválidos.' });
    }
    const ofx = generateOfxFile(data);
    return res.json({ ofxContent: ofx });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// List converted statements history for company (omits heavy fileBase64 to stay well below Vercel 4.5MB response limit)
apiRouter.get('/ofx/history', (req: Request, res: Response) => {
  try {
    const { companyId } = req.query;
    const list = getStatements(companyId as string).map(({ fileBase64, ...rest }) => ({
      ...rest,
      hasOriginalFile: Boolean(fileBase64 || rest.sourceDocId),
    }));
    return res.json(list);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Get single statement (includes PDF / fileBase64 for preview)
apiRouter.get('/ofx/statements/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const stmt = getStatementById(id);
    if (!stmt) {
      return res.status(404).json({ error: 'Extrato não encontrado.' });
    }
    if (!stmt.fileBase64 && stmt.sourceDocId) {
      const sourceDoc = getDocumentById(stmt.sourceDocId);
      if (sourceDoc?.fileBase64) {
        return res.json({
          ...stmt,
          fileBase64: sourceDoc.fileBase64,
          fileMimeType: stmt.fileMimeType || sourceDoc.mimeType,
          hasOriginalFile: true,
        });
      }
    }
    return res.json(stmt);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Delete statement from company history
apiRouter.delete('/ofx/statements/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const deleted = deleteStatement(id);
    if (!deleted) {
      return res.status(404).json({ error: 'Extrato não encontrado para exclusão.' });
    }
    return res.json({ success: true, message: 'Extrato excluído com sucesso.' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------
// HONORÁRIOS CONTÁBEIS (FINANCIAL FEE MANAGEMENT)
// ---------------------------------------------------------
apiRouter.get('/fees', (req: Request, res: Response) => {
  try {
    const { companyId, allowedCompanyIds } = req.query;
    const allowedList =
      typeof allowedCompanyIds === 'string'
        ? allowedCompanyIds
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
        : undefined;
    const fees = getFees(companyId as string, allowedList);
    return res.json(fees);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/fees', (req: Request, res: Response) => {
  try {
    const { companyId, monthlyFee, dueDay, services, contactEmail, notes } = req.body;
    if (!companyId || !monthlyFee) {
      return res.status(400).json({ error: 'Empresa e valor mensal de honorários são obrigatórios.' });
    }
    const company = getCompanyById(companyId);
    const newFee = createFee({
      companyId,
      companyName: company?.name || 'Empresa Cliente',
      cnpj: company?.cnpj || '',
      monthlyFee: Number(monthlyFee),
      dueDay: Number(dueDay || 10),
      status: 'active',
      services: services || ['Contabilidade Geral', 'Escrituração Fiscal'],
      contactEmail: contactEmail || company?.contactEmail,
      notes: notes || '',
      lastPaymentStatus: 'em_aberto',
      lastPaymentMonth: new Date().toISOString().slice(0, 7),
    });
    return res.json(newFee);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.put('/fees/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updated = updateFee(id, req.body);
    if (!updated) {
      return res.status(404).json({ error: 'Contrato de honorários não encontrado.' });
    }
    return res.json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/fees/:id/pay', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = recordFeePayment(id, req.body);
    if (!result) {
      return res.status(404).json({ error: 'Contrato não encontrado.' });
    }
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------
// AGENTE INTELIGENTE CONTSUITE (AI ASSISTANT GUIDE)
// ---------------------------------------------------------
apiRouter.post('/ai/guide', async (req: Request, res: Response) => {
  try {
    const { question, context } = req.body;
    if (!question) {
      return res.status(400).json({ error: 'Pergunta obrigatória.' });
    }
    const guideResult = await askContSuiteAgent(question, context);
    return res.json(guideResult);
  } catch (err: any) {
    console.error('Error in AI guide route:', err);
    return res.status(500).json({ error: err.message || 'Falha ao consultar Agente ContSuite.' });
  }
});

// ---------------------------------------------------------
// PLANO DE CONTAS (CHART OF ACCOUNTS)
// ---------------------------------------------------------
apiRouter.get('/accounts', (req: Request, res: Response) => {
  try {
    const { companyId } = req.query;
    const accounts = getAccounts(companyId as string);
    return res.json(accounts);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/accounts', (req: Request, res: Response) => {
  try {
    const { code, name, type, nature, group, categoryTag, companyId, syntheticParentCode, level, notes } = req.body;
    if (!code || !name) {
      return res.status(400).json({ error: 'Código e nome da conta contábil são obrigatórios.' });
    }
    const newAcc = createAccount({
      code: code.trim(),
      name: name.trim(),
      type: type || 'analitica',
      nature: nature || 'devedora',
      group: group || 'ativo',
      categoryTag: categoryTag || 'outro',
      companyId: companyId || 'comp-master',
      syntheticParentCode,
      level: Number(level) || code.split('.').length,
      notes,
    });
    return res.json(newAcc);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/accounts/bulk', (req: Request, res: Response) => {
  try {
    const { companyId, accounts } = req.body;
    if (!accounts || !Array.isArray(accounts)) {
      return res.status(400).json({ error: 'Lista de contas inválida.' });
    }
    const created = createBulkAccounts(companyId || 'comp-master', accounts);
    return res.json({ success: true, count: created.length, created });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.delete('/accounts/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const success = deleteAccount(id);
    if (!success) {
      return res.status(404).json({ error: 'Conta não encontrada.' });
    }
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------
// BANCO DE DADOS: STATUS, BACKUP, RESTORE & LIMPEZA DE DEMO
// ---------------------------------------------------------
apiRouter.get('/database/stats', (req: Request, res: Response) => {
  try {
    const stats = getDatabaseStats();
    return res.json(stats);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.get('/database/backup', (req: Request, res: Response) => {
  try {
    const backup = exportBackup();
    const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    res.setHeader('Content-Disposition', `attachment; filename="contsuite_backup_${dateStr}.json"`);
    res.setHeader('Content-Type', 'application/json');
    return res.send(JSON.stringify(backup, null, 2));
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/database/restore', (req: Request, res: Response) => {
  try {
    const payload = req.body;
    const result = restoreBackup(payload);
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Falha ao restaurar banco de dados.' });
  }
});

apiRouter.post('/database/clear-demo', (req: Request, res: Response) => {
  try {
    const { adminEmail } = req.body;
    const result = clearDemoData(adminEmail || 'rodrigobento1979@gmail.com');
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------
// ARQUIVOS & DOCUMENTOS CONTÁBEIS (COMPANY DOCUMENTS)
// ---------------------------------------------------------
apiRouter.get('/documents', (req: Request, res: Response) => {
  try {
    const { companyId } = req.query;
    const list = getDocuments(companyId as string).map(({ fileBase64, ...rest }) => ({
      ...rest,
      hasOriginalFile: Boolean(fileBase64 || rest.hasOriginalFile),
    }));
    return res.json(list);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.get('/documents/deleted-ids', (_req: Request, res: Response) => {
  try {
    return res.json({ deletedIds: getDeletedDocumentIds() });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.get('/documents/counts', (req: Request, res: Response) => {
  try {
    const { companyIds } = req.query;
    const allowedSet =
      typeof companyIds === 'string' && companyIds.trim()
        ? new Set(companyIds.split(',').map((s) => s.trim()).filter(Boolean))
        : null;
    const counts: Record<string, number> = {};
    for (const d of getDocuments('all')) {
      if (allowedSet && !allowedSet.has(d.companyId)) continue;
      counts[d.companyId] = (counts[d.companyId] || 0) + 1;
    }
    return res.json({ counts });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/documents/sync', (req: Request, res: Response) => {
  try {
    const { companyId, documents: incoming } = req.body || {};
    const deletedSet = new Set(getDeletedDocumentIds());
    if (Array.isArray(incoming)) {
      incoming.forEach((d: any) => {
        const cid = d?.companyId || companyId;
        if (d && d.id && cid && cid !== 'comp-fallback' && !deletedSet.has(d.id)) {
          upsertDocument({ ...d, companyId: cid });
        }
      });
    }
    return res.json({
      success: true,
      documents: companyId
        ? getDocuments(String(companyId)).map(({ fileBase64, ...rest }) => ({
            ...rest,
            hasOriginalFile: Boolean(fileBase64 || rest.hasOriginalFile),
          }))
        : [],
      deletedIds: Array.from(deletedSet),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.get('/documents/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const doc = getDocumentById(id);
    if (!doc) {
      return res.status(404).json({ error: 'Arquivo não encontrado.' });
    }
    return res.json(doc);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.post('/documents/analyze-pages', async (req: Request, res: Response) => {
  try {
    const { fileName, base64Data, pageCount, startPageNumber } = req.body || {};
    if (!fileName || !base64Data) {
      return res.status(400).json({ error: 'Arquivo PDF é obrigatório para análise página a página.' });
    }
    const result = await analyzePdfPagesWithAI({
      fileName: String(fileName),
      base64Data: String(base64Data),
      pageCount: Number(pageCount || 1),
      startPageNumber: Number(startPageNumber || 1),
    });
    return res.json(result);
  } catch (err: any) {
    console.error('Error analyzing PDF pages:', err);
    return res.status(500).json({ error: err.message || 'Falha ao analisar páginas do PDF.' });
  }
});

apiRouter.post('/documents/classify', async (req: Request, res: Response) => {
  try {
    const { fileName, mimeType, base64Data, textPreview } = req.body || {};
    if (!fileName) {
      return res.status(400).json({ error: 'Nome do arquivo é obrigatório.' });
    }
    const result = await classifyDocumentWithAI({
      fileName: String(fileName),
      mimeType: String(mimeType || ''),
      base64Data: typeof base64Data === 'string' ? base64Data : undefined,
      textPreview: typeof textPreview === 'string' ? textPreview : undefined,
    });
    return res.json(result);
  } catch (err: any) {
    console.error('Error classifying document:', err);
    return res.status(500).json({ error: err.message || 'Falha ao classificar documento.' });
  }
});

apiRouter.post('/documents/process', async (req: Request, res: Response) => {
  try {
    const {
      fileName,
      mimeType,
      currentCategory,
      companyId,
      base64Data,
      textPreview,
    } = req.body || {};
    if (!fileName) {
      return res.status(400).json({ error: 'Nome do arquivo é obrigatório.' });
    }
    const compObj = companyId ? getCompanyById(String(companyId)) : undefined;
    const result = await processNonExtratoDocumentWithAI({
      fileName: String(fileName),
      mimeType: String(mimeType || ''),
      currentCategory,
      companyName: compObj?.fantasyName || compObj?.name,
      accountingSystem: compObj?.accountingSystem,
      base64Data: typeof base64Data === 'string' ? base64Data : undefined,
      textPreview: typeof textPreview === 'string' ? textPreview : undefined,
    });
    return res.json(result);
  } catch (err: any) {
    console.error('Error processing non-extrato document:', err);
    return res.status(500).json({ error: err.message || 'Falha ao processar documento.' });
  }
});

apiRouter.post('/documents', async (req: Request, res: Response) => {
  try {
    const {
      id,
      companyId,
      fileName,
      mimeType,
      fileSize,
      fileBase64,
      classificationBase64,
      textPreview,
      category,
      status,
      competenceMonth,
      documentDate,
      issuerOrBank,
      documentNumber,
      amount,
      detectedCnpj,
      summary,
      aiClassified,
      confidence,
      notes,
      uploadedBy,
      uploadedByEmail,
      ofxStatus,
      ofxStatementId,
      ofxError,
      sourceGroupLabel,
      autoClassify = true,
      autoRouteByCompany = false,
      allowedCompanyIds,
    } = req.body || {};

    if (!companyId || !fileName) {
      return res.status(400).json({ error: 'Empresa e arquivo são obrigatórios.' });
    }

    let finalCategory = category;
    let finalCompetence = competenceMonth || new Date().toISOString().slice(0, 7);
    let finalDocDate = documentDate;
    let finalIssuer = issuerOrBank;
    let finalDocNum = documentNumber;
    let finalAmount = amount !== undefined && amount !== null && amount !== '' ? Number(amount) : undefined;
    let finalCnpj = detectedCnpj;
    let finalAllCnpjs: string[] = [];
    let finalCompanyName: string | undefined;
    let finalSummary = summary;
    let finalAiClassified = Boolean(aiClassified);
    let finalConfidence = confidence !== undefined ? Number(confidence) : undefined;

    if (autoClassify && !category) {
      const aiResult = await classifyDocumentWithAI({
        fileName: String(fileName),
        mimeType: String(mimeType || ''),
        base64Data: typeof classificationBase64 === 'string' ? classificationBase64 : (typeof fileBase64 === 'string' ? fileBase64 : undefined),
        textPreview: typeof textPreview === 'string' ? textPreview : undefined,
      });
      finalCategory = aiResult.category;
      finalCompetence = competenceMonth || aiResult.competenceMonth;
      finalDocDate = finalDocDate || aiResult.documentDate;
      finalIssuer = finalIssuer || aiResult.issuerOrBank;
      finalDocNum = finalDocNum || aiResult.documentNumber;
      finalAmount = finalAmount ?? aiResult.amount;
      finalCnpj = finalCnpj || aiResult.detectedCnpj;
      finalAllCnpjs = aiResult.allDetectedCnpjs || [];
      finalCompanyName = aiResult.detectedCompanyName;
      finalSummary = finalSummary || aiResult.summary;
      finalAiClassified = aiResult.aiClassified;
      finalConfidence = aiResult.confidence;
    }

    let targetCompanyId = String(companyId);
    let matchedCompanyObj = getCompanyById(targetCompanyId);
    if (autoRouteByCompany) {
      const allComps = getCompanies();
      const allowedComps = Array.isArray(allowedCompanyIds) && allowedCompanyIds.length > 0
        ? allComps.filter((c) => allowedCompanyIds.includes(c.id))
        : allComps;
      const routeMatch = matchRegisteredCompanyServer({
        companies: allowedComps,
        detectedCnpj: finalCnpj,
        allDetectedCnpjs: finalAllCnpjs,
        detectedCompanyName: finalCompanyName,
        issuerOrBank: finalIssuer,
        summary: finalSummary,
        fileName: String(fileName),
        textPreview: typeof textPreview === 'string' ? textPreview : undefined,
      });
      if (routeMatch.company) {
        targetCompanyId = routeMatch.company.id;
        matchedCompanyObj = routeMatch.company;
        if (!finalCnpj && routeMatch.company.cnpj) {
          finalCnpj = routeMatch.company.cnpj;
        }
      }
    }

    // Prevent saving orphaned or fallback company IDs when the target user/company exists in DB
    if (!matchedCompanyObj || targetCompanyId === 'comp-fallback') {
      const allComps = getCompanies();
      const allUsrs = getUsers();
      const normEmailHint = typeof uploadedByEmail === 'string' ? uploadedByEmail.toLowerCase().trim() : '';
      const normNameHint = typeof uploadedBy === 'string' ? uploadedBy.toLowerCase().trim() : '';
      const matchedUser =
        (normEmailHint ? allUsrs.find((u) => u.email.toLowerCase().trim() === normEmailHint) : undefined) ||
        (normNameHint ? allUsrs.find((u) => u.name.toLowerCase().trim() === normNameHint) : undefined);
      if (matchedUser?.companyId) {
        const userComp = allComps.find((c) => c.id === matchedUser.companyId);
        if (userComp) {
          targetCompanyId = userComp.id;
          matchedCompanyObj = userComp;
        }
      }
      if (!matchedCompanyObj || targetCompanyId === 'comp-fallback') {
        const fallbackRoute = matchRegisteredCompanyServer({
          companies: allComps,
          detectedCnpj: finalCnpj,
          allDetectedCnpjs: finalAllCnpjs,
          detectedCompanyName: finalCompanyName,
          issuerOrBank: finalIssuer,
          summary: finalSummary,
          fileName: String(fileName),
          textPreview: typeof textPreview === 'string' ? textPreview : undefined,
        });
        if (fallbackRoute.company) {
          targetCompanyId = fallbackRoute.company.id;
          matchedCompanyObj = fallbackRoute.company;
        }
      }
    }

    const created = createDocument({
      id: typeof id === 'string' ? id : undefined,
      companyId: targetCompanyId,
      fileName: String(fileName).slice(0, 200),
      mimeType: String(mimeType || 'application/octet-stream').slice(0, 120),
      fileSize: Number(fileSize || 0),
      category: finalCategory || 'outro',
      status: status || 'pendente',
      competenceMonth: String(finalCompetence).slice(0, 7),
      documentDate: finalDocDate ? String(finalDocDate).slice(0, 10) : undefined,
      issuerOrBank: finalIssuer ? String(finalIssuer).slice(0, 120) : undefined,
      documentNumber: finalDocNum ? String(finalDocNum).slice(0, 60) : undefined,
      amount: typeof finalAmount === 'number' && !isNaN(finalAmount) ? finalAmount : undefined,
      detectedCnpj: finalCnpj ? String(finalCnpj).slice(0, 25) : undefined,
      summary: finalSummary ? String(finalSummary).slice(0, 250) : undefined,
      aiClassified: finalAiClassified,
      confidence: finalConfidence,
      notes: notes ? String(notes).slice(0, 500) : undefined,
      uploadedBy: uploadedBy ? String(uploadedBy).slice(0, 150) : undefined,
      ofxStatus: ofxStatus || undefined,
      ofxStatementId: ofxStatementId ? String(ofxStatementId).slice(0, 100) : undefined,
      ofxError: ofxError ? String(ofxError).slice(0, 250) : undefined,
      sourceGroupLabel: sourceGroupLabel ? String(sourceGroupLabel).slice(0, 120) : undefined,
      fileBase64: typeof fileBase64 === 'string' ? fileBase64 : undefined,
    });

    const { fileBase64: savedB64, ...meta } = created;

    // Disparar notificação por e-mail para contsuitesistemas@gmail.com
    const compObj = matchedCompanyObj || getCompanyById(targetCompanyId);
    void sendEmail({
      to: 'contsuitesistemas@gmail.com',
      subject: `[ContSuite] Novo Arquivo Postado - ${compObj?.fantasyName || compObj?.name || targetCompanyId}`,
      html: `
        <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 550px; margin: 0 auto; border: 1px solid #14b8a6; border-radius: 12px; padding: 24px; background: #ffffff;">
          <h2 style="color: #004d40; margin-top: 0;">Novo Documento Postado</h2>
          <p>Um novo arquivo foi postado e classificado no módulo Arquivos:</p>
          <ul>
            <li><strong>Empresa:</strong> ${escapeHtml(compObj?.fantasyName || compObj?.name || targetCompanyId)} (CNPJ: ${escapeHtml(compObj?.cnpj || '—')})</li>
            <li><strong>Arquivo:</strong> ${escapeHtml(created.fileName)}</li>
            <li><strong>Categoria:</strong> ${escapeHtml(created.category.toUpperCase())}</li>
            <li><strong>Competência:</strong> ${escapeHtml(created.competenceMonth)}</li>
            <li><strong>Status:</strong> ${escapeHtml(created.status.toUpperCase())}</li>
            ${created.amount ? `<li><strong>Valor:</strong> R$ ${created.amount.toFixed(2)}</li>` : ''}
            <li><strong>Enviado por:</strong> ${escapeHtml(created.uploadedBy || 'Sistema')}</li>
          </ul>
          <p style="font-size: 11px; color: #64748b; margin-top: 20px;">Notificação automática enviada pelo ContSuite Contábil.</p>
        </div>
      `,
    }).catch(e => console.warn('Failed to send notification email for document:', e));

    return res.json({
      ...meta,
      hasOriginalFile: Boolean(savedB64),
    });
  } catch (err: any) {
    console.error('Error creating document:', err);
    return res.status(500).json({ error: err.message || 'Falha ao salvar arquivo.' });
  }
});

apiRouter.put('/documents/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const allowedUpdates: Record<string, any> = {};
    const fields = [
      'category',
      'status',
      'competenceMonth',
      'documentDate',
      'issuerOrBank',
      'documentNumber',
      'amount',
      'detectedCnpj',
      'summary',
      'notes',
      'aiClassified',
      'confidence',
      'ofxStatus',
      'ofxStatementId',
      'ofxError',
      'sourceGroupLabel',
    ];
    for (const f of fields) {
      if (req.body && req.body[f] !== undefined) {
        allowedUpdates[f] = req.body[f];
      }
    }
    const updated = updateDocument(id, allowedUpdates);
    if (!updated) {
      return res.status(404).json({ error: 'Arquivo não encontrado para atualização.' });
    }
    const { fileBase64, ...meta } = updated;
    return res.json({
      ...meta,
      hasOriginalFile: Boolean(fileBase64),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

apiRouter.delete('/documents/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const deleted = deleteDocument(id);
    return res.json({ success: true, deletedFromServer: deleted });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------
// ESCALA DE FOLGAS (AI SCHEDULE ADJUSTMENT)
// ---------------------------------------------------------
apiRouter.post('/schedule/adjust', async (req: Request, res: Response) => {
  try {
    const { prompt, config, employees } = req.body || {};
    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ error: 'Descreva o ajuste desejado na escala.' });
    }
    if (!config || !Array.isArray(employees)) {
      return res.status(400).json({ error: 'Parâmetros da escala e lista de empregados são obrigatórios.' });
    }
    const result = await adjustScheduleWithAI({
      prompt: prompt.trim(),
      config,
      employees,
    });
    return res.json(result);
  } catch (err: any) {
    console.error('Error adjusting schedule with AI:', err);
    return res.status(500).json({
      error: err?.message || 'Não foi possível aplicar o ajuste com IA agora.',
    });
  }
});

