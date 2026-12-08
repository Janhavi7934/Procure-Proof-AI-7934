import express, { Express, NextFunction, Request, Response } from "express";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

interface CopilotRequestBody {
  question?: unknown;
  contextSnapshot?: unknown;
  focusLabel?: unknown;
}

export interface RateLimiterOptions {
  windowMs?: number;
  maxRequests?: number;
  now?: () => number;
}

function getConfiguredApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === "MY_GEMINI_API_KEY") {
    return null;
  }
  return key;
}

function sanitizeControlChars(input: string): string {
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

export function buildContentSecurityPolicy(productionMode: boolean): string {
  const scriptSrc = productionMode
    ? "'self'"
    : "'self' 'unsafe-inline' 'unsafe-eval'";
  const connectSrc = productionMode ? "'self'" : "'self' ws: wss:";

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    `connect-src ${connectSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

export function createCopilotRateLimiter(options: RateLimiterOptions = {}) {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests = options.maxRequests ?? 30;
  const now = options.now ?? (() => Date.now());
  const hitsByClient = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const currentTime = now();
    const clientKey =
      (req.ip || req.socket.remoteAddress || "unknown").slice(0, 64);

    // Periodically prune expired buckets to keep memory bounded
    if (hitsByClient.size > 1000) {
      for (const [key, timestamps] of hitsByClient.entries()) {
        const recent = timestamps.filter((t) => currentTime - t < windowMs);
        if (recent.length === 0) {
          hitsByClient.delete(key);
        } else {
          hitsByClient.set(key, recent);
        }
      }
    }

    const existing = hitsByClient.get(clientKey) ?? [];
    const activeWindow = existing.filter((t) => currentTime - t < windowMs);

    res.setHeader("X-RateLimit-Limit", String(maxRequests));

    if (activeWindow.length >= maxRequests) {
      const oldest = activeWindow[0] ?? currentTime;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((windowMs - (currentTime - oldest)) / 1000)
      );
      res.setHeader("X-RateLimit-Remaining", "0");
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        ok: false,
        fallbackAvailable: true,
        error: "Rate limit exceeded for AI Investigation Copilot. Please wait before retrying.",
      });
      return;
    }

    activeWindow.push(currentTime);
    hitsByClient.set(clientKey, activeWindow);
    res.setHeader(
      "X-RateLimit-Remaining",
      String(Math.max(0, maxRequests - activeWindow.length))
    );
    next();
  };
}

export function createExpressApp(options?: {
  isProduction?: boolean;
  rateLimiter?: RateLimiterOptions;
}): Express {
  const prod = options?.isProduction ?? isProduction;
  const app = express();
  app.disable("x-powered-by");

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()"
    );
    res.setHeader("Content-Security-Policy", buildContentSecurityPolicy(prod));
    next();
  });

  app.use(express.json({ limit: "256kb" }));

  // Handle malformed JSON payloads safely without leaking parser internals
  app.use(
    (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
      if (err instanceof SyntaxError && "body" in err) {
        res.status(400).json({
          ok: false,
          error: "Malformed JSON request payload.",
        });
        return;
      }
      if (
        err instanceof Error &&
        (err as { type?: string }).type === "entity.too.large"
      ) {
        res.status(413).json({
          ok: false,
          error: "Request payload exceeds the 256 KB limit.",
        });
        return;
      }
      next(err);
    }
  );

  app.get("/favicon.ico", (_req, res) => {
    res.type("image/svg+xml");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#172D46"/><path d="M16 5.5L7.5 9.2v6.3c0 5.4 3.6 10.3 8.5 11.7 4.9-1.4 8.5-6.3 8.5-11.7V9.2L16 5.5z" fill="none" stroke="#397F78" stroke-width="2.2"/><path d="M12.2 16.2l2.6 2.6 5.2-5.4" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
    );
  });

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      geminiConfigured: Boolean(getConfiguredApiKey()),
    });
  });

  const copilotRateLimiter = createCopilotRateLimiter(options?.rateLimiter);

  app.post("/api/copilot", copilotRateLimiter, async (req, res) => {
    const body = (req.body ?? {}) as CopilotRequestBody;
    const rawQuestion =
      typeof body.question === "string"
        ? sanitizeControlChars(body.question).trim()
        : "";

    if (!rawQuestion || rawQuestion.length > 1200) {
      res.status(400).json({
        ok: false,
        error: "A valid investigation question (1-1200 characters) is required.",
      });
      return;
    }

    if (
      body.contextSnapshot !== undefined &&
      body.contextSnapshot !== null &&
      typeof body.contextSnapshot !== "string" &&
      typeof body.contextSnapshot !== "object"
    ) {
      res.status(400).json({
        ok: false,
        error: "Invalid context snapshot format.",
      });
      return;
    }

    const apiKey = getConfiguredApiKey();
    if (!apiKey) {
      res.status(503).json({
        ok: false,
        fallbackAvailable: true,
        reason: "GEMINI_API_KEY is not configured in server environment.",
      });
      return;
    }

    const contextString = sanitizeControlChars(
      typeof body.contextSnapshot === "string"
        ? body.contextSnapshot.slice(0, 32000)
        : JSON.stringify(body.contextSnapshot ?? {}).slice(0, 32000)
    );

    const focusLabel =
      typeof body.focusLabel === "string"
        ? sanitizeControlChars(body.focusLabel).slice(0, 160)
        : "Full Procurement Portfolio";

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const systemInstruction = [
        "You are the ProcureProof AI Investigation Copilot for an enterprise procurement audit platform.",
        "Every Purchase Verified. Every Discrepancy Explained.",
        "STRICT RULES:",
        "1. Answer ONLY using the verified application data provided in the context JSON.",
        "2. Do NOT fabricate PO numbers, invoice numbers, suppliers, quantities, or rupee amounts.",
        "3. Format all currency values in Indian Rupees (₹) with Indian numbering (e.g., ₹60,500, ₹13,000).",
        "4. NEVER label any supplier as fraudulent, dishonest, or malicious. Use objective audit terminology (e.g., recurring billing variance, unverified receipt, price discrepancy).",
        "5. Clearly distinguish 'confirmed data inconsistencies' / 'potential financial exposure' from 'potential risks requiring investigation' and 'confirmed financial loss'.",
        "6. Show explicit arithmetic whenever explaining a discrepancy (e.g., ₹60,500 invoiced - (95 received × ₹500 PO price) = ₹13,000 potential discrepancy).",
        "7. Keep responses concise, structured with clear bullet points and direct actionable corrective recommendations.",
      ].join("\n");

      const prompt = [
        `Active Investigation Scope: ${focusLabel}`,
        "",
        "Verified Active Dataset Snapshot:",
        contextString,
        "",
        `User Investigation Question: ${rawQuestion}`,
      ].join("\n");

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          systemInstruction,
        },
      });

      const answer = response.text?.trim();
      if (!answer) {
        res.status(502).json({
          ok: false,
          fallbackAvailable: true,
          reason: "Empty response received from Gemini API.",
        });
        return;
      }

      res.json({
        ok: true,
        source: "gemini",
        model: "Gemini 4 Hydrogen",
        answer,
      });
    } catch (err) {
      const rawMessage =
        err instanceof Error ? err.message : "Gemini API request failed.";
      const isUnavailable =
        rawMessage.includes("503") || rawMessage.includes("UNAVAILABLE");
      res.status(502).json({
        ok: false,
        fallbackAvailable: true,
        reason: isUnavailable
          ? "Gemini API temporarily unavailable due to high demand; using deterministic fallback."
          : "Gemini API request failed; using deterministic fallback.",
      });
    }
  });

  app.use("/api", (req, res) => {
    res.status(404).json({
      ok: false,
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    });
  });

  return app;
}

async function startServer(): Promise<void> {
  const app = createExpressApp();

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      if (path.extname(req.path)) {
        res.status(404).send("Asset not found");
        return;
      }
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`ProcureProof AI server listening on http://0.0.0.0:${PORT}`);
  });
}

const isEntryPoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename;

if (isEntryPoint) {
  startServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
