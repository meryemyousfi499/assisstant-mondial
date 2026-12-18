// Connecteur LLM multi-fournisseurs (sans dépendance). Choisi automatiquement selon le fichier .env
// Priorité : ANTHROPIC_API_KEY > GEMINI_API_KEY > OPENAI_API_KEY > OLLAMA_MODEL > moteur local
const env = process.env;

function provider() {
  if (env.ANTHROPIC_API_KEY) return { id: 'anthropic', label: 'Claude', model: env.ANTHROPIC_MODEL || 'claude-haiku-5-5' };
  if (env.GEMINI_API_KEY) return { id: 'gemini', label: 'Gemini', model: env.GEMINI_MODEL || 'gemini-2.5-flash' };
  if (env.OPENAI_API_KEY) return { id: 'openai', label: 'OpenAI', model: env.OPENAI_MODEL || 'gpt-4o-mini' };
  if (env.OLLAMA_MODEL) return { id: 'ollama', label: 'Ollama', model: env.OLLAMA_MODEL };
  return { id: 'local', label: 'Moteur local', model: 'règles + NLU' };
}

async function post(url, headers, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(+env.LLM_TIMEOUT_MS || 30000) });
  const text = await r.text();
  if (!r.ok) throw new Error(`LLM ${r.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

/** complete({ system, messages:[{role:'user'|'assistant', content}], json }) → string */
async function complete({ system, messages, json = false, maxTokens = 700 }) {
  const p = provider();
  if (p.id === 'local') throw new Error('no-llm');
  const sys = system + (json ? '\nRéponds UNIQUEMENT avec un objet JSON valide, sans texte autour ni balises markdown.' : '');

  if (p.id === 'anthropic') {
    const j = await post('https://api.anthropic.com/v1/messages',
      { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      { model: p.model, max_tokens: maxTokens, system: sys, messages });
    return j.content.map(c => c.text || '').join('');
  }
  if (p.id === 'gemini') {
    const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${p.model}:generateContent?key=${env.GEMINI_API_KEY}`, {},
      { systemInstruction: { parts: [{ text: sys }] },
        contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: { maxOutputTokens: maxTokens, temperature: .4, ...(json ? { responseMimeType: 'application/json' } : {}) } });
    return j.candidates?.[0]?.content?.parts?.map(x => x.text).join('') || '';
  }
  if (p.id === 'openai') {
    const base = env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
    const j = await post(`${base}/chat/completions`, { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
      { model: p.model, max_tokens: maxTokens, temperature: .4, messages: [{ role: 'system', content: sys }, ...messages], ...(json ? { response_format: { type: 'json_object' } } : {}) });
    return j.choices[0].message.content;
  }
  if (p.id === 'ollama') {
    const j = await post(`${env.OLLAMA_URL || 'http://localhost:11434'}/api/chat`, {},
      { model: p.model, stream: false, ...(json ? { format: 'json' } : {}), messages: [{ role: 'system', content: sys }, ...messages] });
    return j.message.content;
  }
}

function parseJSON(t) {
  const s = String(t).replace(/```json|```/g, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  return JSON.parse(s.slice(a, b + 1));
}

module.exports = { provider, complete, parseJSON };
