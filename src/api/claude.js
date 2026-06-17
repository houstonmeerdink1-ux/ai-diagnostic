const API_KEY = import.meta.env.VITE_ANTHROPIC_API_KEY;
const FAST_MODEL = 'claude-sonnet-4-6';
const SMART_MODEL = 'claude-opus-4-8';
const BASE_URL = '/api/anthropic/v1/messages';

function stripFences(text) {
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
}

export async function claudeJSON({ system, user, maxTokens = 1024, smart = false }) {
  if (!API_KEY) throw new Error('VITE_ANTHROPIC_API_KEY is not set');

  const res = await fetch(BASE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: smart ? SMART_MODEL : FAST_MODEL,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Claude API ${res.status}: ${err}`);
  }

  const data = await res.json();
  const text = data.content?.find(b => b.type === 'text')?.text ?? '';
  const cleaned = stripFences(text);

  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error(`JSON parse failed: ${cleaned.slice(0, 300)}`);
  }
}

export async function testConnection() {
  return claudeJSON({
    system: 'Respond with valid JSON only. No preamble, no code fences.',
    user: 'Return {"ok": true}',
    maxTokens: 64,
  });
}
