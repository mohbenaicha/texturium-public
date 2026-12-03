import { parseTutorialText, WelcomeFrame } from '@shared/tutorial';
import { Icon } from '@shared/ui-kit';
import { buildAgentSetupPrompt } from './agentSetupPrompt';
import { GITHUB_URL, WEB_APP_URL, WELCOME_LINKS } from './welcomeLinks';
import welcomeSource from './welcome-text.md?raw';

const TEXTS = parseTutorialText(welcomeSource);

interface WelcomeDialogProps {
  open: boolean;
  onStartTour: () => void;
  onGenerateMaterial: () => void;
  onClose: () => void; // Esc
}

/** Tutorial R14-R16: pbrtopia's first-launch welcome: its words, its links and its agent instructions in the shared frame. */
export function WelcomeDialog({ open, onStartTour, onGenerateMaterial, onClose }: WelcomeDialogProps): React.JSX.Element {
  return (
    <WelcomeFrame
      open={open}
      texts={TEXTS}
      partsBeforeLinks={['what', 'needs', 'where']}
      partsAfterLinks={['privacy']}
      markupLinks={WELCOME_LINKS}
      links={
        <>
          <a className="welcome__link" href={WEB_APP_URL} target="_blank" rel="noopener noreferrer">www.pbrtopia.com</a>
          <a className="welcome__link" href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
            <Icon name="github" size={18} />
            GitHub
          </a>
        </>
      }
      agentPrompt={buildAgentSetupPrompt(GITHUB_URL)}
      secondaryLabel="Generate material"
      onStartTour={onStartTour}
      onSecondary={onGenerateMaterial}
      onClose={onClose}
    />
  );
}
