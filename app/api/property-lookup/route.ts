import { NextResponse } from "next/server";
import { getPropertyDataProvider } from "@/lib/attom/provider";
import type { PropertyLookupResponse } from "@/lib/attom/lookup-response";
import { getClientIp, getRateLimiter } from "@/lib/security/rate-limit";
import { addressSchema } from "@/lib/validation/schemas";

/**
 * POST /api/property-lookup -- called right after the address step.
 *
 * Returns a garage square-footage *suggestion* from public property records
 * for the homeowner to confirm or override. Only the fields the square-footage
 * step needs are returned; nothing about the owner is ever exposed. Every
 * failure path answers 200 with `suggestion: null` so the flow never stalls.
 */

// Per-instance cache so going back and forth in the flow, or a page reload,
// doesn't pay for a second ATTOM call for the same address.
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const cache = new Map<string, { at: number; value: PropertyLookupResponse }>();

// Per-instance safety net on top of the shared rate limiter, which is a no-op
// unless Upstash is configured: ATTOM calls cost money.
const LOCAL_LIMIT = 20;
const LOCAL_WINDOW_MS = 10 * 60 * 1000;
const localHits = new Map<string, { windowStart: number; count: number }>();

function locallyAllowed(ip: string): boolean {
  const now = Date.now();
  const entry = localHits.get(ip);
  if (!entry || now - entry.windowStart > LOCAL_WINDOW_MS) {
    localHits.set(ip, { windowStart: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= LOCAL_LIMIT;
}

function cacheKey(address: { addressLine1: string; city?: string; region?: string; postalCode?: string }) {
  return [address.addressLine1, address.city, address.region, address.postalCode]
    .map((part) => (part ?? "").trim().toLowerCase())
    .join("|");
}

function remember(key: string, value: PropertyLookupResponse) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), value });
}

export async function POST(request: Request) {
  const provider = getPropertyDataProvider();
  if (provider.status() !== "available") {
    return NextResponse.json<PropertyLookupResponse>({ status: "disabled", suggestion: null });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid request body." }, { status: 400 });
  }

  const parsed = addressSchema.safeParse((body as { address?: unknown })?.address);
  if (!parsed.success) {
    return NextResponse.json({ message: "Invalid address." }, { status: 400 });
  }
  const address = parsed.data;

  const key = cacheKey(address);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return NextResponse.json<PropertyLookupResponse>(cached.value);
  }

  const clientIp = getClientIp(request.headers);
  const shared = await getRateLimiter(10, 60).check(`property-lookup:${clientIp}`);
  if (!shared.allowed || !locallyAllowed(clientIp)) {
    return NextResponse.json<PropertyLookupResponse>({ status: "limited", suggestion: null });
  }

  const facts = await provider.lookupByAddress(address);
  const value: PropertyLookupResponse =
    facts?.suggestedSquareFootage && facts.suggestionBasis
      ? {
          status: "found",
          suggestion: {
            squareFeet: facts.suggestedSquareFootage,
            basis: facts.suggestionBasis,
            garageSpaces: facts.garageSpaces ?? null,
            garageType: facts.garageType ?? null,
          },
        }
      : { status: "not_found", suggestion: null };

  remember(key, value);
  return NextResponse.json<PropertyLookupResponse>(value);
}
