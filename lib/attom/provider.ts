import "server-only";
import { propertySuggestion } from "@/config/estimator.config";
import type { AddressInput } from "@/lib/validation/schemas";

/**
 * Property-data provider boundary. ATTOM's public-record garage data is
 * turned into a square-footage *suggestion* that the homeowner confirms or
 * overrides on the square-footage step -- it is never silently substituted
 * for their answer, and a provider failure never blocks the estimator.
 */

import type { SuggestionBasis } from "@/lib/attom/lookup-response";

export type { SuggestionBasis };

export interface PropertyFacts {
  /** Square footage to offer the homeowner, if the record supports one. */
  suggestedSquareFootage?: number;
  /** How the suggestion was derived, for copy and for accuracy tracking. */
  suggestionBasis?: SuggestionBasis;
  garageSquareFeet?: number;
  garageSpaces?: number;
  /** ATTOM's garage description, e.g. "ATTACHED GARAGE", "CARPORT". */
  garageType?: string;
  yearBuilt?: number;
  lotSizeSquareFeet?: number;
}

export type ProviderStatus = "disabled" | "available" | "unavailable";

export interface PropertyDataProvider {
  readonly name: string;
  status(): ProviderStatus;
  lookupByAddress(address: AddressInput): Promise<PropertyFacts | null>;
}

export class NoopPropertyDataProvider implements PropertyDataProvider {
  readonly name = "noop";
  status(): ProviderStatus {
    return "disabled";
  }
  async lookupByAddress(): Promise<PropertyFacts | null> {
    return null;
  }
}

const ATTOM_DETAIL_URL = "https://api.gateway.attomdata.com/propertyapi/v1.0.0/property/detail";

/** Positive finite number, or undefined. ATTOM uses 0 for "not recorded". */
function positiveNumber(value: unknown): number | undefined {
  const n = typeof value === "string" ? Number(value.trim()) : value;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined;
}

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || /^(type unknown|unknown|none)$/i.test(trimmed)) return undefined;
  return trimmed;
}

/** Carports are open structures, not a garage floor we would coat. */
function isCarport(garageType: string | undefined): boolean {
  return Boolean(garageType && /carport/i.test(garageType));
}

/**
 * Maps one ATTOM `property/detail` record to PropertyFacts. Exported for
 * unit tests; pure, no I/O.
 */
interface AttomDetailRecord {
  building?: {
    parking?: { garagetype?: unknown; prkgSize?: unknown; prkgSpaces?: unknown };
  };
  summary?: { yearbuilt?: unknown };
  lot?: { lotSize2?: unknown; lotsize2?: unknown };
}

export function mapAttomProperty(record: unknown): PropertyFacts {
  const r = (record ?? {}) as AttomDetailRecord;
  const parking = r.building?.parking ?? {};

  const garageType = cleanText(parking.garagetype);
  const garageSquareFeet = positiveNumber(parking.prkgSize);
  const garageSpaces = positiveNumber(parking.prkgSpaces);
  const yearBuilt = positiveNumber(r.summary?.yearbuilt);
  const lotSizeSquareFeet = positiveNumber(r.lot?.lotSize2 ?? r.lot?.lotsize2);

  const facts: PropertyFacts = {
    garageType,
    garageSquareFeet,
    garageSpaces,
    yearBuilt,
    lotSizeSquareFeet,
  };

  if (isCarport(garageType)) return facts;

  const { plausibleSquareFeet, plausibleSpaces, squareFeetPerSpace } = propertySuggestion;
  if (
    garageSquareFeet &&
    garageSquareFeet >= plausibleSquareFeet.min &&
    garageSquareFeet <= plausibleSquareFeet.max
  ) {
    facts.suggestedSquareFootage = Math.round(garageSquareFeet);
    facts.suggestionBasis = "recorded_garage_size";
  } else if (
    garageSpaces &&
    garageSpaces >= plausibleSpaces.min &&
    garageSpaces <= plausibleSpaces.max
  ) {
    facts.suggestedSquareFootage = Math.round(garageSpaces) * squareFeetPerSpace;
    facts.suggestionBasis = "garage_spaces";
  }

  return facts;
}

/** Builds ATTOM's address1 / address2 query pair from a normalized address. */
export function toAttomAddressParams(address: AddressInput): { address1: string; address2: string } {
  const address1 = [address.addressLine1, address.addressLine2].filter(Boolean).join(" ").trim();
  const cityState = [address.city, address.region].filter(Boolean).join(", ");
  const address2 = [cityState, address.postalCode].filter(Boolean).join(" ").trim();
  return { address1, address2 };
}

export class AttomPropertyDataProvider implements PropertyDataProvider {
  readonly name = "attom";
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  status(): ProviderStatus {
    return this.apiKey ? "available" : "unavailable";
  }

  async lookupByAddress(address: AddressInput): Promise<PropertyFacts | null> {
    if (!this.apiKey) return null;
    const { address1, address2 } = toAttomAddressParams(address);
    if (!address1 || !address2) return null;

    const url = `${ATTOM_DETAIL_URL}?${new URLSearchParams({ address1, address2 }).toString()}`;
    try {
      const res = await this.fetchImpl(url, {
        method: "GET",
        headers: { apikey: this.apiKey, accept: "application/json" },
        signal: AbortSignal.timeout(propertySuggestion.timeoutMs),
        cache: "no-store",
      });
      // ATTOM answers "no match" with a non-2xx status; treat as not found.
      if (!res.ok) {
        // ATTOM's error body carries a status message, never our key.
        const detail = (await res.text().catch(() => "")).slice(0, 300);
        console.warn("[attom] lookup returned", res.status, detail);
        return null;
      }
      const body = (await res.json()) as { property?: unknown[] };
      const record = body.property?.[0];
      return record ? mapAttomProperty(record) : null;
    } catch (error) {
      // Fail open: a slow or unreachable ATTOM must never block the estimator.
      console.error("[attom] lookup failed", (error as Error).message);
      return null;
    }
  }
}

export function getPropertyDataProvider(): PropertyDataProvider {
  const enabled = process.env.ATTOM_ENABLED === "true";
  if (!enabled) return new NoopPropertyDataProvider();
  // Trim: a key pasted with a trailing space or newline is rejected (401).
  return new AttomPropertyDataProvider((process.env.ATTOM_API_KEY ?? "").trim());
}
