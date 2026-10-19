import './ProjectionsTab.css';

export interface LayerRowProps {
  layer: number;
  name: string;
  thumbnailUrl: string | null;
  active: boolean;
  value: number;
  disabled: boolean;
  onToggle: () => void;
}

const clampUnit = (value: number): number => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

// R4, R19: one projection layer: number, thumbnail (a plain box when there is no picture), name and active dot in a button that switches
// the layer, and beside it the layer's weight as a bar with its value to two decimals.
export function LayerRow({ layer, name, thumbnailUrl, active, value, disabled, onToggle }: LayerRowProps): React.JSX.Element {
  const weight = clampUnit(value);
  return (
    <li className="layer-row">
      <button type="button" className="layer-row__toggle" aria-pressed={active} disabled={disabled} onClick={onToggle}>
        <span className="layer-row__number">{layer + 1}</span>
        {thumbnailUrl === null ? (
          <span className="layer-row__thumbnail" data-testid="layer-thumbnail-placeholder" />
        ) : (
          <img className="layer-row__thumbnail" src={thumbnailUrl} alt="" />
        )}
        <span className="layer-row__name">{name}</span>
        <span className="layer-row__dot" data-active={active ? 'true' : undefined} aria-hidden="true" />
      </button>
      <span className="layer-row__meter" role="meter" aria-label={`${name} weight`} aria-valuemin={0} aria-valuemax={1} aria-valuenow={weight}>
        <span className="layer-row__bar" style={{ width: `${weight * 100}%` }} aria-hidden="true" />
        {weight.toFixed(2)}
      </span>
    </li>
  );
}
