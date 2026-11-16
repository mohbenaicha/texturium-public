import { useEffect, useRef } from 'react';
import './ProjectionsTab.css';

interface LayerCardProps {
  layer: number;
  name: string;
  pictureUrl: string | null;
  active: boolean;
  disabled: boolean;
  weights?: ImageBitmap | undefined; // the layer's weight picture, only while the card is hovered or focused (R36)
  onPress: () => void;
  onRest: () => void; // the pointer or focus came to the card
  onLeave: () => void;
}

// R4, R19, R36: one layer's picture as a button: it switches the layer (and flashes it); the gold outline of an active layer is the
// stylesheet's; the weight picture is drawn over it while it is hovered or focused.
export function LayerCard({ layer, name, pictureUrl, active, disabled, weights, onPress, onRest, onLeave }: LayerCardProps): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (weights) canvas.current?.getContext('2d')?.drawImage(weights, 0, 0);
  }, [weights]);
  return (
    <button
      type="button"
      className="layer-card"
      aria-pressed={active}
      aria-label={`Layer ${layer + 1} ${name}`}
      disabled={disabled}
      onClick={onPress}
      onPointerEnter={onRest}
      onPointerLeave={onLeave}
      onFocus={onRest}
      onBlur={onLeave}
    >
      {pictureUrl === null ? <span className="layer-card__picture" /> : <img className="layer-card__picture" src={pictureUrl} alt="" draggable={false} />}
      {weights && <canvas ref={canvas} className="layer-card__weights" width={weights.width} height={weights.height} aria-hidden="true" />}
      <span className="layer-card__label">
        <span className="layer-card__number">{layer + 1}</span>
        <span className="layer-card__name">{name}</span>
      </span>
    </button>
  );
}
