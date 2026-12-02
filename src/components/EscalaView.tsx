import React, { useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Upload,
  Sparkles,
  Undo2,
  FileDown,
  Printer,
  AlertTriangle,
  Building2,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { Company } from '../types';
import {
  DAYS_SHORT,
  DEFAULT_EMPLOYEES,
  DEFAULT_SCHEDULE_COMPANY,
  DEFAULT_SCHEDULE_CONFIG,
  ScheduleCompanyInfo,
  ScheduleConfig,
  ScheduleEmployee,
  ScheduleOverrides,
  brDate,
  buildSchedule,
  downloadSchedulePdf,
  fmtHours,
  parseScheduleCsvBuffer,
} from '../utils/schedulePdf';
import { escapeHtml, printCleanHtmlDocument } from '../utils/reportPrint';

interface EscalaViewProps {
  currentCompany: Company;
}

interface HistorySnapshot {
  cfg: ScheduleConfig;
  ov: ScheduleOverrides;
}

const ISO_REGEX = /^\d{4}-\d\d-\d\d$/;

export const EscalaView: React.FC<EscalaViewProps> = ({ currentCompany }) => {
  const [employees, setEmployees] = useState<ScheduleEmployee[]>(() =>
    DEFAULT_EMPLOYEES.map((e) => ({ ...e }))
  );
  const [companyInfo, setCompanyInfo] = useState<ScheduleCompanyInfo>(() => ({
    ...DEFAULT_SCHEDULE_COMPANY,
  }));
  const [fileMessage, setFileMessage] = useState<string>(
    'Usando os dados de exemplo (8 empregados). Envie um CSV para substituir.'
  );

  // Draft form state (synced on "Gerar escala" and AI patches, matching original behavior)
  const [formCfg, setFormCfg] = useState<ScheduleConfig>(() => ({
    ...DEFAULT_SCHEDULE_CONFIG,
  }));
  // Active schedule config used for rendering
  const [activeCfg, setActiveCfg] = useState<ScheduleConfig>(() => ({
    ...DEFAULT_SCHEDULE_CONFIG,
  }));

  const [overrides, setOverrides] = useState<ScheduleOverrides>({});
  const [history, setHistory] = useState<HistorySnapshot[]>([]);

  const [aiRequest, setAiRequest] = useState<string>('');
  const [aiReply, setAiReply] = useState<{ text: string; isError?: boolean } | null>(null);
  const [isAskingAi, setIsAskingAi] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [pdfMessage, setPdfMessage] = useState<string>('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const built = useMemo(
    () => buildSchedule(employees, activeCfg, overrides),
    [employees, activeCfg, overrides]
  );

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.on),
    [employees]
  );

  const monthLabel = useMemo(() => {
    const d = new Date(`${activeCfg.month || '2026-12'}-01T12:00:00Z`);
    return d.toLocaleDateString('pt-BR', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }, [activeCfg.month]);

  const scheduleSubtext = useMemo(() => {
    const hoursStr = String(activeCfg.hours).replace('.', ',');
    const satText = activeCfg.sat
      ? `Sáb ${activeCfg.satOpen} às ${activeCfg.satClose}`
      : 'Sáb fechado';
    return `${monthLabel} · Seg a Sex ${activeCfg.open} às ${activeCfg.close} · ${satText} · ${hoursStr}h semanais · ${activeCfg.model}`;
  }, [activeCfg, monthLabel]);

  const pushHistory = (cfgToSave: ScheduleConfig, ovToSave: ScheduleOverrides) => {
    setHistory((prev) => [
      ...prev,
      {
        cfg: { ...cfgToSave },
        ov: JSON.parse(JSON.stringify(ovToSave)),
      },
    ]);
  };

  const resetOverridesAndHistory = () => {
    setOverrides({});
    setHistory([]);
    setAiReply(null);
  };

  const handleLoadCsvFile = (file?: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const result = reader.result;
        if (!(result instanceof ArrayBuffer)) return;
        const parsed = parseScheduleCsvBuffer(result, companyInfo);
        setEmployees(parsed.employees);
        setCompanyInfo(parsed.company);
        const nextHours = parsed.suggestedHours
          ? Math.min(44, Math.max(20, parsed.suggestedHours))
          : formCfg.hours;
        const nextCfg = { ...formCfg, hours: nextHours };
        setFormCfg(nextCfg);
        setActiveCfg(nextCfg);
        resetOverridesAndHistory();
        const selectedCount = parsed.employees.filter((e) => e.on).length;
        setFileMessage(
          `${file.name} importado: ${selectedCount} empregados selecionados de ${parsed.employees.length} registros.`
        );
      } catch {
        setFileMessage(
          'Não consegui ler esse arquivo. Envie o CSV exportado do sistema de folha (com a coluna Nome Completo).'
        );
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleToggleEmployee = (index: number, checked: boolean) => {
    setEmployees((prev) =>
      prev.map((emp, idx) => (idx === index ? { ...emp, on: checked } : emp))
    );
    resetOverridesAndHistory();
  };

  const handleUseActiveCompany = () => {
    setCompanyInfo({
      n: (currentCompany.fantasyName || currentCompany.name || 'Empresa').toUpperCase(),
      d: [
        currentCompany.cnpj ? `CNPJ ${currentCompany.cnpj}` : '',
        currentCompany.phone || '',
        currentCompany.contactEmail || '',
      ]
        .filter(Boolean)
        .join(' · '),
    });
  };

  const handleGenerateSchedule = () => {
    const normalized: ScheduleConfig = {
      ...formCfg,
      open: formCfg.open || '08:00',
      close: formCfg.close || '18:00',
      hours: Math.min(44, Math.max(20, Number(formCfg.hours) || 44)),
      lunch: Math.max(15, Number(formCfg.lunch) || 60),
      min: Math.max(1, Number(formCfg.min) || 1),
      satOpen: formCfg.satOpen || '08:00',
      satClose: formCfg.satClose || '12:00',
      month: formCfg.month || '2026-12',
    };
    setFormCfg(normalized);
    setActiveCfg(normalized);
  };

  const handleCellToggle = (empIdx: number, dateIso: string, wasWork: boolean) => {
    pushHistory(activeCfg, overrides);
    setOverrides((prev) => {
      const next: ScheduleOverrides = JSON.parse(JSON.stringify(prev));
      const curr = next[empIdx] || {};
      curr.offDates = (curr.offDates || []).filter((d) => d !== dateIso);
      curr.workDates = (curr.workDates || []).filter((d) => d !== dateIso);
      if (wasWork) {
        curr.offDates.push(dateIso);
      } else {
        curr.workDates.push(dateIso);
      }
      next[empIdx] = curr;
      return next;
    });
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prevSnap = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setFormCfg(prevSnap.cfg);
    setActiveCfg(prevSnap.cfg);
    setOverrides(prevSnap.ov);
    setAiReply(null);
  };

  const handleAskAiAdjustment = async () => {
    const trimmed = aiRequest.trim();
    if (!trimmed || isAskingAi) return;

    setIsAskingAi(true);
    setAiReply({ text: 'Analisando o pedido com a IA...' });

    try {
      const res = await fetch('/api/schedule/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          config: activeCfg,
          employees: activeEmployees.map((e, i) => ({
            idx: i,
            nome: e.n,
            cargo: e.c,
            ajustes: overrides[i] || null,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Não consegui aplicar o ajuste agora.');
      }

      pushHistory(activeCfg, overrides);

      // Apply config patch
      const nextCfg: ScheduleConfig = { ...activeCfg };
      const c = data.config || {};
      const timeRe = /^\d\d:\d\d$/;
      if (timeRe.test(c.open || '')) nextCfg.open = c.open;
      if (timeRe.test(c.close || '')) nextCfg.close = c.close;
      if (timeRe.test(c.satOpen || '')) nextCfg.satOpen = c.satOpen;
      if (timeRe.test(c.satClose || '')) nextCfg.satClose = c.satClose;
      if (Number.isInteger(c.min) && c.min > 0) nextCfg.min = c.min;
      if (typeof c.sat === 'boolean') nextCfg.sat = c.sat;
      if (typeof c.hours === 'number' && c.hours >= 20 && c.hours <= 44) {
        nextCfg.hours = c.hours;
      }
      if (c.model === '6x1' || c.model === '5x2') {
        nextCfg.model = c.model;
      }

      // Apply employee overrides patch
      const nextOv: ScheduleOverrides = JSON.parse(JSON.stringify(overrides));
      Object.entries(data.employees || {}).forEach(([k, v]: [string, any]) => {
        const idx = Number(k);
        if (!activeEmployees[idx] || !v || typeof v !== 'object') return;
        const p = nextOv[idx] || {};
        if (v.shift === 'A' || v.shift === 'B') p.shift = v.shift;
        if (Array.isArray(v.offDates)) {
          const validOff = v.offDates.filter((x: string) => ISO_REGEX.test(x));
          p.offDates = [...new Set([...(p.offDates || []), ...validOff])];
          p.workDates = (p.workDates || []).filter(
            (x) => !validOff.includes(x)
          );
        }
        if (Array.isArray(v.workDates)) {
          const validWork = v.workDates.filter((x: string) => ISO_REGEX.test(x));
          p.workDates = [...new Set([...(p.workDates || []), ...validWork])];
          p.offDates = (p.offDates || []).filter(
            (x) => !validWork.includes(x)
          );
        }
        if (Array.isArray(v.vacation)) {
          const validVac = v.vacation.filter(
            (vac: any) =>
              vac && ISO_REGEX.test(vac.from) && ISO_REGEX.test(vac.to)
          );
          p.vacation = [...(p.vacation || []), ...validVac];
        }
        nextOv[idx] = p;
      });

      setFormCfg(nextCfg);
      setActiveCfg(nextCfg);
      setOverrides(nextOv);
      setAiReply({ text: data.reply || 'Ajuste aplicado.' });
    } catch (err: any) {
      setAiReply({
        text:
          err?.message ||
          'Não consegui aplicar o ajuste agora. Tente reformular o pedido.',
        isError: true,
      });
    } finally {
      setIsAskingAi(false);
    }
  };

  const handleDownloadPdf = async () => {
    try {
      setIsGeneratingPdf(true);
      setPdfMessage('Gerando PDF...');
      await downloadSchedulePdf({
        company: companyInfo,
        cfg: activeCfg,
        built,
      });
      setPdfMessage('PDF gerado.');
    } catch (err) {
      console.error('Erro ao gerar PDF da escala:', err);
      setPdfMessage('Não consegui gerar o PDF agora.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handlePrintSchedule = async () => {
    try {
      setIsPrinting(true);
      const weeksHtml = built.weeks
        .map((wk) => {
          const headCells = wk.dates
            .map((d, k) => `<th>${DAYS_SHORT[k]}<br/><small>${brDate(d)}</small></th>`)
            .join('');
          const rowsHtml = wk.rows
            .map((r) => {
              const cellsHtml = r.cells
                .map((cell) => {
                  if (cell.t === 'w') {
                    const bg =
                      cell.sh === 'A'
                        ? '#e0f2f1'
                        : cell.sh === 'B'
                        ? '#fef3c7'
                        : '#e2e8f0';
                    return `<td style="background:${bg};text-align:center;">
                      <strong>${escapeHtml(cell.a || '')}–${escapeHtml(cell.b || '')}</strong><br/>
                      <span style="font-size:8px;color:#475569;">${
                        cell.l ? `alm ${escapeHtml(cell.l)}` : 'sem intervalo'
                      }</span>
                    </td>`;
                  }
                  return `<td style="background:#eceff3;color:#475569;font-weight:700;text-align:center;">${escapeHtml(
                    cell.x || 'FOLGA'
                  )}</td>`;
                })
                .join('');
              const lowHours = r.mins < activeCfg.hours * 60;
              return `<tr>
                <td style="text-align:left;background:#f8fafc;">
                  <strong>${escapeHtml(r.e.n)}</strong><br/>
                  <span style="font-size:8px;color:#64748b;">${escapeHtml(r.e.c || '')}</span>
                </td>
                ${cellsHtml}
                <td style="text-align:center;font-weight:700;color:${
                  lowHours ? '#b45309' : '#0f172a'
                };">${escapeHtml(fmtHours(r.mins))}</td>
              </tr>`;
            })
            .join('');

          const covHtml = wk.cov
            .map(
              (c) =>
                `<td style="text-align:center;font-weight:700;color:${
                  c.low ? '#b91c1c' : '#64748b'
                };">${c.show ? c.n : '–'}${c.low ? ' ⚠' : ''}</td>`
            )
            .join('');

          return `<div style="margin-bottom:12px;break-inside:avoid;">
            <div style="font-weight:800;font-size:11px;color:#004d40;border-left:4px solid #00897b;padding-left:6px;margin-bottom:4px;">
              Semana de ${brDate(wk.dates[0])} a ${brDate(wk.dates[6])}
            </div>
            <table>
              <thead>
                <tr>
                  <th style="text-align:left;background:#004d40;color:#fff;">Funcionário</th>
                  ${headCells
                    .replace(/<th>/g, '<th style="background:#004d40;color:#fff;">')}
                  <th style="background:#004d40;color:#fff;">Horas<br/><small>limite ${String(
                    activeCfg.hours
                  ).replace('.', ',')}h</small></th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
                <tr>
                  <td style="font-weight:700;color:#64748b;">Presentes</td>
                  ${covHtml}
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>`;
        })
        .join('');

      const summaryChipsHtml = built.sum
        .map(
          (s) =>
            `<span style="display:inline-block;border:1px solid #cbd5e1;border-radius:999px;padding:3px 8px;margin:2px 4px 2px 0;font-size:9px;background:#f8fafc;">
              <strong>${escapeHtml(s.e.n.split(' ')[0])}:</strong> ${s.f} folga(s) Seg–Sáb, ${s.sb} sábado(s)
            </span>`
        )
        .join('');

      const bodyHtml = `<section class="report-page">
        <div class="report-header" style="border-bottom:3px solid #004d40;">
          <div>
            <div class="brand-row">
              <span class="brand-badge" style="background:#004d40;">CONTSUITE</span>
              <span class="brand-sub">Quadro de Horário e Escala de Revezamento</span>
            </div>
            <h1 class="report-title" style="color:#004d40;">${escapeHtml(companyInfo.n)}</h1>
            <p class="report-subtitle">${escapeHtml(companyInfo.d)}</p>
          </div>
          <div class="company-meta">
            <div class="company-name">Escala de Folgas</div>
            <div>${escapeHtml(scheduleSubtext)}</div>
          </div>
        </div>
        ${weeksHtml}
        <div style="margin-top:8px;">
          <div style="font-weight:800;font-size:10px;color:#004d40;margin-bottom:4px;">Resumo das folgas no mês</div>
          <div>${summaryChipsHtml}</div>
        </div>
        <div class="page-footer" style="margin-top:10px;">
          <span>Legenda: Verde-água = Manhã | Âmbar = Tarde | Cinza = Sábado/Folga. FOLGA* = Folga manual.</span>
          <span>ContSuite • Gerado em ${new Date().toLocaleDateString('pt-BR')}</span>
        </div>
      </section>`;

      await printCleanHtmlDocument({
        documentTitle: `Escala_de_Folgas_${activeCfg.month}`,
        orientation: 'landscape',
        bodyHtml,
      });
    } finally {
      setIsPrinting(false);
    }
  };

  return (
    <div className="w-full max-w-full space-y-4">
      {/* Header Banner in ContSuite Teal Palette */}
      <div className="bg-gradient-to-r from-[#004d40] via-[#00695c] to-[#00897b] text-white rounded-2xl p-5 sm:p-6 shadow-sm border border-[#00332c] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
            <CalendarDays className="w-6 h-6 text-[#a7ffeb]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
              Escala de Folgas & Revezamento
            </h1>
            <p className="text-xs sm:text-sm text-[#b2dfdb] mt-0.5 leading-relaxed">
              Importe a planilha, informe o horário e a carga semanal. Distribuímos as folgas dia a dia, sem deixar a empresa descoberta.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleUseActiveCompany}
          className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-bold transition flex items-center gap-2 cursor-pointer shrink-0 self-start md:self-auto"
          title="Aplicar nome e CNPJ da empresa selecionada no ContSuite"
        >
          <Building2 className="w-4 h-4 text-[#a7ffeb]" />
          <span>Usar empresa ativa</span>
        </button>
      </div>

      {/* CARD 1: Importar planilha de funcionários */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-3">
        <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2.5">
          <span className="w-6 h-6 rounded-full bg-[#00897b] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
            1
          </span>
          <span>Importar planilha de funcionários</span>
        </h2>

        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            handleLoadCsvFile(e.dataTransfer.files?.[0]);
          }}
          className={`border-2 border-dashed rounded-xl p-4 sm:p-5 text-center cursor-pointer transition ${
            isDragOver
              ? 'border-[#00897b] bg-teal-50/70 text-slate-900'
              : 'border-slate-300 hover:border-[#00897b] bg-slate-50/60 text-slate-600'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.txt"
            className="hidden"
            onChange={(e) => {
              handleLoadCsvFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <div className="flex flex-col items-center gap-1">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm">
              <Upload className="w-4 h-4 text-[#00897b]" />
              <span className="font-bold text-[#00796b]">Clique para enviar o CSV</span>
              <span>ou arraste o arquivo aqui</span>
            </div>
            <p className="text-[11px] text-slate-500">{fileMessage}</p>
          </div>
        </div>

        {/* Employee toggle chips */}
        <div className="flex flex-wrap gap-2">
          {employees.map((emp, idx) => (
            <label
              key={`${emp.n}-${idx}`}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs cursor-pointer transition select-none ${
                emp.on
                  ? 'bg-teal-50/60 border-teal-200 text-slate-800'
                  : 'bg-slate-100 border-slate-200 text-slate-500 opacity-65'
              }`}
            >
              <input
                type="checkbox"
                checked={emp.on}
                onChange={(e) => handleToggleEmployee(idx, e.target.checked)}
                className="rounded border-slate-300 text-[#00897b] focus:ring-[#00897b] cursor-pointer"
              />
              <span className="leading-tight">
                <strong className="font-semibold block text-slate-900">{emp.n}</strong>
                <span className="text-[10px] text-slate-500 block">
                  {emp.c || ''}
                  {emp.t !== 'Empregado' ? ` · ${emp.t}` : ''}
                </span>
              </span>
            </label>
          ))}
        </div>
      </section>

      {/* CARD 2: Parâmetros da empresa */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-3">
        <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2.5">
          <span className="w-6 h-6 rounded-full bg-[#00897b] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
            2
          </span>
          <span>Parâmetros da empresa</span>
        </h2>

        <div className="flex flex-wrap gap-3 items-end text-xs">
          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Seg a Sex: abre</span>
            <input
              type="time"
              value={formCfg.open}
              onChange={(e) => setFormCfg((p) => ({ ...p, open: e.target.value }))}
              className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#00897b]"
            />
          </label>

          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Seg a Sex: fecha</span>
            <input
              type="time"
              value={formCfg.close}
              onChange={(e) => setFormCfg((p) => ({ ...p, close: e.target.value }))}
              className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#00897b]"
            />
          </label>

          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Sábado: abre</span>
            <input
              type="time"
              value={formCfg.satOpen}
              onChange={(e) => setFormCfg((p) => ({ ...p, satOpen: e.target.value }))}
              className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#00897b]"
            />
          </label>

          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Sábado: fecha</span>
            <input
              type="time"
              value={formCfg.satClose}
              onChange={(e) => setFormCfg((p) => ({ ...p, satClose: e.target.value }))}
              className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#00897b]"
            />
          </label>

          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Horas semanais por pessoa</span>
            <input
              type="number"
              min={20}
              max={44}
              step={0.5}
              value={formCfg.hours}
              onChange={(e) =>
                setFormCfg((p) => ({ ...p, hours: Number(e.target.value) }))
              }
              className="w-28 bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-[#00897b]"
            />
          </label>

          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Modelo de escala</span>
            <select
              value={formCfg.model}
              onChange={(e) =>
                setFormCfg((p) => ({
                  ...p,
                  model: e.target.value === '5x2' ? '5x2' : '6x1',
                }))
              }
              className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#00897b] cursor-pointer"
            >
              <option value="6x1">6x1 (folga no domingo, sábado em rodízio)</option>
              <option value="5x2">5x2 (duas folgas por semana)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Mês</span>
            <input
              type="month"
              value={formCfg.month}
              onChange={(e) => setFormCfg((p) => ({ ...p, month: e.target.value }))}
              className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-[#00897b] cursor-pointer"
            />
          </label>

          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Turnos</span>
            <select
              value={formCfg.rot ? '1' : '0'}
              onChange={(e) =>
                setFormCfg((p) => ({ ...p, rot: e.target.value === '1' }))
              }
              className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#00897b] cursor-pointer"
            >
              <option value="0">Fixos (manhã ou tarde)</option>
              <option value="1">Alternar a cada semana</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Feriados / dias fechados</span>
            <input
              type="text"
              value={formCfg.closed}
              placeholder="dd/mm, dd/mm"
              onChange={(e) => setFormCfg((p) => ({ ...p, closed: e.target.value }))}
              className="w-36 bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#00897b]"
            />
          </label>

          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Intervalo (min)</span>
            <input
              type="number"
              min={15}
              max={120}
              step={15}
              value={formCfg.lunch}
              onChange={(e) =>
                setFormCfg((p) => ({ ...p, lunch: Number(e.target.value) }))
              }
              className="w-24 bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-[#00897b]"
            />
          </label>

          <label className="flex flex-col gap-1 font-semibold text-slate-600">
            <span>Mínimo de pessoas por dia</span>
            <input
              type="number"
              min={1}
              max={20}
              value={formCfg.min}
              onChange={(e) =>
                setFormCfg((p) => ({ ...p, min: Number(e.target.value) }))
              }
              className="w-24 bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-[#00897b]"
            />
          </label>

          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 font-semibold text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={formCfg.sat}
              onChange={(e) => setFormCfg((p) => ({ ...p, sat: e.target.checked }))}
              className="rounded border-slate-300 text-[#00897b] focus:ring-[#00897b] cursor-pointer"
            />
            <span>Abre aos sábados</span>
          </label>

          <button
            type="button"
            onClick={handleGenerateSchedule}
            className="px-4 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white font-bold text-xs transition cursor-pointer shadow-2xs"
          >
            Gerar escala
          </button>
        </div>

        <p className="text-[11px] text-slate-500">
          A carga semanal e o modelo de escala dependem da lei e da convenção coletiva em vigor. Confirme com o seu contador antes de adotar.
        </p>
      </section>

      {/* CARD 3: Ajustar as folgas */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-2.5">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-[#00897b] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
              3
            </span>
            <span>Ajustar as folgas</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 ml-8.5">
            Peça por texto à IA ou clique direto em uma célula do quadro para alternar folga e trabalho.
          </p>
        </div>

        <textarea
          rows={2}
          value={aiRequest}
          onChange={(e) => setAiRequest(e.target.value)}
          placeholder="Ex.: A Maria só pode trabalhar de manhã. O Diego precisa de folga no dia 9. A Flaviana está de férias de 14 a 20 de dezembro."
          className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00897b] resize-y"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAskAiAdjustment}
            disabled={isAskingAi || !aiRequest.trim()}
            className="px-4 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] disabled:opacity-50 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            {isAskingAi ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-[#a7ffeb]" />
            )}
            <span>{isAskingAi ? 'Pensando…' : 'Pedir ajuste'}</span>
          </button>

          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length === 0}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>Desfazer último ajuste</span>
          </button>

          {Object.keys(overrides).length > 0 && (
            <button
              type="button"
              onClick={resetOverridesAndHistory}
              className="px-3 py-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 text-xs font-semibold transition flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Limpar ajustes manuais</span>
            </button>
          )}
        </div>

        {aiReply && (
          <div
            className={`p-3 rounded-xl text-xs font-medium border ${
              aiReply.isError
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-teal-50/80 border-teal-200 text-[#004d40]'
            }`}
          >
            {aiReply.text}
          </div>
        )}
      </section>

      {/* CARD 4: Quadro de horário e escala de revezamento */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b-[3px] border-[#00897b]">
          <div>
            <h3 className="text-lg font-extrabold text-slate-900 tracking-tight">
              {companyInfo.n}
            </h3>
            <p className="text-xs text-slate-500">{companyInfo.d}</p>
          </div>
          <div className="sm:text-right">
            <strong className="text-xs sm:text-sm font-extrabold text-[#004d40] block">
              Quadro de horário e escala de revezamento
            </strong>
            <span className="text-[11px] text-slate-500">{scheduleSubtext}</span>
          </div>
        </div>

        {/* Weekly Tables */}
        {activeEmployees.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 italic">
            Selecione ao menos um funcionário na etapa 1.
          </div>
        ) : (
          <div className="space-y-5">
            {built.weeks.map((wk, wIdx) => (
              <div key={wIdx} className="space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-slate-900">
                  <span className="w-1.5 h-4 rounded-full bg-[#00bfa5]" />
                  <span>
                    Semana de {brDate(wk.dates[0])} a {brDate(wk.dates[6])}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] border-separate border-spacing-1 text-xs">
                    <thead>
                      <tr>
                        <th className="py-2 px-2 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Funcionário
                        </th>
                        {wk.dates.map((d, k) => (
                          <th
                            key={d}
                            className="py-2 px-1.5 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500"
                          >
                            <div>{DAYS_SHORT[k]}</div>
                            <small className="font-normal normal-case tracking-normal text-slate-400">
                              {brDate(d)}
                            </small>
                          </th>
                        ))}
                        <th className="py-2 px-2 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <div>Horas</div>
                          <small className="font-normal normal-case tracking-normal text-slate-400">
                            limite {String(activeCfg.hours).replace('.', ',')}h
                          </small>
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {wk.rows.map((r, rIdx) => (
                        <tr key={`${r.e.n}-${rIdx}`}>
                          <td className="py-1.5 px-2.5 rounded-lg bg-slate-100/80 text-left font-semibold text-slate-900 whitespace-nowrap">
                            <div>{r.e.n}</div>
                            {r.e.c && (
                              <small className="block font-normal text-[10px] text-slate-500">
                                {r.e.c}
                              </small>
                            )}
                          </td>

                          {r.cells.map((cell, cIdx) => {
                            const canToggle = Boolean(cell.tog && cell.d && cell.i !== undefined);
                            if (cell.t === 'w') {
                              const shiftClass =
                                cell.sh === 'A'
                                  ? 'bg-[#e0f2f1] text-[#004d40] border border-[#b2dfdb]'
                                  : cell.sh === 'B'
                                  ? 'bg-amber-50 text-amber-950 border border-amber-200/80'
                                  : 'bg-slate-100 text-slate-800 border border-slate-200';
                              return (
                                <td
                                  key={cIdx}
                                  onClick={() =>
                                    canToggle &&
                                    handleCellToggle(cell.i!, cell.d!, true)
                                  }
                                  title={
                                    canToggle
                                      ? 'Clique para alternar folga e trabalho'
                                      : undefined
                                  }
                                  className={`py-1.5 px-1.5 rounded-lg text-center transition ${shiftClass} ${
                                    canToggle
                                      ? 'cursor-pointer hover:ring-2 hover:ring-[#00897b]'
                                      : ''
                                  }`}
                                >
                                  <strong className="block text-[11px] font-bold">
                                    {cell.a}–{cell.b}
                                  </strong>
                                  <small className="block text-[10px] opacity-80">
                                    {cell.l ? `alm ${cell.l}` : 'sem intervalo'}
                                  </small>
                                </td>
                              );
                            }

                            return (
                              <td
                                key={cIdx}
                                onClick={() =>
                                  canToggle &&
                                  handleCellToggle(cell.i!, cell.d!, false)
                                }
                                title={
                                  canToggle
                                    ? 'Clique para alternar folga e trabalho'
                                    : undefined
                                }
                                className={`py-1.5 px-1.5 rounded-lg text-center bg-slate-200/75 text-slate-600 font-semibold text-[11px] transition ${
                                  canToggle
                                    ? 'cursor-pointer hover:ring-2 hover:ring-[#00897b]'
                                    : ''
                                }`}
                              >
                                {cell.x}
                              </td>
                            );
                          })}

                          <td
                            className={`py-1.5 px-2 text-center font-mono text-xs ${
                              r.mins < activeCfg.hours * 60
                                ? 'text-amber-700 font-bold'
                                : 'text-slate-600 font-semibold'
                            }`}
                          >
                            {fmtHours(r.mins)}
                          </td>
                        </tr>
                      ))}

                      {/* Coverage Row */}
                      <tr>
                        <td className="py-1.5 px-2.5 text-left text-[11px] font-bold text-slate-500">
                          Presentes
                        </td>
                        {wk.cov.map((c, idx) => (
                          <td
                            key={idx}
                            className={`py-1.5 px-1 text-center text-[11px] font-bold ${
                              c.low ? 'text-amber-700' : 'text-slate-500'
                            }`}
                          >
                            {c.show ? `${c.n}${c.low ? ' ⚠' : ''}` : '–'}
                          </td>
                        ))}
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Warnings */}
        {built.warns.length > 0 && (
          <div className="space-y-1 pt-1">
            {built.warns.map((w, idx) => (
              <div
                key={idx}
                className="flex items-start gap-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg px-3 py-1.5"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>Atenção: {w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Monthly Summary */}
        <div className="pt-2 space-y-2">
          <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-slate-900">
            <span className="w-1.5 h-4 rounded-full bg-[#00bfa5]" />
            <span>Resumo das folgas no mês</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {built.sum.map((s, idx) => (
              <span
                key={`${s.e.n}-${idx}`}
                className="inline-flex items-center px-3 py-1.5 rounded-full border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700"
              >
                <strong className="text-slate-900 mr-1">
                  {s.e.n.split(' ')[0]}:
                </strong>
                {s.f} folga(s) Seg–Sáb, {s.sb} sábado(s)
              </span>
            ))}
          </div>
        </div>

        {/* Legend & Footnote */}
        <div className="pt-2 space-y-2 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-[#b2dfdb] border border-[#00897b]/40 inline-block" />
              Turno da manhã
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-amber-200 border border-amber-400/50 inline-block" />
              Turno da tarde
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-slate-200 border border-slate-300 inline-block" />
              Folga
            </span>
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Horários de entrada e saída, com intervalo de {activeCfg.lunch} min. FOLGA* = folga definida manualmente. O total semanal nunca passa do limite informado (semanas com feriado ou férias podem ficar abaixo). Sábado reduzido: as horas do sábado são descontadas da jornada dos outros dias. Jornada diária acima de 8h exige acordo de compensação.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isGeneratingPdf || activeEmployees.length === 0}
            className="px-4 py-2 rounded-xl bg-[#004d40] hover:bg-[#00332c] disabled:opacity-50 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            {isGeneratingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5 text-[#a7ffeb]" />
            )}
            <span>Baixar relatório em PDF</span>
          </button>

          <button
            type="button"
            onClick={handlePrintSchedule}
            disabled={isPrinting || activeEmployees.length === 0}
            className="px-3.5 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] disabled:opacity-50 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{isPrinting ? 'Preparando...' : 'Imprimir'}</span>
          </button>

          {pdfMessage && (
            <span className="text-xs text-slate-600 font-medium">{pdfMessage}</span>
          )}
        </div>
      </section>
    </div>
  );
};
