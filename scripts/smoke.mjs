const base = process.env.BASE_URL ?? "http://localhost:3000";

for (const path of ["/", "/api/health"]) {
  try {
    const url = new URL(path, base);
    const response = await fetch(url);
    if (!response.ok) {
      console.error(`FAIL ${url.toString()} -> ${response.status}`);
      process.exitCode = 1;
    } else {
      console.log(`OK   ${url.toString()} -> ${response.status}`);
    }
  } catch (error) {
    console.error(`FAIL ${path}:`, error);
    process.exitCode = 1;
  }
}
