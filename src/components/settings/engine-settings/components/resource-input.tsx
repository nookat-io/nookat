import { useState } from 'react';
import { Input } from '../../../ui/input';
import { cn } from '../../../../lib/utils';

interface ResourceInputProps {
  id: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  className?: string;
  describedBy?: string;
  disabled?: boolean;
}

export const ResourceInput = ({
  id,
  value,
  min,
  max,
  onChange,
  className,
  disabled = false,
  describedBy,
}: ResourceInputProps) => {
  const [typedText, setTypedText] = useState<string | null>(null);
  const withinRange = (number: number) => Math.min(max, Math.max(min, number));

  return (
    <Input
      id={id}
      type="number"
      aria-describedby={describedBy}
      min={min}
      max={max}
      value={typedText ?? value}
      onChange={e => {
        setTypedText(e.target.value);
        const typedNumber = parseInt(e.target.value, 10);
        if (!Number.isNaN(typedNumber)) {
          onChange(typedNumber);
        }
      }}
      onBlur={() => {
        setTypedText(null);
        if (withinRange(value) !== value) {
          onChange(withinRange(value));
        }
      }}
      disabled={disabled}
      className={cn('w-24 text-right tabular-nums', className)}
    />
  );
};
