"use client";

import { useRef, useState, type FormEvent } from "react";
import { squareFootage } from "@/config/estimator.config";
import type { PropertyLookupResponse } from "@/lib/attom/lookup-response";
import { squareFootageInputSchema } from "@/lib/validation/schemas";
import { StepHeading } from "@/components/estimator/StepHeading";

export interface GarageSuggestionState {
  loading: boolean;
  suggestion: PropertyLookupResponse["suggestion"];
}

export interface SquareFootageStepProps {
  initialValue: number | null;
  onNext: (squareFeet: number) => void;
  onBack: () => void;
  /** Public-record suggestion for this address; the homeowner must confirm it. */
  garageSuggestion?: GarageSuggestionState | null;
  /** Fired when the homeowner taps "Use N sq ft" (for analytics/accuracy tracking). */
  onSuggestionAccepted?: (squareFeet: number) => void;
}

function titleCase(text: string): string {
  return text.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function suggestionHeadline(s: NonNullable<PropertyLookupResponse["suggestion"]>): string {
  const sqft = s.squareFeet.toLocaleString();
  if (s.basis === "garage_spaces" && s.garageSpaces) {
    return `Public records show a ${s.garageSpaces}-car garage, which is usually about ${sqft} sq. ft.`;
  }
  return `Public records show a garage of about ${sqft} sq. ft.`;
}

export function SquareFootageStep({
  initialValue,
  onNext,
  onBack,
  garageSuggestion = null,
  onSuggestionAccepted,
}: SquareFootageStepProps) {
  const [raw, setRaw] = useState(initialValue ? String(initialValue) : "");
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const suggestion = garageSuggestion?.suggestion ?? null;
  const showSuggestion = Boolean(suggestion) && !dismissed;

  function acceptSuggestion() {
    if (!suggestion) return;
    const result = squareFootageInputSchema.safeParse(suggestion.squareFeet);
    if (!result.success) {
      setDismissed(true);
      return;
    }
    onSuggestionAccepted?.(result.data);
    onNext(result.data);
  }

  function enterOwn() {
    setDismissed(true);
    inputRef.current?.focus();
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const result = squareFootageInputSchema.safeParse(raw);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Enter a valid number of square feet.");
      return;
    }
    setError(null);
    onNext(result.data);
  }

  return (
    <div>
      <StepHeading subtext="An approximate number is perfectly fine. If you are unsure, use your best estimate.">
        About how many square feet is the garage floor?
      </StepHeading>
      {garageSuggestion?.loading ? (
        <p className="mb-4 text-sm text-[var(--ge-supporting-gray)]" aria-live="polite">
          Checking public property records for your garage&hellip;
        </p>
      ) : null}

      {showSuggestion && suggestion ? (
        <div
          className="mb-6 rounded-2xl border-2 border-[var(--ge-green)] bg-[var(--ge-light-gray)] p-5"
          aria-live="polite"
          data-testid="garage-suggestion"
        >
          <p className="text-sm font-semibold uppercase tracking-wide text-[var(--ge-green-dark)]">
            We found your garage
          </p>
          <p className="mt-2 text-lg font-semibold text-[var(--ge-dark-gray)]">
            {suggestionHeadline(suggestion)}
          </p>
          {suggestion.garageType ? (
            <p className="mt-1 text-sm text-[var(--ge-dark-gray)]">{titleCase(suggestion.garageType)}</p>
          ) : null}
          <p className="mt-2 text-sm text-[var(--ge-dark-gray)]">
            Records can be out of date. If you know your number, enter it instead.
          </p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={acceptSuggestion}
              className="min-h-[44px] rounded-full bg-[var(--ge-green)] px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-[var(--ge-green-dark)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ge-green)] motion-reduce:transition-none"
            >
              Use {suggestion.squareFeet.toLocaleString()} sq. ft.
            </button>
            <button
              type="button"
              onClick={enterOwn}
              className="min-h-[44px] rounded-full border-2 border-[var(--ge-dark-gray)] px-6 py-3 text-base font-semibold text-[var(--ge-dark-gray)] transition-colors hover:bg-white motion-reduce:transition-none"
            >
              Enter my own
            </button>
          </div>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate>
        <label htmlFor="square-footage-input" className="sr-only">
          Garage square footage
        </label>
        <input
          id="square-footage-input"
          ref={inputRef}
          name="squareFootage"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? "square-footage-error" : "square-footage-hint"}
          placeholder={`e.g. 500 (${squareFootage.min}–${squareFootage.max.toLocaleString()})`}
          className="w-full rounded-xl border-2 border-[var(--ge-light-gray)] px-4 py-3 text-lg text-[var(--ge-dark-gray)] outline-none focus-visible:border-[var(--ge-green)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ge-green)]"
        />
        <p id="square-footage-hint" className="mt-2 text-sm text-[var(--ge-supporting-gray)]">
          Accepted range: {squareFootage.min}&ndash;{squareFootage.max.toLocaleString()} sq. ft.
        </p>
        {error ? (
          <p id="square-footage-error" role="alert" className="mt-2 text-sm font-medium text-red-700">
            {error}
          </p>
        ) : null}

        <div className="mt-8 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] rounded-full px-5 py-3 text-sm font-semibold text-[var(--ge-dark-gray)] transition-colors hover:bg-[var(--ge-light-gray)] motion-reduce:transition-none"
          >
            Back
          </button>
          <button
            type="submit"
            className="min-h-[44px] flex-1 rounded-full bg-[var(--ge-green)] px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-[var(--ge-green-dark)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ge-green)] motion-reduce:transition-none sm:flex-none"
          >
            Next
          </button>
        </div>
      </form>
    </div>
  );
}
