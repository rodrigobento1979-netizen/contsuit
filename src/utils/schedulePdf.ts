import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export interface ScheduleEmployee {
  n: string;
  c: string;
  on: boolean;
  t: string;
}

export interface ScheduleCompanyInfo {
  n: string;
  d: string;
}

export interface ScheduleConfig {
  open: string;
  close: string;
  hours: number;
  model: '6x1' | '5x2';
  lunch: number;
  min: number;
  sat: boolean;
  satOpen: string;
  satClose: string;
  month: string;
  rot: boolean;
  closed: string;
}

export interface EmployeeOverride {
  shift?: 'A' | 'B';
  offDates?: string[];
  workDates?: string[];
  vacation?: { from: string; to: string }[];
}

export type ScheduleOverrides = Record<number, EmployeeOverride>;

export interface ScheduleCell {
  t: 'w' | 'off';
  x?: string;
  d?: string;
  i?: number;
  tog?: boolean;
  lost?: boolean;
  a?: string;
  b?: string;
  l?: string;
  sh?: 'A' | 'B' | 'S';
}

export interface ScheduleWeekRow {
  e: ScheduleEmployee;
  cells: ScheduleCell[];
  mins: number;
}

export interface ScheduleCoverage {
  n: number;
  low: boolean;
  show: boolean;
}

export interface ScheduleWeek {
  dates: string[];
  rows: ScheduleWeekRow[];
  cov: ScheduleCoverage[];
}

export interface ScheduleSummaryItem {
  e: ScheduleEmployee;
  f: number;
  sb: number;
}

export interface BuiltSchedule {
  weeks: ScheduleWeek[];
  warns: string[];
  sum: ScheduleSummaryItem[];
}

export const DAYS_SHORT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

export const DEFAULT_EMPLOYEES: ScheduleEmployee[] = [
  ...([
    ['Wequisley de Paula Marcolino', 'Vendedor'],
    ['Vanilson Carlos de Oliveira', 'Assistente administrativo'],
    ['Maria Lucia Teodoro', 'Vendedora'],
    ['Diego Frederico de Matos', 'Chaveiro'],
    ['Flaviana Felix de Souza', 'Vendedora'],
    ['Valdirene Clemente da Silva', 'Vendedora'],
    ['Mario Lucio de Sousa', 'Vendedor'],
    ['Roseli Aparecida de Oliveira Tavares', 'Vendedora'],
  ].map((e) => ({ n: e[0], c: e[1], on: true, t: 'Empregado' }))),
  { n: 'Maurilio Jose de Matos', c: 'Sócio administrador', on: false, t: 'Sócio' },
  { n: 'Katia Pinto da Rocha', c: 'Contador', on: false, t: 'Autônomo' },
];

export const DEFAULT_SCHEDULE_COMPANY: ScheduleCompanyInfo = {
  n: 'ELETROCHAVES',
  d: 'CNPJ 25.368.663/0001-94 · Rua Getúlio Vargas, 196, Centro, Ouro Preto/MG · (31) 3551-3202',
};

export const DEFAULT_SCHEDULE_CONFIG: ScheduleConfig = {
  open: '08:00',
  close: '18:00',
  hours: 44,
  model: '6x1',
  lunch: 60,
  min: 4,
  sat: true,
  satOpen: '08:00',
  satClose: '12:00',
  month: '2026-12',
  rot: false,
  closed: '25/12, 01/01',
};

export const tm = (s: string): number => {
  const [a, b] = (s || '00:00').split(':');
  return (+a || 0) * 60 + (+b || 0);
};

export const hm = (m: number): string =>
  String(Math.floor(m / 60)).padStart(2, '0') +
  ':' +
  String(Math.round(m % 60)).padStart(2, '0');

export const brDate = (isoStr: string): string =>
  isoStr.slice(8) + '/' + isoStr.slice(5, 7);

export const fmtHours = (m: number): string =>
  Math.floor(m / 60) + 'h' + (m % 60 ? String(m % 60).padStart(2, '0') : '');

const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

