"use client";

export interface StepNavProps {
  onBack: () => void;
  onNext: () => void;
  /** Next stays disabled until the visitor has an answer for this step. */
  canNext: boolean;
}

/** Back + Next row shared by the single-choice question steps. */
export function StepNav({ onBack, onNext, canNext }: StepNavProps) {
  return (
    <div className="mt-8 flex items-center justify-between gap-4">
      <button
        type="button"
        onClick={onBack}
        className="min-h-[44px] rounded-full px-5 py-3 text-sm font-semibold text-[var(--ge-dark-gray)] transition-colors hover:bg-[var(--ge-light-gray)] motion-reduce:transition-none"
      >
        Back
      </button>
      <button
        type="button"
        onClick={onNext}
        disabled={!canNext}
        className="min-h-[44px] flex-1 rounded-full bg-[var(--ge-green)] px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-[var(--ge-green-dark)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ge-green)] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none sm:flex-none"
      >
        Next
      </button>
    </div>
  );
}
