import { Info } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

/** A small ⓘ button that shows an explanation underneath only when tapped. */
export default function InfoTip({ children, label = 'Giải thích' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className={`info-button ${open ? 'open' : ''}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => {
          e.preventDefault();
          setOpen(!open);
        }}
      >
        <Info size={16} />
      </button>
      {open && (
        <span id={id} className="info-bubble" role="note">
          {children}
        </span>
      )}
    </>
  );
}