export function buildSchedule(
  employees: ScheduleEmployee[],
  cfg: ScheduleConfig,
  ov: ScheduleOverrides
): BuiltSchedule {
  const o = tm(cfg.open);
  const c = tm(cfg.close);
  const activeEmps = employees.filter((e) => e.on);
  const H = cfg.hours * 60;
  const L = cfg.lunch;
  const open = cfg.sat ? 6 : 5;
  const warns: string[] = [];
  const weeks: ScheduleWeek[] = [];
  const sO = tm(cfg.satOpen);
  const sC = tm(cfg.satClose);
  const sSp = Math.max(0, sC - sO);
  const satWork = sSp > 360 ? sSp - L : sSp;

  if (cfg.sat && sSp <= 0) {
    warns.push('Sábado: o horário de fechamento precisa ser depois da abertura.');
  }

  const [Y, M] = (cfg.month || '2026-12').split('-').map(Number);
  const pre = cfg.month || '2026-12';
  const st = new Date(Date.UTC(Y, M - 1, 1));
  st.setUTCDate(st.getUTCDate() - ((st.getUTCDay() + 6) % 7));
  const last = new Date(Date.UTC(Y, M, 0));
  const closed = (cfg.closed || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const std = cfg.model === '6x1';

  for (let w = 0; st <= last; w++) {
    const dates = [...Array(7)].map((_, k) => {
      const d = new Date(st);
      d.setUTCDate(d.getUTCDate() + k);
      return isoDate(d);
    });
    st.setUTCDate(st.getUTCDate() + 7);
    const rows: ScheduleWeekRow[] = [];

    activeEmps.forEach((e, i) => {
      const p = ov[i] || {};
      const CL = c;
      const satOff = std ? !cfg.sat || i % 4 === w % 4 : false;
      const offDay = std
        ? cfg.sat && satOff
          ? 5
          : -1
        : cfg.sat
        ? (i + w) % 6
        : -1;
      const wSat = cfg.sat && offDay !== 5 && !(std && satOff);
      const nwd = std ? 5 : wSat ? 4 : 5;
      const base = Math.floor((wSat ? H - satWork : H) / nwd);
      const sh: 'A' | 'B' =
        p.shift === 'A' || p.shift === 'B'
          ? p.shift
          : cfg.rot
          ? (i + w) % 2
            ? 'A'
            : 'B'
          : i % 2
          ? 'A'
          : 'B';

      const kinds: ScheduleCell[] = dates.map((d, k) => {
        if ((p.vacation || []).some((v) => d >= v.from && d <= v.to)) {
          return { t: 'off', x: 'FÉRIAS', lost: k < open };
        }
        if (k === 6) return { t: 'off', x: 'FOLGA' };
        if (k >= open) return { t: 'off', x: 'FECHADO' };
        if (closed.includes(brDate(d))) return { t: 'off', x: 'FERIADO', lost: true };
        if ((p.workDates || []).includes(d)) return { t: 'w', d, i, tog: true };
        if ((p.offDates || []).includes(d)) return { t: 'off', x: 'FOLGA*', d, i, tog: true };
        if (k === offDay) return { t: 'off', x: 'FOLGA', d, i, tog: true };
        return { t: 'w', d, i, tog: true };
      });

      const lost = kinds.some((x) => x.lost);
      const satW = kinds[5].t === 'w' ? satWork : 0;
      const nw = kinds.filter((x, k) => k < 5 && x.t === 'w').length;
      let per = nw ? Math.max(0, Math.floor((H - satW) / nw)) : 0;
      let rem = nw ? Math.max(0, H - satW - per * nw) : 0;
      if (lost && per >= base) {
        per = base;
        rem = 0;
      }
      const cap = Math.min(600, CL - o - L);
      if (per + (rem ? 1 : 0) > cap) {
        warns.push(
          `${e.n.split(' ')[0]} (semana de ${brDate(dates[0])}): jornada de ${hm(
            per
          )} não cabe no horário da loja (máx. ${hm(
            Math.max(0, cap)
          )}). As horas ficam abaixo do limite semanal.`
        );
        per = Math.max(0, cap);
        rem = 0;
      }
      if (satW > H) {
        warns.push('O horário de sábado já passa do limite semanal de horas.');
      }

      let mins = 0;
      let idx = 0;
      const cells: ScheduleCell[] = kinds.map((x, k) => {
        if (x.t !== 'w') return x;
        if (k === 5) {
          mins += satW;
          const m = sO + Math.round(sSp / 2 / 15) * 15;
          return {
            ...x,
            a: cfg.satOpen,
            b: cfg.satClose,
            l: sSp > 360 ? `${hm(m)}–${hm(m + L)}` : '',
            sh: 'S',
          };
        }
        const wd = per + (idx++ < rem ? 1 : 0);
        mins += wd;
        const sp = wd + L;
        const s = sh === 'A' ? o : Math.max(o, CL - sp);
        const ls = s + Math.round(wd / 2 / 15) * 15;
        return {
          ...x,
          a: hm(s),
          b: hm(s + sp),
          l: `${hm(ls)}–${hm(ls + L)}`,
          sh,
        };
      });

      rows.push({ e, cells, mins });
    });

    const cov: ScheduleCoverage[] = dates.map((d, k) => {
      const n = rows.filter((r) => r.cells[k].t === 'w').length;
      const ok = k < open && !closed.includes(brDate(d));
      if (ok && n < cfg.min) {
        warns.push(
          `${brDate(d)} (${DAYS_SHORT[k]}): só ${n} pessoa(s) trabalhando (mínimo ${cfg.min}).`
        );
      }
      return { n, low: ok && n < cfg.min, show: ok };
    });

    weeks.push({ dates, rows, cov });
  }

  const sum: ScheduleSummaryItem[] = activeEmps.map((e, i) => {
    let f = 0;
    let sb = 0;
    weeks.forEach((wk) =>
      wk.rows[i]?.cells.forEach((cell, k) => {
        if (
          cell.t === 'off' &&
          k < 6 &&
          cell.x &&
          /^FOLGA/.test(cell.x) &&
          wk.dates[k].startsWith(pre)
        ) {
          f++;
          if (k === 5) sb++;
        }
      })
    );
    return { e, f, sb };
  });

  return { weeks, warns: [...new Set(warns)], sum };
}

function parseCSV(t: string): string[][] {
  const l = t.split('\n')[0] || '';
  const d = l.split(';').length > l.split(',').length ? ';' : ',';
  const rows: string[][] = [];
  let r: string[] = [];
  let f = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          f += '"';
          i++;
        } else {
          q = false;
        }
      } else {
        f += c;
      }
    } else if (c === '"') {
      q = true;
    } else if (c === d) {
      r.push(f);
      f = '';
    } else if (c === '\n') {
      r.push(f);
      rows.push(r);
      r = [];
      f = '';
    } else if (c !== '\r') {
      f += c;
    }
  }
  if (f || r.length) {
    r.push(f);
    rows.push(r);
  }
  return rows;
}

