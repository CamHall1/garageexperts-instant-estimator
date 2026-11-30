"use client";

import { useState } from "react";
import { AnswerCard } from "@/components/estimator/AnswerCard";
import { StepHeading } from "@/components/estimator/StepHeading";
import { IconSlabClean, IconSlabHeavyCracks, IconSlabModerateCracks } from "@/components/estimator/icons";
import { StepNav } from "@/components/estimator/StepNav";
import { useAutoAdvance } from "@/lib/estimator/useAutoAdvance";
import type { ConcreteCondition } from "@/lib/pricing/types";

const OPTIONS: Array<{
  value: ConcreteCondition;
  label: string;
  description: string;
  icon: React.ReactNode;
}> = [
  {
    value: "new_or_no_cracks",
    label: "New concrete / no visible cracks",
    description: "The slab appears newer or has little to no visible cracking.",
    icon: <IconSlabClean />,
  },
  {
    value: "average_cracking",
    label: "Average cracking",
    description: "A few typical hairline or moderate cracks are visible.",
    icon: <IconSlabModerateCracks />,
  },
  {
    value: "excessive_cracking",
    label: "Excessive cracking",
    description: "Numerous, wider, or more involved cracks are visible.",
    icon: <IconSlabHeavyCracks />,
  },
];

export interface ConcreteStepProps {
  initialValue: ConcreteCondition | null;
  onNext: (value: ConcreteCondition) => void;
  onBack: () => void;
}

export function ConcreteStep({ initialValue, onNext, onBack }: ConcreteStepProps) {
  const [selected, setSelected] = useState<ConcreteCondition | null>(initialValue);
  const { select: advance, cancel } = useAutoAdvance<ConcreteCondition>(onNext);

  function handleSelect(value: ConcreteCondition) {
    setSelected(value);
    advance(value);
  }

  return (
    <div>
      <StepHeading>How would you describe the concrete?</StepHeading>
      <fieldset className="space-y-3">
        <legend className="sr-only">How would you describe the concrete?</legend>
        {OPTIONS.map((option) => (
          <AnswerCard
            key={option.value}
            name="concrete-condition"
            value={option.value}
            label={option.label}
            description={option.description}
            icon={option.icon}
            checked={selected === option.value}
            onSelect={(value) => handleSelect(value as ConcreteCondition)}
          />
        ))}
      </fieldset>
      <StepNav
        onBack={onBack}
        canNext={selected !== null}
        onNext={() => {
          if (selected === null) return;
          cancel();
          onNext(selected);
        }}
      />
    </div>
  );
}
