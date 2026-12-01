/**
 * Public response shape of POST /api/property-lookup. Kept free of
 * server-only imports so the client can import it.
 */
export type SuggestionBasis = "recorded_garage_size" | "garage_spaces";

export interface PropertyLookupResponse {
  status: "found" | "not_found" | "disabled" | "limited";
  suggestion: {
    squareFeet: number;
    basis: SuggestionBasis;
    garageSpaces: number | null;
    garageType: string | null;
  } | null;
}