const nz = (s: string) =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const tc = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase())
    .replace(/ (De|Da|Do|Dos|Das|E) /g, (x) => x.toLowerCase());

export function parseScheduleCsvBuffer(
  buf: ArrayBuffer,
  fallbackCompany: ScheduleCompanyInfo
): {
  employees: ScheduleEmployee[];
  company: ScheduleCompanyInfo;
  suggestedHours?: number;
} {
  let t: string;
  try {
    t = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    t = new TextDecoder('windows-1252').decode(buf);
  }

  const rows = parseCSV(t).filter((r) => r.length > 3);
  if (!rows.length) {
    throw new Error('Arquivo CSV inválido');
  }
  const h = rows[0].map(nz);
  const ix = (n: string) => h.indexOf(nz(n));
  const iN = ix('Nome Completo');
  if (iN < 0) {
    throw new Error('Coluna "Nome Completo" não encontrada');
  }
  const g = (r: string[], n: string) => {
    const k = ix(n);
    return k < 0 ? '' : (r[k] || '').trim();
  };

  const list = rows
    .slice(1)
    .filter((r) => r[iN])
    .map((r) => ({
      n: tc(r[iN].trim()),
      c: g(r, 'Nome do Cargo'),
      t: g(r, 'Identificação') || 'Empregado',
      dem: g(r, 'Data Demissão'),
      hs: parseFloat(g(r, 'Horas Semanais').replace(',', '.')) || 0,
    }));

  if (!list.length) {
    throw new Error('Nenhum funcionário encontrado');
  }

  const employees: ScheduleEmployee[] = list
    .filter((e) => !e.dem)
    .map((e) => ({
      n: e.n,
      c: e.c,
      t: e.t,
      on: nz(e.t) === 'empregado',
    }));

  const r0 = rows[1] || [];
  const nm = g(r0, 'Nome Fantasia') || g(r0, 'Razão Social Empresa');
  const end = [
    (g(r0, 'Tipo Logradouro Empresa') + ' ' + g(r0, 'Logradouro Empresa')).trim(),
    g(r0, 'Número Endereço Empresa'),
    g(r0, 'Bairro Empresa'),
  ]
    .filter(Boolean)
    .join(', ');
  const cid = [g(r0, 'Cidade Empresa'), g(r0, 'UF Empresa')]
    .filter(Boolean)
    .join('/');
  const company: ScheduleCompanyInfo = {
    n: nm || fallbackCompany.n,
    d:
      [
        g(r0, 'CNPJ / CPF') && 'CNPJ ' + g(r0, 'CNPJ / CPF'),
        end,
        cid,
        g(r0, 'Tel. Empresa'),
      ]
        .filter(Boolean)
        .join(' · ') || fallbackCompany.d,
  };

  const hs = list
    .filter((e) => !e.dem && nz(e.t) === 'empregado' && e.hs)
    .map((e) => e.hs);
  let suggestedHours: number | undefined;
  if (hs.length) {
    suggestedHours = hs.sort(
      (a, b) =>
        hs.filter((v) => v === b).length - hs.filter((v) => v === a).length
    )[0];
  }

  return { employees, company, suggestedHours };
}

