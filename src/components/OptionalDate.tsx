import { X } from 'lucide-react';

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** A date that can be left empty: iPhone's date picker has no way to clear, so there is a ✕. */
export default function OptionalDate({ label, value, onChange }: Props) {
  return (
    <label>
      {label}
      <span className="date-field">
        <input type="date" value={value} onChange={(e) => onChange(e.target.value)} />
        {value && (
          <button type="button" className="icon-button" aria-label={`Xoá ${label.toLowerCase()}`} onClick={() => onChange('')}>
            <X size={16} />
          </button>
        )}
      </span>
    </label>
  );
}
