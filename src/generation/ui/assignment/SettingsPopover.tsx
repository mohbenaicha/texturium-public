import { useRef, useState, type ReactNode } from 'react';
import { useDismiss } from '../../../ui-kit';
import './SettingsPopover.css';

/** Custom R55: the words of a card's settings line. */
export function describeCardSettings(modelName: string, resolutionKey: string, quality: string | null): string[] {
  return [modelName === '' ? 'No model' : modelName, resolutionKey, ...(quality === null ? [] : [quality])];
}

interface SettingsPopoverProps {
  name: string; // "Image 2", "Auxiliary": names the line and the popover
  summary: readonly string[];
  children: ReactNode; // the fields, built only while the popover is open
}

/** Custom R55: one line of plain text that opens a popover above it with the fields, while the pointer or the focus is inside. */
export function SettingsPopover({ name, summary, children }: SettingsPopoverProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLButtonElement>(null);
  const hovered = useRef(false);
  const refocusing = useRef(false); // Escape puts the focus back on the line, which must not reopen the popover
  const holdsFocus = (): boolean => region.current?.contains(document.activeElement) === true;

  useDismiss(open, region, () => {
    if (holdsFocus() && document.activeElement !== line.current) {
      refocusing.current = true;
      line.current?.focus();
      refocusing.current = false;
    }
    setOpen(false);
  });

  return (
    <div
      className="setup-settings"
      data-tutorial="setup-settings"
      ref={region}
      onPointerEnter={() => {
        hovered.current = true;
        setOpen(true);
      }}
      onPointerLeave={() => {
        hovered.current = false;
        if (!holdsFocus()) setOpen(false);
      }}
      onFocus={() => !refocusing.current && setOpen(true)}
      onBlur={(event) => {
        if (!hovered.current && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button type="button" className="setup-settings__line" ref={line} aria-label={`${name} settings`} aria-expanded={open} onClick={() => setOpen(true)}>
        {summary.join(' | ')}
      </button>
      {open && (
        <div className="setup-settings__panel" role="group" aria-label={`${name} settings fields`}>
          {children}
        </div>
      )}
    </div>
  );
}
