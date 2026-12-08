import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createExpressApp } from "../server";

async function withServer(
  options: Parameters<typeof createExpressApp>[0],
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = createExpressApp(options);
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test("Server: emits security headers, CSP, health, favicon, and JSON 404", async () => {
  await withServer({ isProduction: true }, async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("x-powered-by"), null);
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(
      healthRes.headers.get("referrer-policy"),
      "strict-origin-when-cross-origin"
    );
    assert.equal(
      healthRes.headers.get("permissions-policy"),
      "camera=(), microphone=(), geolocation=()"
    );
    const csp = healthRes.headers.get("content-security-policy") ?? "";
    assert.ok(csp.includes("default-src 'self'"));
    assert.ok(csp.includes("script-src 'self'"));
    assert.ok(!csp.includes("'unsafe-eval'"));
    assert.ok(csp.includes("object-src 'none'"));

    const healthJson = (await healthRes.json()) as { status: string };
    assert.equal(healthJson.status, "ok");

    const favRes = await fetch(`${baseUrl}/favicon.ico`);
    assert.equal(favRes.status, 200);
    assert.ok((favRes.headers.get("content-type") ?? "").includes("image/svg+xml"));

    const missingApiRes = await fetch(`${baseUrl}/api/non-existent-route`);
    assert.equal(missingApiRes.status, 404);
    const missingJson = (await missingApiRes.json()) as { ok: boolean };
    assert.equal(missingJson.ok, false);
  });
});

test("Server: validates /api/copilot payload & malformed JSON safely", async () => {
  await withServer({ isProduction: true }, async (baseUrl) => {
    const emptyRes = await fetch(`${baseUrl}/api/copilot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "   " }),
    });
    assert.equal(emptyRes.status, 400);

    const tooLongRes = await fetch(`${baseUrl}/api/copilot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "a".repeat(1201) }),
    });
    assert.equal(tooLongRes.status, 400);

    const badContextRes = await fetch(`${baseUrl}/api/copilot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Summary?", contextSnapshot: 12345 }),
    });
    assert.equal(badContextRes.status, 400);

    const malformedRes = await fetch(`${baseUrl}/api/copilot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    assert.equal(malformedRes.status, 400);
    const malformedJson = (await malformedRes.json()) as { error: string };
    assert.ok(malformedJson.error.includes("Malformed JSON"));
  });
});

test("Server: enforces sliding-window rate limiting on /api/copilot", async () => {
  await withServer(
    {
      isProduction: true,
      rateLimiter: { windowMs: 60_000, maxRequests: 2 },
    },
    async (baseUrl) => {
      const makeReq = () =>
        fetch(`${baseUrl}/api/copilot`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: "" }),
        });

      const first = await makeReq();
      assert.equal(first.status, 400);
      assert.equal(first.headers.get("x-ratelimit-limit"), "2");
      assert.equal(first.headers.get("x-ratelimit-remaining"), "1");

      const second = await makeReq();
      assert.equal(second.status, 400);
      assert.equal(second.headers.get("x-ratelimit-remaining"), "0");

      const third = await makeReq();
      assert.equal(third.status, 429);
      assert.ok(Number(third.headers.get("retry-after")) >= 1);
      const body = (await third.json()) as { ok: boolean; fallbackAvailable: boolean };
      assert.equal(body.ok, false);
      assert.equal(body.fallbackAvailable, true);
    }
  );
});
