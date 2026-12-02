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
    model: '6x1' | '5x2';
    lunch: number;
    min: number;
    sat: boolean;
    satOpen: string;
    satClose: string;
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
    hours?: number;
    model?: '6x1' | '5x2';
  };
  employees?: Record<
    string,
    {
      shift?: 'A' | 'B';
      offDates?: string[];
      workDates?: string[];
      vacation?: { from: string; to: string }[];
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
    `Você organiza as folgas de uma loja (domingo fechado). Responda SOMENTE com JSON válido, sem texto extra ou markdown: ` +
    `{"reply":"explicação curta em português","config":{"open":"HH:MM","close":"HH:MM","min":número,"sat":boolean,"satOpen":"HH:MM","satClose":"HH:MM","hours":horas semanais,"model":"6x1|5x2"},"employees":{"<idx>":{"shift":"A|B","offDates":["AAAA-MM-DD"],"workDates":["AAAA-MM-DD"],"vacation":[{"from":"AAAA-MM-DD","to":"AAAA-MM-DD"}]}}}. ` +
    `Turno A = manhã (entrada na abertura). Turno B = tarde (saída no fechamento). ` +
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
