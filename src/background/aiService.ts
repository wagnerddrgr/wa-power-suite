import type { AiAssistAction, AiConfig } from '@shared/types';

export interface AiAssistInput {
  action: AiAssistAction;
  draftText?: string;
  customPrompt?: string;
  recentMessages?: Array<{ fromMe: boolean; senderName: string; body: string }>;
}

const ACTION_INSTRUCTIONS: Record<AiAssistAction, string> = {
  reply: 'Sugira uma resposta pronta, natural e objetiva para a última mensagem recebida.',
  improve: 'Melhore a clareza, fluidez e impacto do rascunho abaixo mantendo o sentido.',
  formal: 'Reescreva o rascunho em tom profissional e formal, adequado para atendimento corporativo.',
  casual: 'Reescreva o rascunho em tom leve, amigável e natural para WhatsApp.',
  shorten: 'Encurte o rascunho mantendo a informação essencial de forma direta.',
  fix_grammar: 'Corrija ortografia, gramática e pontuação do rascunho sem alterar o estilo.',
  summarize: 'Resuma os principais pontos da conversa recente em tópicos curtos.',
  custom: 'Siga exatamente a instrução personalizada do usuário.'
};

function buildPrompt(input: AiAssistInput): string {
  const parts: string[] = [ACTION_INSTRUCTIONS[input.action] || ACTION_INSTRUCTIONS.reply];
  if (input.recentMessages?.length) {
    const transcript = input.recentMessages
      .slice(-15)
      .map((m) => `${m.fromMe ? 'Eu' : m.senderName || 'Contato'}: ${m.body}`)
      .join('\n');
    parts.push(`Contexto recente da conversa:\n${transcript}`);
  }
  if (input.draftText?.trim()) {
    parts.push(`Rascunho atual:\n${input.draftText.trim()}`);
  }
  if (input.customPrompt?.trim()) {
    parts.push(`Instrução do usuário:\n${input.customPrompt.trim()}`);
  }
  parts.push('Responda apenas com o texto final pronto para enviar/usar, sem explicações extras ou aspas.');
  return parts.join('\n\n');
}

async function callGeminiText(config: AiConfig, systemPrompt: string, userPrompt: string): Promise<string> {
  const key = config.geminiApiKey.trim();
  if (!key) {
    throw new Error('Configure sua API Key do Google Gemini em Botões & IA.');
  }
  const model = config.geminiModel.trim() || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.5 }
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Erro Gemini (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
  if (!text) throw new Error('Gemini retornou resposta vazia.');
  return text;
}

async function callOpenAiText(config: AiConfig, systemPrompt: string, userPrompt: string): Promise<string> {
  const key = config.openaiApiKey.trim();
  if (!key) {
    throw new Error('Configure sua API Key da OpenAI em Botões & IA.');
  }
  const model = config.openaiModel.trim() || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.5,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Erro OpenAI (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('OpenAI retornou resposta vazia.');
  return text;
}

export async function runAiAssistant(config: AiConfig, input: AiAssistInput): Promise<string> {
  const systemPrompt =
    config.customSystemPrompt?.trim() ||
    'Você é um assistente de respostas para WhatsApp. Seja natural, claro e objetivo.';
  const userPrompt = buildPrompt(input);

  if (config.provider === 'openai') {
    return callOpenAiText(config, systemPrompt, userPrompt);
  }
  return callGeminiText(config, systemPrompt, userPrompt);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function transcribeAudio(
  config: AiConfig,
  input: { base64Data: string; mimeType: string }
): Promise<{ text: string; provider: string }> {
  const cleanBase64 = input.base64Data.includes(',')
    ? input.base64Data.split(',')[1]
    : input.base64Data;
  const mime = (input.mimeType || 'audio/ogg').split(';')[0].trim();

  if (config.provider === 'openai') {
    const key = config.openaiApiKey.trim();
    if (!key) {
      throw new Error('Configure sua API Key da OpenAI para transcrever com Whisper.');
    }
    const bytes = base64ToUint8Array(cleanBase64);
    const ext = mime.includes('mpeg') ? 'mp3' : mime.includes('mp4') ? 'm4a' : mime.includes('wav') ? 'wav' : 'ogg';
    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: mime
    });
    const form = new FormData();
    form.append('file', blob, `audio.${ext}`);
    form.append('model', config.openaiWhisperModel.trim() || 'whisper-1');

    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Erro Whisper (${res.status}): ${errText.slice(0, 200)}`);
    }
    const data = (await res.json()) as { text?: string };
    return {
      text: (data.text || '').trim() || '[Áudio sem fala detectada]',
      provider: 'openai-whisper'
    };
  }

  // Gemini native audio transcription
  const key = config.geminiApiKey.trim();
  if (!key) {
    throw new Error('Configure sua API Key do Gemini para transcrever áudios.');
  }
  const model = config.geminiModel.trim() || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: 'Transcreva fielmente este áudio no idioma falado, mantendo pontuação natural. Retorne apenas a transcrição, sem comentários.'
            },
            {
              inlineData: {
                mimeType: mime,
                data: cleanBase64
              }
            }
          ]
        }
      ],
      generationConfig: { temperature: 0.1 }
    })
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Erro Gemini Áudio (${res.status}): ${errText.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
  return {
    text: text || '[Áudio sem fala detectada]',
    provider: `gemini:${model}`
  };
}

export async function translateText(
  config: AiConfig,
  input: { text: string; targetLang?: string }
): Promise<{ text: string; engine: string }> {
  const source = input.text.trim();
  if (!source) return { text: '', engine: config.translationEngine };
  const targetLang = input.targetLang || config.translationTargetLang || 'pt-BR';

  if (config.translationEngine === 'ai') {
    const systemPrompt = `Você é um tradutor profissional. Traduza o texto recebido para o idioma "${targetLang}". Retorne apenas a tradução fiel, sem explicações.`;
    const translated =
      config.provider === 'openai'
        ? await callOpenAiText(config, systemPrompt, source)
        : await callGeminiText(config, systemPrompt, source);
    return { text: translated, engine: `ai:${config.provider}` };
  }

  // Free Google Translate endpoint
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
    targetLang
  )}&dt=t&q=${encodeURIComponent(source)}`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Falha no Google Translate (${res.status}).`);
  }
  const data = (await res.json()) as unknown[];
  const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[]) : [];
  const translated = segments
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('')
    .trim();

  if (!translated) {
    throw new Error('Não foi possível traduzir o texto.');
  }
  return { text: translated, engine: 'google_free' };
}
