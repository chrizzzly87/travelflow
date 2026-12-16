const cliBaseUrl = process.argv.slice(2).find((argument) => argument !== '--');
const baseUrl = String(cliBaseUrl || process.env.TRAVELFLOW_RUNTIME_BASE_URL || '').trim().replace(/\/+$/, '');

if (!/^https?:\/\//i.test(baseUrl)) {
  console.error('Usage: pnpm ai-runtime:smoke -- https://your-deploy.example');
  process.exit(1);
}

const probes = [
  {
    path: '/api/internal/ai/generation-enqueue',
    expectedStatus: 401,
    expectedCode: 'AUTH_TOKEN_MISSING',
  },
  {
    path: '/api/ai/personalize-journey',
    expectedStatus: 400,
    expectedCode: 'PERSONALIZATION_REQUEST_INVALID',
  },
  {
    path: '/api/ai/generate',
    expectedStatus: 400,
    expectedCode: 'PROMPT_REQUIRED',
  },
  {
    path: '/.netlify/functions/ai-generate-worker-background',
    expectedStatus: 202,
  },
];

let failed = false;
for (const probe of probes) {
  const response = await fetch(`${baseUrl}${probe.path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  const statusMatches = response.status === probe.expectedStatus;
  const codeMatches = !probe.expectedCode || payload?.code === probe.expectedCode;
  const ok = statusMatches && codeMatches;
  failed ||= !ok;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${probe.path} (${response.status}${payload?.code ? ` ${payload.code}` : ''})`);
}

if (failed) process.exit(1);
