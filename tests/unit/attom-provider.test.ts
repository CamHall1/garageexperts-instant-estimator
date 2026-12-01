import { describe, expect, it, vi } from "vitest";
import {
  AttomPropertyDataProvider,
  mapAttomProperty,
  toAttomAddressParams,
} from "@/lib/attom/provider";
import type { AddressInput } from "@/lib/validation/schemas";

const address: AddressInput = {
  formattedAddress: "1234 SE Example St, Portland, OR 97214",
  addressLine1: "1234 SE Example St",
  addressLine2: "",
  city: "Portland",
  region: "OR",
  postalCode: "97214",
  country: "US",
  latitude: null,
  longitude: null,
  placeId: "",
  addressSource: "manual",
};

describe("mapAttomProperty", () => {
  it("suggests the recorded garage size when it is plausible", () => {
    const facts = mapAttomProperty({
      building: { parking: { garagetype: "ATTACHED GARAGE", prkgSize: 484, prkgSpaces: "2" } },
      summary: { yearbuilt: 1998 },
    });
    expect(facts.suggestedSquareFootage).toBe(484);
    expect(facts.suggestionBasis).toBe("recorded_garage_size");
    expect(facts.garageSpaces).toBe(2);
    expect(facts.yearBuilt).toBe(1998);
  });

  it("falls back to space count when the size is 0", () => {
    const facts = mapAttomProperty({
      building: { parking: { prkgSize: 0, prkgSpaces: "2" } },
    });
    expect(facts.suggestedSquareFootage).toBe(480);
    expect(facts.suggestionBasis).toBe("garage_spaces");
  });

  it("makes no suggestion when there is no usable garage data", () => {
    const facts = mapAttomProperty({ building: { parking: { prkgSize: 0, prkgSpaces: "0" } } });
    expect(facts.suggestedSquareFootage).toBeUndefined();
  });

  it("ignores implausible sizes and carports", () => {
    expect(mapAttomProperty({ building: { parking: { prkgSize: 40 } } }).suggestedSquareFootage).toBeUndefined();
    expect(
      mapAttomProperty({ building: { parking: { garagetype: "CARPORT", prkgSize: 400 } } })
        .suggestedSquareFootage,
    ).toBeUndefined();
  });
});

describe("toAttomAddressParams", () => {
  it("splits street from city/state/zip", () => {
    expect(toAttomAddressParams(address)).toEqual({
      address1: "1234 SE Example St",
      address2: "Portland, OR 97214",
    });
  });
});

describe("AttomPropertyDataProvider", () => {
  it("returns null instead of throwing when ATTOM errors", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("{}", { status: 400 }));
    const provider = new AttomPropertyDataProvider("test-key", fetchImpl as unknown as typeof fetch);
    await expect(provider.lookupByAddress(address)).resolves.toBeNull();
  });

  it("returns null when the request fails outright", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("timeout"));
    const provider = new AttomPropertyDataProvider("test-key", fetchImpl as unknown as typeof fetch);
    await expect(provider.lookupByAddress(address)).resolves.toBeNull();
  });

  it("maps the first property record and sends the api key header", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ property: [{ building: { parking: { prkgSize: 520 } } }] }),
        { status: 200 },
      ),
    );
    const provider = new AttomPropertyDataProvider("test-key", fetchImpl as unknown as typeof fetch);
    const facts = await provider.lookupByAddress(address);
    expect(facts?.suggestedSquareFootage).toBe(520);
    const [, init] = fetchImpl.mock.calls[0];
    expect((init as RequestInit).headers).toMatchObject({ apikey: "test-key" });
  });
});
