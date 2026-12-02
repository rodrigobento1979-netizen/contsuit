import nodemailer from 'nodemailer';
import fs from 'fs';
import path from 'path';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
}

const isVercel = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = isVercel ? path.resolve('/tmp', 'contsuite_data') : path.resolve(process.cwd(), 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'email_settings.json');

// Ensure directory exists
try {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
} catch (e) {
  // ignore
}

import { loadDb, saveDb } from './db.ts';

let memorySmtpConfig: SmtpConfig | null = null;
let memoryInboxConfig: InboxImapConfig | null = null;

export function normalizeAppPassword(host: string, user: string, pass: string): string {
  const cleanHost = (host || '').toLowerCase();
  const cleanUser = (user || '').toLowerCase();
  if (cleanHost.includes('gmail') || cleanUser.endsWith('@gmail.com') || cleanUser.endsWith('@googlemail.com')) {
    return (pass || '').replace(/\s+/g, '');
  }
  return (pass || '').trim();
}

export function getSmtpConfig(): SmtpConfig | null {
  // 1. Check environment variables first (e.g. from Vercel / Cloud Run Secrets)
  const envHost = process.env.SMTP_HOST;
  const envUser = process.env.SMTP_USER;
  const envPass = process.env.SMTP_PASS;

  if (envHost && envUser && envPass) {
    const port = Number(process.env.SMTP_PORT) || 587;
    return {
      host: envHost,
      port,
      secure: process.env.SMTP_SECURE === 'true' || port === 465,
      user: envUser,
      pass: normalizeAppPassword(envHost, envUser, envPass),
      fromName: process.env.SMTP_FROM_NAME || 'ContSuite Contábil',
      fromEmail: process.env.SMTP_FROM_EMAIL || envUser,
    };
  }

  // 2. Check stored settings in JSON file
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const raw = fs.readFileSync(SETTINGS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.host && parsed.user && parsed.pass) {
        memorySmtpConfig = parsed as SmtpConfig;
        return memorySmtpConfig;
      }
    }
  } catch (err) {
    console.warn('Could not read email_settings.json:', err);
  }

  // 3. Check in-memory cache
  if (memorySmtpConfig && memorySmtpConfig.host && memorySmtpConfig.user && memorySmtpConfig.pass) {
    return memorySmtpConfig;
  }

  // 4. Fallback to persisted db.json
  try {
    const dbCfg = loadDb().emailSettings;
    if (dbCfg && dbCfg.host && dbCfg.user && dbCfg.pass) {
      memorySmtpConfig = dbCfg as SmtpConfig;
      return memorySmtpConfig;
    }
  } catch (err) {
    console.warn('Could not read emailSettings from db.json:', err);
  }

  return null;
}

export function saveSmtpConfig(config: SmtpConfig): void {
  const normalized: SmtpConfig = {
    ...config,
    pass: normalizeAppPassword(config.host, config.user, config.pass),
  };
  memorySmtpConfig = normalized;

  let diskSaved = false;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(normalized, null, 2), 'utf-8');
    diskSaved = true;
  } catch (err) {
    console.warn('Failed writing email_settings.json directly, syncing via db.json/memory:', err);
  }

  try {
    const db = loadDb();
    db.emailSettings = normalized;
    saveDb(db);
    diskSaved = true;
  } catch (err) {
    console.warn('Failed persisting emailSettings in db.json:', err);
  }

  if (!diskSaved && !memorySmtpConfig) {
    throw new Error('Falha ao gravar configurações de e-mail.');
  }
}

