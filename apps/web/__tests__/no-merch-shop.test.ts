/**
 * The website does not mention a merch shop or Shopify store.
 * App Store and Google Play copy is the app stores and is allowed:
 * those strings do not match the patterns below.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const WEB_ROOT = resolve(__dirname, "..");

const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  "__tests__",
  "coverage",
  "test-results",
  "playwright-report",
]);

const TEXT_EXT = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".md",
  ".txt",
  ".html",
  ".json",
  ".css",
]);

const FORBIDDEN: readonly RegExp[] = [
  /shopify/i,
  /myshopify\.com/i,
  /shop\.fromvictoryapp\.com/i,
  /\bshop\b/i,
  /\bmerch\b/i,
  /\bmerchandise\b/i,
];

function walk(dir: string, out: string[]) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full, out);
      continue;
    }
    if (entry.endsWith(".test.ts") || entry.endsWith(".test.tsx")) continue;
    const dot = entry.lastIndexOf(".");
    if (dot === -1 || !TEXT_EXT.has(entry.slice(dot))) continue;
    out.push(full);
  }
}

describe("no merch shop on the website", () => {
  it("has no Shopify, shop, or merch-store copy in apps/web", () => {
    const files: string[] = [];
    walk(WEB_ROOT, files);
    expect(files.length).toBeGreaterThan(10);

    const offenders: string[] = [];
    for (const file of files) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        if (FORBIDDEN.some((pattern) => pattern.test(line))) {
          offenders.push(
            `${relative(WEB_ROOT, file)}:${index + 1}: ${line.trim()}`,
          );
        }
      });
    }

    expect(offenders).toEqual([]);
  });
});
