import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getPropertyDataProvider } from "@/lib/attom/provider";
import { addressSchema } from "@/lib/validation/schemas";

/**
 * GET /api/property-lookup/debug -- accuracy-test helper, previews only.
 *
 * Runs up to 25 addresses through the property-data provider and returns the
 * raw garage facts, so suggestions can be compared with measured square
 * footage from past jobs. Disabled in production and whenever
 * ATTOM_DEBUG_TOKEN is unset; the token must be passed as `?token=`.
 *
 * Address format: repeat `a=` once per address, as
 * `street|city|state|zip`, e.g. `a=1234 SE Example St|Portland|OR|97214`.
 */

const MAX_ADDRESSES = 25;

function tokenMatches(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  const expected = process.env.ATTOM_DEBUG_TOKEN ?? "";
  if (process.env.VERCEL_ENV === "production" || !expected) {
    return NextResponse.json({ message: "Not found." }, { status: 404 });
  }

  const url = new URL(request.url);
  if (!tokenMatches(url.searchParams.get("token"), expected)) {
    return NextResponse.json({ message: "Not found." }, { status: 404 });
  }

  const provider = getPropertyDataProvider();
  if (provider.status() !== "available") {
    return NextResponse.json({ message: "Property lookup is disabled.", provider: provider.name });
  }

  const raw = url.searchParams.getAll("a").slice(0, MAX_ADDRESSES);
  const results = [];
  for (const entry of raw) {
    const [street = "", city = "", region = "", postalCode = ""] = entry.split("|").map((p) => p.trim());
    const parsed = addressSchema.safeParse({
      formattedAddress: [street, city, region, postalCode].filter(Boolean).join(", "),
      addressLine1: street,
      city,
      region,
      postalCode,
      addressSource: "manual",
    });
    if (!parsed.success) {
      results.push({ input: entry, error: "invalid address" });
      continue;
    }
    const facts = await provider.lookupByAddress(parsed.data);
    results.push({ input: entry, found: Boolean(facts), facts });
  }

  return NextResponse.json({ provider: provider.name, count: results.length, results });
}