export async function testSmtpConnection(config: SmtpConfig, testRecipient: string): Promise<{ success: boolean; message: string }> {
  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
    });

    await transporter.verify();

    const fromAddress = `"${config.fromName}" <${config.fromEmail || config.user}>`;
    await transporter.sendMail({
      from: fromAddress,
      to: testRecipient,
      subject: '✓ Teste de Envio de E-mail Direto - ContSuite Contábil',
      text: 'Parabéns! O seu servidor SMTP está configurado e funcionando perfeitamente no ContSuite Contábil. Todos os convites e credenciais agora serão enviados automaticamente para a caixa de entrada dos seus clientes com cópia para você.',
      html: `
        <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 550px; margin: 0 auto; border: 1px solid #14b8a6; border-radius: 12px; padding: 24px; background: #ffffff;">
          <div style="background-color: #004d40; padding: 16px; border-radius: 8px; text-align: center; margin-bottom: 20px;">
            <h2 style="color: #ffffff; margin: 0; font-size: 20px;">ContSuite Contábil</h2>
            <p style="color: #a7ffeb; margin: 4px 0 0 0; font-size: 12px;">Disparo Direto de E-mails Ativado</p>
          </div>
          <p style="font-size: 15px; font-weight: bold; color: #0f766e;">Conexão SMTP validada com sucesso!</p>
          <p style="font-size: 13px; line-height: 1.6; color: #334155;">
            Este e-mail confirma que o ContSuite agora envia e-mails automaticamente a partir do seu endereço <strong>${config.fromEmail || config.user}</strong>.
          </p>
          <div style="background: #f0fdfa; border: 1px solid #99f6e4; padding: 12px; border-radius: 8px; font-size: 12px; margin: 16px 0;">
            ✓ Envio direto de convites de novos usuários ativado.<br/>
            ✓ Cópia de controle (CC) para o Administrador Master ativada.<br/>
            ✓ Template oficial ContSuite com link dinâmico e senha.
          </div>
          <p style="font-size: 11px; color: #94a3b8; text-align: center; margin-top: 24px;">
            Enviado em ${new Date().toLocaleString('pt-BR')} pelo ContSuite Contábil
          </p>
        </div>
      `,
    });

    return {
      success: true,
      message: `Conexão SMTP validada com sucesso! Um e-mail de teste foi enviado para ${testRecipient}.`,
    };
  } catch (err: any) {
    console.error('SMTP test error:', err);
    const rawMsg = String(err?.message || '');
    let friendly = rawMsg || 'Falha ao conectar com o servidor SMTP. Verifique o host, porta e credenciais.';
    if (rawMsg.includes('535') || rawMsg.includes('BadCredentials') || rawMsg.includes('Username and Password not accepted')) {
      friendly = `Google recusou o usuário (${config.user}) ou a Senha de App (535 BadCredentials). Confirme se: 1) A Senha de App foi criada logado exatamente na conta ${config.user} (e não em outro Gmail aberto no navegador); 2) A Verificação em duas etapas está ativa nessa conta; 3) Não há erro de digitação nem espaços extras; 4) Há algum alerta de segurança bloqueando o acesso na caixa de entrada de ${config.user}.`;
    }
    return {
      success: false,
      message: friendly,
    };
  }
}

export async function sendEmail({
  to,
  cc,
  subject,
  html,
  text,
}: {
  to: string;
  cc?: string;
  subject: string;
  html: string;
  text?: string;
}): Promise<{
  sent: boolean;
  messageId?: string;
  error?: string;
  senderAddress?: string;
}> {
  const config = getSmtpConfig();
  if (!config) {
    return {
      sent: false,
      error: 'Servidor SMTP não configurado no sistema. Adicione os dados em Configurações de E-mail ou variáveis de ambiente.',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
      connectionTimeout: 12000,
      greetingTimeout: 12000,
    });

    const fromAddress = `"${config.fromName}" <${config.fromEmail || config.user}>`;

    const info = await transporter.sendMail({
      from: fromAddress,
      to,
      cc,
      subject,
      html,
      text: text || undefined,
    });

    console.log(`[Email] Sent successfully to ${to} (cc: ${cc}): ${info.messageId}`);
    return {
      sent: true,
      messageId: info.messageId,
      senderAddress: fromAddress,
    };
  } catch (err: any) {
    console.error(`[Email] Failed to send email to ${to}:`, err);
    return {
      sent: false,
      error: err.message || 'Falha ao enviar e-mail via SMTP.',
    };
  }
}

export interface InboxImapConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  pollIntervalSeconds: number;
  autoTriggerOfx: boolean;
  lastCheckedAt?: string;
  lastStatus?: 'idle' | 'ok' | 'error';
  lastMessage?: string;
  lastImportedCount?: number;
  totalImportedCount?: number;
}

const INBOX_SETTINGS_FILE = path.join(DATA_DIR, 'inbox_settings.json');
const PROCESSED_EMAILS_FILE = path.join(DATA_DIR, 'processed_email_uids.json');

