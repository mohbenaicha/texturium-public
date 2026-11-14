import { Tooltip } from '../../../ui-kit';
import './ProjectionsTab.css';

interface LayerRowProps {
  layer: number;
  name: string;
  thumbnailUrl: string | null;
  active: boolean;
  value: number;
  disabled: boolean;
  unassigned?: boolean; // custom R22: the layer's camera has no image, so the row is dimmed and does nothing
  onToggle: () => void;
}

export const NO_IMAGE_HINT = 'No image for this view';

const clampUnit =(value: number): number => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

// R4, R19: one projection layer: number, thumbnail (a plain box when there is no picture), name and active dot in a button that switches
// the layer, and beside it the layer's weight as a bar with its value to two decimals.
export function LayerRow({ layer, name, thumbnailUrl, active, value, disabled, unassigned = false, onToggle }: LayerRowProps): React.JSX.Element {
  const weight = clampUnit(value);
  const toggle = (
    <button type="button" className="layer-row__toggle" aria-pressed={active} disabled={disabled || unassigned} onClick={onToggle}>
      <span className="layer-row__number">{layer + 1}</span>
      {thumbnailUrl === null ? (
        <span className="layer-row__thumbnail" data-testid="layer-thumbnail-placeholder" />
      ) : (
        <img className="layer-row__thumbnail" src={thumbnailUrl} alt="" />
      )}
      <span className="layer-row__name">{name}</span>
      <span className="layer-row__dot" data-active={active ? 'true' : undefined} aria-hidden="true" />
    </button>
  );
  return (
    <li className="layer-row" data-unassigned={unassigned ? 'true' : undefined}>
      {unassigned ? <Tooltip heading={name} text={NO_IMAGE_HINT}><span className="layer-row__tip">{toggle}</span></Tooltip> : toggle}
      <span className="layer-row__meter" role="meter" aria-label={`${name} weight`} aria-valuemin={0} aria-valuemax={1} aria-valuenow={weight}>
        <span className="layer-row__bar" style={{ width: `${weight * 100}%` }} aria-hidden="true" />
        {weight.toFixed(2)}
      </span>
    </li>
  );
}
