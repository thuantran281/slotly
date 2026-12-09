const base = process.env.BASE_URL ?? 'http://localhost:3000';

async function check(path, validate = () => null) {
  const url = new URL(path, base);
  try {
    const response = await fetch(url);
    if (!response.ok) {
      console.error(`FAIL ${url.toString()} -> ${response.status}`);
      process.exitCode = 1;
      return;
    }

    const contentType = response.headers.get('content-type') ?? '';
    const body = contentType.includes('application/json')
      ? await response.json()
      : await response.text();
    const problem = validate(body);
    if (problem) {
      console.error(`FAIL ${url.toString()} -> ${problem}`);
      process.exitCode = 1;
      return;
    }

    console.log(`OK   ${url.toString()} -> ${response.status}`);
  } catch (error) {
    console.error(`FAIL ${path}:`, error);
    process.exitCode = 1;
  }
}

await check('/');
await check('/api/health', (body) =>
  body?.ok === true ? null : 'unexpected health payload',
);
await check('/api/public/fade-and-co/services', (body) =>
  Array.isArray(body?.services) && body.services.length > 0
    ? null
    : 'no services returned',
);
await check('/book/fade-and-co');