function safePdfStr(s: string): string {
  return String(s || '')
    .replace(/[–—]/g, '-')
    .replace(/[·•]/g, '|')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\xFF]/g, ' ')
    .trim();
}

function fitText(text: string, maxW: number, font: any, size: number): string {
  const s = safePdfStr(text);
  if (!s) return '';
  if (font.widthOfTextAtSize(s, size) <= maxW) return s;
  let out = s;
  while (out.length > 1 && font.widthOfTextAtSize(out + '...', size) > maxW) {
    out = out.slice(0, -1);
  }
  return out ? out + '...' : '';
}

function wrapText(
  text: string,
  maxW: number,
  font: any,
  size: number
): string[] {
  const words = safePdfStr(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let curr = '';
  for (const w of words) {
    const test = curr ? `${curr} ${w}` : w;
    if (font.widthOfTextAtSize(test, size) <= maxW) {
      curr = test;
    } else {
      if (curr) lines.push(curr);
      curr = w;
    }
  }
  if (curr) lines.push(curr);
  return lines;
}

export async function downloadSchedulePdf(params: {
  company: ScheduleCompanyInfo;
  cfg: ScheduleConfig;
  built: BuiltSchedule;
}): Promise<void> {
  const { company, cfg, built } = params;
  const { weeks, warns, sum } = built;

  const pdfDoc = await PDFDocument.create();
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // A4 Landscape in points
  const W = 841.89;
  const H = 595.28;
  const M = 28;
  const contentW = W - M * 2;

  // ContSuite Teal & Emerald Palette
  const TEAL_DARK = rgb(0, 0.302, 0.251); // #004d40
  const TEAL_MAIN = rgb(0, 0.537, 0.482); // #00897b
  const TEAL_MINT = rgb(0, 0.749, 0.647); // #00bfa5
  const TEAL_CELL = rgb(0.878, 0.949, 0.945); // #e0f2f1
  const AMBER_CELL = rgb(1, 0.953, 0.859); // #fef3c7
  const SAT_CELL = rgb(0.91, 0.933, 0.949); // #e8eef2
  const OFF_CELL = rgb(0.925, 0.937, 0.953); // #eceff3
  const NAME_CELL = rgb(0.969, 0.976, 0.984);
  const BORDER_CLR = rgb(0.81, 0.85, 0.88);
  const TEXT_DARK = rgb(0.06, 0.09, 0.16);
  const TEXT_MUTED = rgb(0.39, 0.45, 0.54);
  const WARN_CLR = rgb(0.71, 0.33, 0.04);

  const mn0 = new Date(`${cfg.month}-01T12:00:00Z`).toLocaleDateString(
    'pt-BR',
    { month: 'long', year: 'numeric', timeZone: 'UTC' }
  );
  const mn = mn0.charAt(0).toUpperCase() + mn0.slice(1);
  const hs = `${String(cfg.hours).replace('.', ',')}h`;

  const pagesCreated: any[] = [];
  let page = pdfDoc.addPage([W, H]);
  pagesCreated.push(page);

  // Page 1 Hero Banner
  const bannerH = 66;
  page.drawRectangle({
    x: 0,
    y: H - bannerH,
    width: W,
    height: bannerH,
    color: TEAL_DARK,
  });
  page.drawRectangle({
    x: 0,
    y: H - bannerH - 3,
    width: W,
    height: 3,
    color: TEAL_MINT,
  });

  page.drawText(fitText(company.n, contentW - 240, fontBold, 18), {
    x: M,
    y: H - 28,
    size: 18,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(fitText(company.d, contentW - 240, fontReg, 8.5), {
    x: M,
    y: H - 46,
    size: 8.5,
    font: fontReg,
    color: rgb(0.78, 0.94, 0.91),
  });

  const rightTitle = 'RELATORIO DE ESCALA DE FOLGAS';
  const rtW = fontBold.widthOfTextAtSize(rightTitle, 12.5);
  page.drawText(rightTitle, {
    x: W - M - rtW,
    y: H - 26,
    size: 12.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  const mnSafe = safePdfStr(mn);
  const mnW = fontReg.widthOfTextAtSize(mnSafe, 9.5);
  page.drawText(mnSafe, {
    x: W - M - mnW,
    y: H - 44,
    size: 9.5,
    font: fontReg,
    color: rgb(0.655, 1, 0.922),
  });

  let y = H - bannerH - 16;

  const newSubPage = () => {
    page = pdfDoc.addPage([W, H]);
    pagesCreated.push(page);
    const barH = 26;
    page.drawRectangle({
      x: 0,
      y: H - barH,
      width: W,
      height: barH,
      color: TEAL_DARK,
    });
    page.drawRectangle({
      x: 0,
      y: H - barH - 2,
      width: W,
      height: 2,
      color: TEAL_MINT,
    });
    page.drawText(fitText(company.n, contentW - 200, fontBold, 9.5), {
      x: M,
      y: H - 17,
      size: 9.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    const rTxt = safePdfStr(`Escala de folgas - ${mn}`);
    const rw = fontReg.widthOfTextAtSize(rTxt, 9);
    page.drawText(rTxt, {
      x: W - M - rw,
      y: H - 17,
      size: 9,
      font: fontReg,
      color: rgb(0.655, 1, 0.922),
    });
    y = H - barH - 18;
  };

  // Parameters summary bar
  const paramHeaders = [
    'Mes de referencia',
    'Seg a Sex',
    'Sabado',
    'Carga semanal',
    'Modelo',
    'Intervalo',
    'Minimo por dia',
  ];
  const paramValues = [
    mnSafe,
    `${cfg.open} as ${cfg.close}`,
    cfg.sat ? `${cfg.satOpen} as ${cfg.satClose}` : 'Fechado',
    hs,
    cfg.model,
    `${cfg.lunch} min`,
    `${cfg.min} pessoas`,
  ];
  const pColW = contentW / paramHeaders.length;
  const pHeadH = 16;
  const pBodyH = 18;

  paramHeaders.forEach((hTxt, idx) => {
    const px = M + idx * pColW;
    page.drawRectangle({
      x: px,
      y: y - pHeadH,
      width: pColW,
      height: pHeadH,
      color: TEAL_CELL,
      borderColor: BORDER_CLR,
      borderWidth: 0.6,
    });
    const tw = fontBold.widthOfTextAtSize(hTxt, 7.5);
    page.drawText(hTxt, {
      x: px + (pColW - tw) / 2,
      y: y - 11,
      size: 7.5,
      font: fontBold,
      color: TEAL_DARK,
    });

    const valTxt = fitText(paramValues[idx], pColW - 6, fontReg, 8);
    page.drawRectangle({
      x: px,
      y: y - pHeadH - pBodyH,
      width: pColW,
      height: pBodyH,
      color: rgb(1, 1, 1),
      borderColor: BORDER_CLR,
      borderWidth: 0.6,
    });
    const vw = fontReg.widthOfTextAtSize(valTxt, 8);
    page.drawText(valTxt, {
      x: px + (pColW - vw) / 2,
      y: y - pHeadH - 12,
      size: 8,
      font: fontReg,
      color: TEXT_DARK,
    });
  });

  y -= pHeadH + pBodyH + 16;

  // Weekly tables
  const nameColW = 148;
  const hoursColW = 54;
  const dayColW = (contentW - nameColW - hoursColW) / 7;
  const colWidths = [nameColW, ...Array(7).fill(dayColW), hoursColW];

  const rowH = 22;
  const headH = 22;
  const covH = 16;

  weeks.forEach((wk) => {
    const blockH = 16 + headH + wk.rows.length * rowH + covH + 10;
    if (y - blockH < 34) {
      newSubPage();
    }

    // Section title
    page.drawRectangle({
      x: M,
      y: y - 11,
      width: 4,
      height: 13,
      color: TEAL_MAIN,
    });
    page.drawText(
      safePdfStr(`Semana de ${brDate(wk.dates[0])} a ${brDate(wk.dates[6])}`),
      {
        x: M + 9,
        y: y - 9,
        size: 10,
        font: fontBold,
        color: TEAL_DARK,
      }
    );
    y -= 16;

    // Header row
    let cx = M;
    const weekHeaders = [
      { l1: 'Funcionario', l2: '' },
      ...wk.dates.map((d, k) => ({ l1: DAYS_SHORT[k], l2: brDate(d) })),
      { l1: 'Horas', l2: `lim. ${hs}` },
    ];
    weekHeaders.forEach((hd, idx) => {
      const cw = colWidths[idx];
      page.drawRectangle({
        x: cx,
        y: y - headH,
        width: cw,
        height: headH,
        color: TEAL_DARK,
        borderColor: rgb(0.15, 0.45, 0.4),
        borderWidth: 0.5,
      });
      const t1 = safePdfStr(hd.l1);
      const w1 = fontBold.widthOfTextAtSize(t1, 7.5);
      page.drawText(t1, {
        x: idx === 0 ? cx + 5 : cx + (cw - w1) / 2,
        y: hd.l2 ? y - 9 : y - 14,
        size: 7.5,
        font: fontBold,
        color: rgb(1, 1, 1),
      });
      if (hd.l2) {
        const t2 = safePdfStr(hd.l2);
        const w2 = fontReg.widthOfTextAtSize(t2, 6.8);
        page.drawText(t2, {
          x: cx + (cw - w2) / 2,
          y: y - 18,
          size: 6.8,
          font: fontReg,
          color: rgb(0.75, 0.94, 0.9),
        });
      }
      cx += cw;
    });
    y -= headH;

    // Employee rows
    wk.rows.forEach((r) => {
      let rx = M;

      // Name cell
      page.drawRectangle({
        x: rx,
        y: y - rowH,
        width: colWidths[0],
        height: rowH,
        color: NAME_CELL,
        borderColor: BORDER_CLR,
        borderWidth: 0.5,
      });
      page.drawText(fitText(r.e.n, colWidths[0] - 8, fontBold, 7.2), {
        x: rx + 4,
        y: y - 9.5,
        size: 7.2,
        font: fontBold,
        color: TEXT_DARK,
      });
      if (r.e.c) {
        page.drawText(fitText(r.e.c, colWidths[0] - 8, fontReg, 6.3), {
          x: rx + 4,
          y: y - 18,
          size: 6.3,
          font: fontReg,
          color: TEXT_MUTED,
        });
      }
      rx += colWidths[0];

      // 7 Day cells
      r.cells.forEach((cell, cIdx) => {
        const cw = colWidths[cIdx + 1];
        const fill =
          cell.t === 'w'
            ? cell.sh === 'A'
              ? TEAL_CELL
              : cell.sh === 'B'
              ? AMBER_CELL
              : SAT_CELL
            : OFF_CELL;

        page.drawRectangle({
          x: rx,
          y: y - rowH,
          width: cw,
          height: rowH,
          color: fill,
          borderColor: BORDER_CLR,
          borderWidth: 0.5,
        });

        if (cell.t === 'w') {
          const line1 = safePdfStr(`${cell.a}-${cell.b}`);
          const l1w = fontBold.widthOfTextAtSize(line1, 7.2);
          page.drawText(line1, {
            x: rx + (cw - l1w) / 2,
            y: y - 9.5,
            size: 7.2,
            font: fontBold,
            color: TEXT_DARK,
          });
          const line2 = safePdfStr(
            cell.l ? `alm ${cell.l}` : 'sem intervalo'
          );
          const l2w = fontReg.widthOfTextAtSize(line2, 6.1);
          page.drawText(line2, {
            x: rx + (cw - l2w) / 2,
            y: y - 18,
            size: 6.1,
            font: fontReg,
            color: TEXT_MUTED,
          });
        } else {
          const offTxt = safePdfStr(cell.x || 'FOLGA');
          const ow = fontBold.widthOfTextAtSize(offTxt, 7);
          page.drawText(offTxt, {
            x: rx + (cw - ow) / 2,
            y: y - 13.5,
            size: 7,
            font: fontBold,
            color: TEXT_MUTED,
          });
        }

        rx += cw;
      });

      // Hours cell
      const hw = colWidths[8];
      page.drawRectangle({
        x: rx,
        y: y - rowH,
        width: hw,
        height: rowH,
        color: rgb(1, 1, 1),
        borderColor: BORDER_CLR,
        borderWidth: 0.5,
      });
      const hTxt = safePdfStr(fmtHours(r.mins));
      const htw = fontBold.widthOfTextAtSize(hTxt, 7.6);
      page.drawText(hTxt, {
        x: rx + (hw - htw) / 2,
        y: y - 13.5,
        size: 7.6,
        font: fontBold,
        color: r.mins < cfg.hours * 60 ? WARN_CLR : TEXT_DARK,
      });

      y -= rowH;
    });

    // Coverage row ("Presentes")
    let px = M;
    page.drawRectangle({
      x: px,
      y: y - covH,
      width: colWidths[0],
      height: covH,
      color: rgb(1, 1, 1),
      borderColor: BORDER_CLR,
      borderWidth: 0.5,
    });
    page.drawText('Presentes', {
      x: px + 4,
      y: y - 11,
      size: 7.2,
      font: fontBold,
      color: TEXT_MUTED,
    });
    px += colWidths[0];

    wk.cov.forEach((c, idx) => {
      const cw = colWidths[idx + 1];
      page.drawRectangle({
        x: px,
        y: y - covH,
        width: cw,
        height: covH,
        color: rgb(1, 1, 1),
        borderColor: BORDER_CLR,
        borderWidth: 0.5,
      });
      const txt = c.show ? String(c.n) : '-';
      const tw = fontBold.widthOfTextAtSize(txt, 7.5);
      page.drawText(txt, {
        x: px + (cw - tw) / 2,
        y: y - 11,
        size: 7.5,
        font: fontBold,
        color: c.low ? rgb(0.75, 0.1, 0.1) : TEXT_MUTED,
      });
      px += cw;
    });

    page.drawRectangle({
      x: px,
      y: y - covH,
      width: colWidths[8],
      height: covH,
      color: rgb(1, 1, 1),
      borderColor: BORDER_CLR,
      borderWidth: 0.5,
    });
    y -= covH + 14;
  });

  // Monthly Summary Table
  const sumNeedH = 22 + 18 + sum.length * 16 + 20;
  if (y - sumNeedH < 36) {
    newSubPage();
  }

  page.drawRectangle({
    x: M,
    y: y - 11,
    width: 4,
    height: 13,
    color: TEAL_MAIN,
  });
  page.drawText('Resumo das folgas no mes', {
    x: M + 9,
    y: y - 9,
    size: 10,
    font: fontBold,
    color: TEAL_DARK,
  });
  y -= 16;

  const sWidths = [260, 240, 140, contentW - 640];
  const sHeads = [
    'Funcionario',
    'Cargo',
    'Folgas (Seg a Sab)',
    'Sabados de folga',
  ];
  let sx = M;
  sHeads.forEach((sh, idx) => {
    const sw = sWidths[idx];
    page.drawRectangle({
      x: sx,
      y: y - 18,
      width: sw,
      height: 18,
      color: TEAL_DARK,
      borderColor: BORDER_CLR,
      borderWidth: 0.5,
    });
    const tw = fontBold.widthOfTextAtSize(sh, 7.8);
    page.drawText(sh, {
      x: idx < 2 ? sx + 6 : sx + (sw - tw) / 2,
      y: y - 12,
      size: 7.8,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    sx += sw;
  });
  y -= 18;

  sum.forEach((item, rIdx) => {
    let rx = M;
    const vals = [item.e.n, item.e.c || '', String(item.f), String(item.sb)];
    vals.forEach((v, idx) => {
      const sw = sWidths[idx];
      page.drawRectangle({
        x: rx,
        y: y - 16,
        width: sw,
        height: 16,
        color: rIdx % 2 === 1 ? NAME_CELL : rgb(1, 1, 1),
        borderColor: BORDER_CLR,
        borderWidth: 0.5,
      });
      const txt = fitText(v, sw - 10, fontReg, 7.6);
      const tw = fontReg.widthOfTextAtSize(txt, 7.6);
      page.drawText(txt, {
        x: idx < 2 ? rx + 6 : rx + (sw - tw) / 2,
        y: y - 11,
        size: 7.6,
        font: idx === 0 ? fontBold : fontReg,
        color: TEXT_DARK,
      });
      rx += sw;
    });
    y -= 16;
  });

  y -= 14;

  // Legend & Notes
  const notes = [
    'Legenda: verde-agua = turno da manha; ambar = turno da tarde; cinza = sabado (horario reduzido) ou folga. FOLGA* = folga definida manualmente.',
    'O total semanal nao ultrapassa o limite informado; semanas com feriado ou ferias podem ficar abaixo. Jornada diaria acima de 8h exige acordo de compensacao.',
    ...warns.map((w) => `Atencao: ${w}`),
  ];

  notes.forEach((note) => {
    const lines = wrapText(note, contentW, fontReg, 7.8);
    if (y - lines.length * 10 < 56) {
      newSubPage();
    }
    lines.forEach((ln) => {
      page.drawText(ln, {
        x: M,
        y,
        size: 7.8,
        font: fontReg,
        color: note.startsWith('Atencao:') ? WARN_CLR : TEXT_MUTED,
      });
      y -= 10.5;
    });
    y -= 2;
  });

  // Signature lines
  if (y < 68) {
    newSubPage();
  }
  const sigY = Math.min(y - 26, 62);
  page.drawLine({
    start: { x: M + 40, y: sigY },
    end: { x: M + 280, y: sigY },
    thickness: 0.7,
    color: TEXT_MUTED,
  });
  page.drawLine({
    start: { x: W - M - 280, y: sigY },
    end: { x: W - M - 40, y: sigY },
    thickness: 0.7,
    color: TEXT_MUTED,
  });

  const sig1 = 'Responsavel pela empresa';
  const sig2 = 'Ciencia dos funcionarios';
  page.drawText(sig1, {
    x: M + 160 - fontReg.widthOfTextAtSize(sig1, 8) / 2,
    y: sigY - 12,
    size: 8,
    font: fontReg,
    color: TEXT_MUTED,
  });
  page.drawText(sig2, {
    x: W - M - 160 - fontReg.widthOfTextAtSize(sig2, 8) / 2,
    y: sigY - 12,
    size: 8,
    font: fontReg,
    color: TEXT_MUTED,
  });

  // Footer on every page
  const totalPages = pagesCreated.length;
  const dateStr = new Date().toLocaleDateString('pt-BR');
  pagesCreated.forEach((p, idx) => {
    p.drawText(
      safePdfStr(`${company.n} - Relatorio gerado em ${dateStr} | ContSuite`),
      {
        x: M,
        y: 16,
        size: 7.5,
        font: fontReg,
        color: TEXT_MUTED,
      }
    );
    const pgTxt = `Pagina ${idx + 1} de ${totalPages}`;
    const pgW = fontBold.widthOfTextAtSize(pgTxt, 7.5);
    p.drawText(pgTxt, {
      x: W - M - pgW,
      y: 16,
      size: 7.5,
      font: fontBold,
      color: TEXT_DARK,
    });
  });

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `escala-de-folgas-${cfg.month}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
