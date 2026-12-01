// Thin client for the private autoproduct-engine API. This is the only
// place this project talks to the "backend" - no enrichment prompts,
// pricing formula, or CSV mapping logic live here or anywhere in this repo.
import { Agent } from "undici";

// Node's native fetch (built on undici) defaults to a 5-minute timeout
// for both receiving response headers and the response body. The engine
// stays completely silent - no headers, no bytes - until the entire
// batch finishes, so any run over ~5 minutes (a few hundred products,
// once you factor in the inter-chunk pauses) fails with a generic
// "fetch failed" / HeadersTimeoutError, independent of the server's own
// (much longer) timeouts. Large batches are expected to legitimately
// take up to ~20 minutes, so this needs to be well above that.
const longRunningAgent = new Agent({
  headersTimeout: 25 * 60 * 1000, // 25 min
  bodyTimeout: 25 * 60 * 1000,
});

export async function runPipeline({ mode, rows }) {
  const baseUrl = process.env.API_BASE_URL;
  const apiKey = process.env.API_KEY;

  if (!baseUrl) {
    throw new Error("API_BASE_URL is not set. Copy .env.example to .env and fill it in.");
  }
  if (!apiKey) {
    throw new Error("API_KEY is not set. Copy .env.example to .env and fill it in.");
  }

  // Belt-and-suspenders on top of the Agent's own timeouts above: if the
  // underlying socket breaks in a way that doesn't cleanly surface as an
  // error (observed after a laptop sleep/network drop mid-request), fetch
  // can hang indefinitely with neither timeout firing. An explicit abort
  // ceiling guarantees this call always eventually fails loudly instead
  // of hanging forever.
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/run`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({ mode, rows }),
    dispatcher: longRunningAgent,
    signal: AbortSignal.timeout(30 * 60 * 1000),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(`API request failed (${response.status}): ${body.error || response.statusText}`);
  }

  return response.json();
}
