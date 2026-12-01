"use client";

import { useEffect, useRef, useState } from "react";
import { addressConfig, assets, business } from "@/config/estimator.config";
import { publicEnv } from "@/lib/env";
import {
  loadGoogleMapsScript,
  onGoogleMapsAuthFailure,
  parseLegacyGooglePlace,
  type ParsedGooglePlace,
} from "@/lib/address/google-places";
import { STEP_HEADING_ID } from "@/components/estimator/StepHeading";
import type { AddressInput } from "@/lib/validation/schemas";

/**
 * Landing + address step. The home page's "Start" button is replaced by the
 * address search itself; once an address is picked, the garage photo below
 * swaps to a satellite view of that house with a pin, plus a "See my
 * estimate" button. The map is only created after a pick, so casual visitors
 * never trigger a billable map load. Falls back to plain address fields
 * whenever Google can't be used (no key, script blocked, key/billing rejected).
 */

export interface AddressStepProps {
  initialValue: AddressInput | null;
  onNext: (address: AddressInput) => void;
}

type PlacesStatus = "loading" | "ready" | "unavailable";

type AddressFieldValues = {
  addressLine1: string;
  city: string;
  region: string;
  postalCode: string;
};

type LatLng = { lat: number; lng: number };

// Loosely typed slices of the Maps JS API we touch (no @types/google.maps).
type GMap = {
  setCenter: (c: LatLng) => void;
  setZoom: (z: number) => void;
};
type GMarker = { setPosition: (p: LatLng) => void; setMap: (m: GMap | null) => void };
type GAutocomplete = {
  addListener: (event: string, cb: () => void) => void;
  getPlace: () => Record<string, unknown>;
};

const HOUSE_ZOOM = 20;
// Portland / Vancouver metro: biases suggestions, never restricts them.
const SEARCH_BOUNDS = { north: 45.95, south: 45.1, east: -122.2, west: -123.2 };

function toAddressInput(parsed: ParsedGooglePlace): AddressInput {
  return {
    formattedAddress: parsed.formattedAddress,
    addressLine1: parsed.addressLine1,
    addressLine2: parsed.addressLine2,
    city: parsed.city,
    region: parsed.region,
    postalCode: parsed.postalCode,
    country: parsed.country || "US",
    latitude: parsed.latitude,
    longitude: parsed.longitude,
    placeId: parsed.placeId,
    addressSource: "google_places",
  };
}

function buildFormattedAddress(fields: AddressFieldValues): string {
  return [fields.addressLine1, [fields.city, fields.region].filter(Boolean).join(", "), fields.postalCode]
    .filter(Boolean)
    .join(", ");
}

function fieldsFrom(value: AddressInput | null): AddressFieldValues {
  return {
    addressLine1: value?.addressLine1 ?? "",
    city: value?.city ?? "",
    region: value?.region ?? "",
    postalCode: value?.postalCode ?? "",
  };
}

const fieldClass =
  "w-full rounded-xl border-2 border-[var(--ge-light-gray)] bg-white px-4 py-3 text-base outline-none focus-visible:border-[var(--ge-green)]";
const labelClass = "mb-1 block text-left text-sm font-medium text-[var(--ge-dark-gray)]";

/** Editable Address Line 1 / City / State / Zip fields, used for manual entry
 * and for correcting what Google returned. */
function AddressFields({
  value,
  onChange,
}: {
  value: AddressFieldValues;
  onChange: (next: AddressFieldValues) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="addr-line1" className={labelClass}>
          Address Line 1
        </label>
        <input
          id="addr-line1"
          autoComplete="address-line1"
          value={value.addressLine1}
          onChange={(e) => onChange({ ...value, addressLine1: e.target.value })}
          className={fieldClass}
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="addr-city" className={labelClass}>
            City
          </label>
          <input
            id="addr-city"
            autoComplete="address-level2"
            value={value.city}
            onChange={(e) => onChange({ ...value, city: e.target.value })}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="addr-region" className={labelClass}>
            State/Region
          </label>
          <input
            id="addr-region"
            autoComplete="address-level1"
            value={value.region}
            onChange={(e) => onChange({ ...value, region: e.target.value })}
            className={fieldClass}
          />
        </div>
      </div>
      <div>
        <label htmlFor="addr-postal" className={labelClass}>
          Postal Code
        </label>
        <input
          id="addr-postal"
          autoComplete="postal-code"
          value={value.postalCode}
          onChange={(e) => onChange({ ...value, postalCode: e.target.value })}
          className={fieldClass}
        />
      </div>
    </div>
  );
}

