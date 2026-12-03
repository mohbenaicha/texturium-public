import { useState } from 'react';
import { DEFAULT_TEXTURE_SIZE, listTextureSizes, type TextureSize } from '../../textureSize/textureSize';
import { Button, Dialog, TextInput } from '../../ui-kit';
import { TextureSizeSelect } from './TextureSizeSelect';

// The unwrap options the user picks (engine R46). The engine's UnwrapOptions has the same two fields; generation does not import the engine.
export interface UvOptions {
  resolution: TextureSize; // also the project's texture size (projects R18)
  paddingTexels: number;
}

interface UvOptionsDialogProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: (options: UvOptions) => void;
  notice?: string; // what the unwrap will do beyond the options, e.g. that hidden parts are shown (mesh edit R32)
  textureSizePx?: TextureSize; // the project's size, preselected
  maxTextureSize?: number; // the device's; larger sizes are not offered
}

const UNKNOWN_DEVICE_MAX = 4096;
const MAX_PADDING = 64;
const PADDING_ERROR = `Enter a whole number from 0 to ${MAX_PADDING}.`;

const parsePadding = (text: string): number | null => {
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value <= MAX_PADDING ? value : null;
};

function UvOptionsForm({ onCancel, onConfirm, notice, textureSizePx = DEFAULT_TEXTURE_SIZE, maxTextureSize = UNKNOWN_DEVICE_MAX }: Omit<UvOptionsDialogProps, 'open'>): React.JSX.Element {
  const [chosen, setChosen] = useState(textureSizePx);
  const [padding, setPadding] = useState('3');
  const parsed = parsePadding(padding);
  const offered = listTextureSizes(maxTextureSize);
  const resolution = offered.includes(chosen) ? chosen : (offered[offered.length - 1] ?? DEFAULT_TEXTURE_SIZE);
  return (
    <Dialog
      open
      title="Generate UV"
      onClose={onCancel}
      closeOnOutsideClick={false}
      actions={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" disabled={parsed === null} onClick={() => parsed !== null && onConfirm({ resolution, paddingTexels: parsed })}>Generate UV</Button>
        </>
      }
    >
      {notice !== undefined && <p>{notice}</p>}
      <TextureSizeSelect value={resolution} maxTextureSize={maxTextureSize} onChange={setChosen} />
      <TextInput label="Padding (texels)" tip="The gap left around each UV island so colours do not bleed across seams." value={padding} onChange={setPadding} {...(parsed === null ? { error: PADDING_ERROR } : {})} />
    </Dialog>
  );
}

// R15: the options asked before the unwrap runs. The form is mounted only while open, so every opening starts from the project's size and 3 texels.
export function UvOptionsDialog({ open, ...form }: UvOptionsDialogProps): React.JSX.Element | null {
  return open ? <UvOptionsForm {...form} /> : null;
}
