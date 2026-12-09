import { useEffect, useState, type ReactNode } from 'react';
import { useRevealOnTour } from '../../tutorial';
import { Icon, IconButton, Popover, Slider, Toggle } from '../../ui-kit';
import { REVEAL_MASK_DISPLAY } from '../tutorial/revealIds';
import './maskDisplayControl.css';

interface MaskDisplayControlProps {
  hasLabels: boolean; // the labels could be read; without them the overlay is off (R20)
  overlay: boolean;
  onOverlayChange(on: boolean): void;
  opacity: number; // the app preference maskOverlayOpacity (R18)
  onOpacityChange(opacity: number): void;
  /** Why the button is off while a projection set is open (R17); null while it works. An open popover closes. */
  lockedReason: string | null;
  /** The Material Masks controls, drawn under the opacity slider. */
  controls: ReactNode;
}

export const SET_OPEN_REASON = 'Exit the projection to edit the material masks.';
const NO_MASKS = 'There are no masks yet. Bake masks first.';

/**
 * Mask-mode R17, R18, R20: the Material Masks button and its Mask display popover. A click opens it and a click while it is open closes it; Escape closes it and a click
 * elsewhere does not, so the camera stays draggable. While a projection set is open the button is disabled and the popover closes. It is drawn when the project has a masks
 * record; if the labels cannot be read the overlay switch is off with a reason (R20).
 */
export function MaskDisplayControl({ hasLabels, overlay, onOverlayChange, opacity, onOpacityChange, lockedReason, controls }: MaskDisplayControlProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (lockedReason !== null) setOpen(false);
  }, [lockedReason]);
  useRevealOnTour(REVEAL_MASK_DISPLAY, { open: () => setOpen(true), close: () => setOpen(false), isReady: () => open && lockedReason === null && hasLabels });
  const trigger = (
    <IconButton
      testId="viewport-masks"
      tutorial="masks-button"
      label="Material Masks"
      icon={<Icon name="masks" />}
      expanded={open}
      disabled={lockedReason !== null}
      {...(lockedReason === null ? {} : { disabledReason: lockedReason })}
      onClick={() => setOpen(!open)}
    />
  );
  return (
    <Popover open={open && lockedReason === null} onClose={() => setOpen(false)} closeOnOutsideClick={false} label="Mask display" trigger={trigger}>
      <div className="mask-display" data-tutorial="mask-display">
        <Toggle label="Mask overlay" checked={overlay && hasLabels} onChange={onOverlayChange} disabled={!hasLabels} hint={hasLabels ? 'Colours each material component on the model so you can see the masks.' : NO_MASKS} />
        <Slider label="Overlay opacity" hint="How strongly the mask colours cover the model." layout="row" value={opacity} min={0} max={1} step={0.01} format={(value) => value.toFixed(2)} onChange={onOpacityChange} />
        {hasLabels ? controls : null}
      </div>
    </Popover>
  );
}
