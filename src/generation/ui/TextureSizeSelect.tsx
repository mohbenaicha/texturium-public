import { describeTextureSizeRisk, listTextureSizes, type TextureSize } from '../../textureSize/textureSize';
import { Select } from '../../ui-kit';

interface TextureSizeSelectProps {
  value: TextureSize;
  maxTextureSize: number; // the device's; larger sizes are not offered
  onChange: (size: TextureSize) => void;
}

const LABELS: Record<TextureSize, string> = { 512: '512 px', 1024: '1K (1024 px)', 2048: '2K (2048 px)', 4096: '4K (4096 px)', 8192: '8K (8192 px)' };

// Projects R18: the project's texture size, with its warning. Used by the New project dialog and the Generate UV dialog.
export function TextureSizeSelect({ value, maxTextureSize, onChange }: TextureSizeSelectProps): React.JSX.Element {
  const risk = describeTextureSizeRisk(value);
  return (
    <>
      <Select
        label="Texture size"
        title="The side of every texture map of this project."
        options={listTextureSizes(maxTextureSize).map((size) => ({ value: String(size), label: LABELS[size] }))}
        value={String(value)}
        onChange={(next) => onChange(Number(next) as TextureSize)}
      />
      {risk !== null && <p role="alert">{risk}</p>}
    </>
  );
}
