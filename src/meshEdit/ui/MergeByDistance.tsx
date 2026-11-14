import { useEffect, useRef, useState } from 'react';
import { Icon, IconButton, Tooltip } from '../../ui-kit';
import { MAX_MERGE_DISTANCE, parseMergeDistance } from '../model/parseMergeDistance';

interface MergeByDistanceProps {
  disabled: boolean;
  onMerge: (distance: number) => void;
}

const DEFAULT_DISTANCE = '0.001';

// R19: the toolbar's merge button and the small panel above it with the distance field and the apply button.
export function MergeByDistance({ disabled, onMerge }: MergeByDistanceProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(DEFAULT_DISTANCE);
  const root = useRef<HTMLDivElement>(null);
  const distance = parseMergeDistance(text);

  useEffect(() => {
    if (!open) return undefined;
    const closeOnOutsidePress = (event: PointerEvent): void => {
      if (event.target instanceof Node && root.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePress);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePress);
  }, [open]);

  const apply = (): void => {
    if (distance === null) return;
    setOpen(false);
    onMerge(distance);
  };

  return (
    <div className="mesh-merge" ref={root}>
      <IconButton label="Merge by distance" icon={<Icon name="merge" />} expanded={open} disabled={disabled} onClick={() => setOpen((was) => !was)} />
      {open && (
        <div
          className="mesh-merge__panel"
          role="group"
          aria-label="Merge by distance"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation(); // R9: here Esc closes the panel; it must not also apply and close the mode
            setOpen(false);
          }}
        >
          <Tooltip heading="Merge distance" text={distance === null ? `Enter a distance from 0 to ${MAX_MERGE_DISTANCE}.` : 'Distance in model units'}>
            <input
              className="ui-text-input"
              aria-label="Merge distance"
              inputMode="decimal"
              value={text}
              autoFocus
              aria-invalid={distance === null ? true : undefined}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') apply();
              }}
            />
          </Tooltip>
          <IconButton label="Apply merge" icon={<Icon name="check" />} disabled={distance === null} disabledReason={`Enter a distance from 0 to ${MAX_MERGE_DISTANCE}.`} onClick={apply} />
        </div>
      )}
    </div>
  );
}