export function AddressStep({ initialValue, onNext }: AddressStepProps) {
  const apiKey = publicEnv.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  const [manualMode, setManualMode] = useState(!apiKey || initialValue?.addressSource === "manual");
  const [placesStatus, setPlacesStatus] = useState<PlacesStatus>(apiKey ? "loading" : "unavailable");
  const [selection, setSelection] = useState<AddressInput | null>(
    initialValue?.addressSource === "google_places" ? initialValue : null,
  );
  const [fields, setFields] = useState<AddressFieldValues>(fieldsFrom(initialValue));
  const [editingFields, setEditingFields] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mapsRejected, setMapsRejected] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const mapDivRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLDivElement>(null);
  const mapCtorRef = useRef<(new (el: HTMLElement, opts: Record<string, unknown>) => GMap) | null>(null);
  const markerCtorRef = useRef<(new (opts: Record<string, unknown>) => GMarker) | null>(null);
  const refocusLine1 = useRef(false);
  const justPicked = useRef(false);

  // If Google rejects the key (billing, referrer, quota) -- which it only
  // reports once someone starts typing -- swap to the plain fields, carry
  // over what was typed, and keep the cursor where it was.
  useEffect(() => {
    if (!apiKey) return;
    return onGoogleMapsAuthFailure(() => {
      const typed = inputRef.current?.value ?? "";
      refocusLine1.current =
        typeof document !== "undefined" && document.activeElement === inputRef.current;
      if (typed.trim()) {
        setFields((prev) => (prev.addressLine1 ? prev : { ...prev, addressLine1: typed }));
      }
      setMapsRejected(true);
      setPlacesStatus("unavailable");
      setSelection(null);
      setManualMode(true);
      setError(null);
    });
  }, [apiKey]);

  useEffect(() => {
    if (!mapsRejected || !manualMode || !refocusLine1.current) return;
    refocusLine1.current = false;
    const el = document.getElementById("addr-line1") as HTMLInputElement | null;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [mapsRejected, manualMode]);

  // Load Google and attach autocomplete to the search bar.
  useEffect(() => {
    if (manualMode || !apiKey) return;
    let cancelled = false;

    loadGoogleMapsScript(apiKey)
      .then(async () => {
        const importLibrary = window.google?.maps?.importLibrary;
        if (cancelled || !importLibrary) throw new Error("unavailable");

        const [{ Autocomplete }, mapsLib, markerLib] = await Promise.all([
          importLibrary("places") as Promise<{
            Autocomplete: new (input: HTMLInputElement, opts?: Record<string, unknown>) => GAutocomplete;
          }>,
          importLibrary("maps").catch(() => null) as Promise<{
            Map?: new (el: HTMLElement, opts: Record<string, unknown>) => GMap;
          } | null>,
          importLibrary("marker").catch(() => null) as Promise<{
            Marker?: new (opts: Record<string, unknown>) => GMarker;
          } | null>,
        ]);
        if (cancelled || !inputRef.current) return;

        mapCtorRef.current = mapsLib?.Map ?? null;
        markerCtorRef.current = markerLib?.Marker ?? null;

        const autocomplete = new Autocomplete(inputRef.current, {
          fields: ["address_components", "formatted_address", "geometry", "place_id"],
          types: ["address"],
          bounds: SEARCH_BOUNDS,
          strictBounds: false,
          componentRestrictions: { country: [...addressConfig.countryRestrictions] },
        });

        autocomplete.addListener("place_changed", () => {
          try {
            const parsed = parseLegacyGooglePlace(
              autocomplete.getPlace() as unknown as Parameters<typeof parseLegacyGooglePlace>[0],
            );
            if (!parsed.formattedAddress || !parsed.addressLine1) {
              setError("Please pick your address from the list, or enter it manually.");
              return;
            }
            const next = toAddressInput(parsed);
            justPicked.current = true;
            setSelection(next);
            setFields(fieldsFrom(next));
            setEditingFields(!parsed.city || !parsed.postalCode);
            setMapFailed(false);
            setError(null);
          } catch {
            setError("We couldn't read that address. Please try again or enter it manually.");
          }
        });

        setPlacesStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setPlacesStatus("unavailable");
      });

    return () => {
      cancelled = true;
    };
  }, [apiKey, manualMode]);

  // Script blocked or failed outright: drop to manual entry.
  useEffect(() => {
    if (placesStatus === "unavailable" && !manualMode) setManualMode(true);
  }, [placesStatus, manualMode]);

  // Once there's an address, swap the garage photo for a satellite view of
  // the house. A fresh map per address keeps this simple.
  const lat = selection?.latitude ?? null;
  const lng = selection?.longitude ?? null;
  const showHouse = !manualMode && !mapFailed && placesStatus === "ready" && lat != null && lng != null;

  useEffect(() => {
    if (!showHouse || lat == null || lng == null) return;
    const MapCtor = mapCtorRef.current;
    const el = mapDivRef.current;
    if (!MapCtor || !el) {
      setMapFailed(true);
      return;
    }
    let marker: GMarker | null = null;
    try {
      const position = { lat, lng };
      const map = new MapCtor(el, {
        center: position,
        zoom: HOUSE_ZOOM,
        mapTypeId: "hybrid",
        tilt: 0,
        disableDefaultUI: true,
        zoomControl: true,
        clickableIcons: false,
        gestureHandling: "cooperative",
      });
      if (markerCtorRef.current) {
        try {
          marker = new markerCtorRef.current({ map, position, title: "Your home" });
        } catch {
          // A missing pin never blocks the estimate.
        }
      }
    } catch {
      setMapFailed(true);
      return;
    }
    if (justPicked.current) {
      justPicked.current = false;
      mediaRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    return () => {
      marker?.setMap(null);
    };
  }, [showHouse, lat, lng]);

  function handleNext() {
    if (!manualMode) {
      if (!selection) {
        setError("Please pick your address from the list, or enter it manually.");
        inputRef.current?.focus();
        return;
      }
      if (!fields.addressLine1.trim()) {
        setEditingFields(true);
        setError("Enter the street address.");
        return;
      }
      onNext({
        formattedAddress: editingFields ? buildFormattedAddress(fields) : selection.formattedAddress,
        addressLine1: fields.addressLine1.trim(),
        addressLine2: "",
        city: fields.city.trim(),
        region: fields.region.trim(),
        postalCode: fields.postalCode.trim(),
        country: selection.country || "US",
        latitude: selection.latitude,
        longitude: selection.longitude,
        placeId: selection.placeId,
        addressSource: "google_places",
      });
      return;
    }

    if (!fields.addressLine1.trim()) {
      setError("Enter the street address.");
      return;
    }

    onNext({
      formattedAddress: buildFormattedAddress(fields),
      addressLine1: fields.addressLine1.trim(),
      addressLine2: "",
      city: fields.city.trim(),
      region: fields.region.trim(),
      postalCode: fields.postalCode.trim(),
      country: "US",
      latitude: null,
      longitude: null,
      placeId: "",
      addressSource: "manual",
    });
  }

  const linkClass =
    "text-sm font-semibold text-[var(--ge-green-dark)] underline underline-offset-2";
  const showButton = manualMode || selection != null;

  return (
    <div className="text-center">
      <h1
        id={STEP_HEADING_ID}
        tabIndex={-1}
        className="font-[var(--font-heading)] text-3xl font-bold tracking-tight text-[var(--ge-dark-gray)] outline-none sm:text-4xl"
      >
        Get an Instant Garage Floor Estimate
      </h1>
      <p className="mx-auto mt-4 max-w-xl text-base text-[var(--ge-supporting-gray)] sm:text-lg">
        Answer a few quick questions to compare three Garage FX® flooring options for your
        garage. An approximate square footage is all you need.
      </p>
      <p className="mt-4 text-sm font-medium text-[var(--ge-dark-gray)]">
        Free estimate &bull; No obligation &bull; Final pricing confirmed on site
      </p>

      {!manualMode ? (
        <div className="mx-auto mt-8 max-w-xl">
          <label htmlFor="ge-places-input" className="sr-only">
            Project address
          </label>
          <div className="relative">
            <svg
              aria-hidden
              viewBox="0 0 24 24"
              className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--ge-green)]"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinecap="round"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              id="ge-places-input"
              ref={inputRef}
              type="text"
              placeholder="Enter your address to start"
              autoComplete="off"
              defaultValue={selection?.formattedAddress ?? ""}
              onChange={() => {
                if (selection) setSelection(null);
              }}
              className="w-full rounded-full border-2 border-[var(--ge-green)] bg-white py-4 pl-12 pr-5 text-base text-[var(--ge-dark-gray)] shadow-sm outline-none placeholder:text-[#9a9a9a] focus-visible:shadow-[0_0_0_4px_rgba(58,173,44,0.2)] sm:text-lg"
            />
          </div>
          {placesStatus === "loading" ? (
            <p className="mt-2 text-sm text-[var(--ge-supporting-gray)]">Loading address search…</p>
          ) : null}
        </div>
      ) : (
        <div className="mx-auto mt-8 max-w-xl space-y-4">
          {mapsRejected ? (
            <p className="text-sm text-[#777]">
              Address search isn&apos;t available right now. Please enter your address below.
            </p>
          ) : null}
          <AddressFields value={fields} onChange={setFields} />
        </div>
      )}

      {error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-red-700">
          {error}
        </p>
      ) : null}

      <div
        ref={mediaRef}
        className="mx-auto mt-8 overflow-hidden rounded-2xl border-2 border-[var(--ge-light-gray)]"
      >
        {showHouse ? (
          <div key={`${lat},${lng}`} className="relative aspect-video w-full bg-[#d9dee2]">
            <div ref={mapDivRef} className="absolute inset-0" />
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- static photo, no optimization needed
          <img
            src={assets.introHero}
            alt={`Garage transformation by ${business.name}`}
            className="aspect-video w-full object-cover"
          />
        )}
      </div>

      {selection && !manualMode ? (
        <div className="mx-auto mt-4 max-w-xl">
          <p className="text-sm text-[var(--ge-dark-gray)]">
            <span aria-hidden className="mr-1 text-[var(--ge-green)]">✓</span>
            {selection.formattedAddress}
            {!editingFields ? (
              <>
                {" "}
                <button type="button" onClick={() => setEditingFields(true)} className={linkClass}>
                  Edit
                </button>
              </>
            ) : null}
          </p>
          {editingFields ? (
            <div className="mt-4">
              <AddressFields value={fields} onChange={setFields} />
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-6 flex flex-col items-center gap-4">
        {showButton ? (
          <button
            type="button"
            onClick={handleNext}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[var(--ge-green)] px-8 py-3 text-base font-semibold text-white shadow-sm transition-colors hover:bg-[var(--ge-green-dark)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ge-green)] motion-reduce:transition-none sm:text-lg"
          >
            See my estimate <span aria-hidden>→</span>
          </button>
        ) : null}
        {!manualMode ? (
          <button
            type="button"
            onClick={() => {
              const typed = inputRef.current?.value ?? "";
              if (!selection && typed.trim() && !fields.addressLine1) {
                setFields((prev) => ({ ...prev, addressLine1: typed }));
              }
              setManualMode(true);
              setError(null);
            }}
            className={linkClass}
          >
            Can&apos;t find it? Enter address manually
          </button>
        ) : apiKey && !mapsRejected && placesStatus !== "unavailable" ? (
          <button
            type="button"
            onClick={() => {
              setManualMode(false);
              setPlacesStatus("loading");
              setError(null);
            }}
            className={linkClass}
          >
            Search for my address instead
          </button>
        ) : null}
      </div>
    </div>
  );
}
