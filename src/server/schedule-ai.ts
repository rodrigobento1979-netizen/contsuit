import { GoogleGenAI, ThinkingLevel } from '@google/genai';

function getAiClient() {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY' || key.includes('MY_GEMINI')) {
    return null;
  }
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface ScheduleAdjustRequest {
  prompt: string;
  config: {
    open: string;
    close: string;
    hours: number;
    model: '6x1' | '5x2' | '12x36';
    lunch: number;
    min: number;
    sat: boolean;
    satOpen: string;
    satClose: string;
    sun?: boolean;
    sunOpen?: string;
    sunClose?: string;
    month: string;
    rot: boolean;
    closed: string;
  };
  employees: {
    idx: number;
    nome: string;
    cargo: string;
    ajustes: {
      shift?: 'A' | 'B';
      offDates?: string[];
      workDates?: string[];
      vacation?: { from: string; to: string }[];
      customTimes?: Record<string, { a: string; b: string }>;
    } | null;
  }[];
}

export interface ScheduleAdjustResponse {
  reply: string;
  config?: {
    open?: string;
    close?: string;
    min?: number;
    sat?: boolean;
    satOpen?: string;
    satClose?: string;
    sun?: boolean;
    sunOpen?: string;
    sunClose?: string;
    hours?: number;
    model?: '6x1' | '5x2' | '12x36';
  };
  employees?: Record<
    string,
    {
      shift?: 'A' | 'B';
      offDates?: string[];
      workDates?: string[];
      vacation?: { from: string; to: string }[];
      customTimes?: Record<string, { a: string; b: string }>;
    }
  >;
}

export async function adjustScheduleWithAI(
  payload: ScheduleAdjustRequest
): Promise<ScheduleAdjustResponse> {
  const ai = getAiClient();
  if (!ai) {
    throw new Error(
      'Chave de IA (GEMINI_API_KEY) não configurada no servidor. Verifique Settings > Secrets.'
    );
  }

  const ctx = {
    config: payload.config,
    employees: payload.employees,
  };

  const fullPrompt =
    `Você organiza as folgas de uma empresa (modelos 6x1, 5x2 ou 12x36, com abertura opcional aos sábados e domingos). Responda SOMENTE com JSON válido, sem texto extra ou markdown: ` +
    `{"reply":"explicação curta em português","config":{"open":"HH:MM","close":"HH:MM","min":número,"sat":boolean,"satOpen":"HH:MM","satClose":"HH:MM","sun":boolean,"sunOpen":"HH:MM","sunClose":"HH:MM","hours":horas semanais,"model":"6x1|5x2|12x36"},"employees":{"<idx>":{"shift":"A|B","offDates":["AAAA-MM-DD"],"workDates":["AAAA-MM-DD"],"customTimes":{"AAAA-MM-DD":{"a":"HH:MM","b":"HH:MM"}},"vacation":[{"from":"AAAA-MM-DD","to":"AAAA-MM-DD"}]}}}. ` +
    `Nos modelos 6x1 e 5x2: Turno A = manhã (entrada na abertura), Turno B = tarde (saída no fechamento); sat/sun controlam se abre aos sábados/domingos e respectivos horários. ` +
    `No modelo 12x36: Turno A = turma dos dias pares e Turno B = turma dos dias ímpares (12h de trabalho por 36h de descanso, inclusive fins de semana). ` +
    `Datas no mês ${payload.config.month} (se o usuário disser só o dia, use este mês). ` +
    `Inclua em config e employees apenas o que o pedido altera. ` +
    `Se o pedido for inviável ou ambíguo, deixe config e employees vazios ({}) e explique o motivo em reply. ` +
    `Estado atual: ${JSON.stringify(ctx)}\nPedido do cliente: ${payload.prompt}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: fullPrompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new Error('A IA não retornou resposta para o ajuste solicitado.');
  }

  const cleanJson = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const parsed = JSON.parse(cleanJson) as ScheduleAdjustResponse;
  return {
    reply: parsed?.reply || 'Ajuste aplicado.',
    config: parsed?.config || {},
    employees: parsed?.employees || {},
  };
}
