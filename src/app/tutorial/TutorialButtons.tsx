import { Button, Icon, IconButton } from '../../ui-kit';
import { useTutorialLauncher } from './ProjectionTutorial';

const HINT = 'Walks you through the app, one step at a time.';

/** app/tutorial R1: the project view's top bar button; off while the tour could not leave the project. */
export function TutorialButton({ disabledReason }: { disabledReason: string | null }): React.JSX.Element {
  const { start } = useTutorialLauncher();
  return <IconButton label="Tutorial" hint={HINT} icon={<Icon name="help" />} disabled={disabledReason !== null} {...(disabledReason === null ? {} : { disabledReason })} onClick={start} />;
}

/** The same start on the project list, which has no top bar. */
export function TutorialListButton(): React.JSX.Element {
  const { start } = useTutorialLauncher();
  return (
    <Button icon={<Icon name="help" size={26} />} title={HINT} onClick={start}>
      Tutorial
    </Button>
  );
}