function normalizeInboxParsed(parsed: any): InboxImapConfig {
  const host = parsed.host || 'imap.gmail.com';
  const user = parsed.user || 'contsuitesistemas@gmail.com';
  const pass = parsed.pass ? normalizeAppPassword(host, user, parsed.pass) : '';
  return {
    enabled: parsed.enabled !== false && Boolean(pass),
    host,
    port: Number(parsed.port) || 993,
    secure: parsed.secure !== false,
    user,
    pass,
    pollIntervalSeconds: Number(parsed.pollIntervalSeconds) || 60,
    autoTriggerOfx: parsed.autoTriggerOfx !== false,
    lastCheckedAt: parsed.lastCheckedAt,
    lastStatus: parsed.lastStatus || 'idle',
    lastMessage: parsed.lastMessage,
    lastImportedCount: parsed.lastImportedCount || 0,
    totalImportedCount: parsed.totalImportedCount || 0,
  };
}

export function getInboxConfig(): InboxImapConfig {
  const envHost = process.env.IMAP_HOST;
  const envUser = process.env.IMAP_USER;
  const envPass = process.env.IMAP_PASS;

  if (envHost && envUser && envPass) {
    const port = Number(process.env.IMAP_PORT) || 993;
    return {
      enabled: process.env.IMAP_ENABLED !== 'false',
      host: envHost,
      port,
      secure: process.env.IMAP_SECURE !== 'false' && port !== 143,
      user: envUser,
      pass: normalizeAppPassword(envHost, envUser, envPass),
      pollIntervalSeconds: Number(process.env.IMAP_POLL_SECONDS) || 60,
      autoTriggerOfx: true,
    };
  }

  try {
    if (fs.existsSync(INBOX_SETTINGS_FILE)) {
      const raw = fs.readFileSync(INBOX_SETTINGS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        memoryInboxConfig = normalizeInboxParsed(parsed);
        return memoryInboxConfig;
      }
    }
  } catch (err) {
    console.warn('Could not read inbox_settings.json:', err);
  }

  if (memoryInboxConfig && memoryInboxConfig.pass) {
    return memoryInboxConfig;
  }

  try {
    const dbInbox = loadDb().inboxSettings;
    if (dbInbox && typeof dbInbox === 'object' && dbInbox.pass) {
      memoryInboxConfig = normalizeInboxParsed(dbInbox);
      return memoryInboxConfig;
    }
  } catch (err) {
    console.warn('Could not read inboxSettings from db.json:', err);
  }

  // Fallback convenience: if SMTP already saved credentials for contsuitesistemas@gmail.com, prefill user/pass
  const smtp = getSmtpConfig();
  const smtpMatchesTarget =
    smtp && smtp.user && smtp.user.toLowerCase().trim() === 'contsuitesistemas@gmail.com';

  return {
    enabled: Boolean(smtpMatchesTarget && smtp?.pass),
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    user: 'contsuitesistemas@gmail.com',
    pass: smtpMatchesTarget ? smtp!.pass : '',
    pollIntervalSeconds: 60,
    autoTriggerOfx: true,
    lastStatus: 'idle',
    lastImportedCount: 0,
    totalImportedCount: 0,
  };
}

export function saveInboxConfig(config: InboxImapConfig): InboxImapConfig {
  const normalized = normalizeInboxParsed({
    ...config,
    enabled: config.enabled !== false,
  });
  // Keep user's explicit enabled flag even if they saved config before validating
  normalized.enabled = Boolean(config.enabled);
  memoryInboxConfig = normalized;

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(INBOX_SETTINGS_FILE, JSON.stringify(normalized, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Failed writing inbox_settings.json directly, syncing via db.json/memory:', err);
  }

  try {
    const db = loadDb();
    db.inboxSettings = normalized;
    saveDb(db);
  } catch (err) {
    console.warn('Failed persisting inboxSettings in db.json:', err);
  }

  return normalized;
}

export function getProcessedEmailKeys(): Set<string> {
  try {
    if (fs.existsSync(PROCESSED_EMAILS_FILE)) {
      const raw = fs.readFileSync(PROCESSED_EMAILS_FILE, 'utf-8');
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        return new Set(arr.map(String));
      }
    }
  } catch {}
  return new Set<string>();
}

export function markEmailKeysProcessed(keys: string[]): void {
  if (!keys.length) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const existing = getProcessedEmailKeys();
    keys.forEach((k) => existing.add(k));
    // Keep last 5000 keys bounded
    const list = Array.from(existing).slice(-5000);
    fs.writeFileSync(PROCESSED_EMAILS_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Could not persist processed email keys:', err);
  }
}

