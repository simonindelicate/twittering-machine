// The bird's composer. Holds the API key so it never appears in the page.
// Set these in Netlify → Site configuration → Environment variables:
//   PROVIDER        openai (default) or anthropic
//   OPENAI_API_KEY  (when PROVIDER is openai)
//   OPENAI_MODEL    default gpt-6-luna
//   ANTHROPIC_API_KEY, ANTHROPIC_MODEL  (when PROVIDER is anthropic)
// The page sends { system, user, effort? }; this returns { text }. effort is OpenAI's reasoning effort.

export default async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  const body = await req.text();
  if (body.length > 80000) return new Response('request too large', { status: 413 });
  let system, user, effort;
  try { ({ system, user, effort } = JSON.parse(body)); } catch { return new Response('bad JSON', { status: 400 }); }
  // only arrangement requests for the bird, nothing else, can be sent through this key
  if (typeof system !== 'string' || typeof user !== 'string' || !system.startsWith('You are the composing mind of a mechanical songbird'))
    return new Response('not a composer request', { status: 400 });

  const provider = (process.env.PROVIDER || 'openai').toLowerCase();
  try {
    let text;
    if (provider === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 3000, system, messages: [{ role: 'user', content: user }] })
      });
      if (!r.ok) return new Response('anthropic ' + r.status + ': ' + (await r.text()).slice(0, 400), { status: 502 });
      const j = await r.json();
      text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    } else {
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
        body: JSON.stringify({ model: process.env.OPENAI_MODEL || 'gpt-6-luna', max_completion_tokens: 16000, response_format: { type: 'json_object' },
          ...(['none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(effort) ? { reasoning_effort: effort } : {}),
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
      });
      if (!r.ok) return new Response('openai ' + r.status + ': ' + (await r.text()).slice(0, 400), { status: 502 });
      const j = await r.json();
      text = j.choices?.[0]?.message?.content || '';
    }
    return Response.json({ text });
  } catch (e) {
    return new Response('composer error: ' + e.message, { status: 502 });
  }
};

export const config = { path: '/api/compose' };
