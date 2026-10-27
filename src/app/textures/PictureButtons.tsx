import { Icon, IconButton } from '../../ui-kit';

/** One over-picture button: disabled when it has a reason. */
export interface PictureAction {
  label: string; // "Apply Material 1 albedo": the accessible name and the tooltip
  onClick: () => void;
  disabledReason?: string;
}

interface PictureButtonsProps {
  apply?: PictureAction;
  download?: PictureAction;
  remove?: PictureAction;
}

// Textures R6: Apply, Download and Delete over the top-right corner of a picture. A picture that has no such action simply has no such button.
export function PictureButtons({ apply, download, remove }: PictureButtonsProps): React.JSX.Element {
  const button = (action: PictureAction | undefined, icon: 'apply' | 'download' | 'trash'): React.JSX.Element | null =>
    action === undefined ? null : <IconButton label={action.label} icon={<Icon name={icon} size={16} />} disabled={action.disabledReason !== undefined} {...(action.disabledReason === undefined ? {} : { disabledReason: action.disabledReason })} onClick={action.onClick} />;
  return (
    <div className="textures-tab__buttons">
      {button(apply, 'apply')}
      {button(download, 'download')}
      {button(remove, 'trash')}
    </div>
  );
}
