import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { forgetOpenProject } from '../../shell';
import { closeReveal, createTourSeenStorage, isRevealReady, openReveal, parseTutorialText, TourController, TourLayer, WelcomeFrame } from '../../tutorial';
import type { ProjectStore } from '../../projects/ProjectStore';
import { Icon } from '../../ui-kit';
import { buildAgentSetupPrompt } from './agentSetupPrompt';
import { findDemoProjectId, seedDemoProject, type DemoImport } from './demoProject';
import { createProjectionTourStage } from './projectionTourStage';
import { NEED_ENV_KEYS, REVEAL_NEW_PROJECT } from './revealIds';
import { TUTORIAL_SECTIONS } from './tutorialSteps';
import { GITHUB_URL, WEB_APP_URL, WELCOME_LINKS } from './welcomeLinks';
import tutorialSource from './tutorial-text.md?raw';
import welcomeSource from './welcome-text.md?raw';

/** Where the "seen" flag is kept (app/tutorial R1). */
export const TUTORIAL_SEEN_KEY = 'texturium.tutorial.done';

const WELCOME_TEXTS = parseTutorialText(welcomeSource);
const AGENT_SETUP_PROMPT_TEXT = buildAgentSetupPrompt(GITHUB_URL);

export interface TutorialLauncher {
  start(): void;
}

const NO_TUTORIAL: TutorialLauncher = { start: () => undefined };
const LauncherContext = createContext<TutorialLauncher>(NO_TUTORIAL);

/** The Tutorial buttons start the tour through this. */
export const useTutorialLauncher = (): TutorialLauncher => useContext(LauncherContext);

interface ProjectionTutorialProps {
  store: ProjectStore;
  onList: boolean; // the project list is the route showing: the welcome may come up
  importDemo: DemoImport;
  onDemoImported: () => void; // the project list is read again
  envKeysOffered: () => boolean;
  children: ReactNode;
}

/** app/tutorial R1, R2: owns the tour and the first-launch welcome, imports the demo project once and draws the tour's layer. */
export function ProjectionTutorial({ store, onList, importDemo, onDemoImported, envKeysOffered, children }: ProjectionTutorialProps): React.JSX.Element {
  const importing = useRef(true); // until the first-start import has been looked at
  const latest = useRef({ importDemo, onDemoImported, envKeysOffered });
  latest.current = { importDemo, onDemoImported, envKeysOffered };
  const seeded = useRef(false);
  const [failures, setFailures] = useState<string[]>([]);

  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    void seedDemoProject((zip) => latest.current.importDemo(zip))
      .then((lines) => {
        setFailures(lines);
        latest.current.onDemoImported();
      })
      .finally(() => {
        importing.current = false;
      });
  }, []);

  const seen = useMemo(() => createTourSeenStorage(TUTORIAL_SEEN_KEY), []);
  const controller = useMemo(
    () =>
      new TourController({
        sections: TUTORIAL_SECTIONS,
        texts: parseTutorialText(tutorialSource),
        stage: createProjectionTourStage({
          findDemoId: () => findDemoProjectId(store, () => importing.current),
          hasNeed: (need) => need !== NEED_ENV_KEYS || latest.current.envKeysOffered(),
          currentHash: () => window.location.hash,
          goTo: (hash) => {
            window.location.hash = hash;
          },
          forgetOpenProject: () => forgetOpenProject(store),
          openReveal,
          closeReveal,
          isRevealReady,
        }),
      }),
    [store],
  );
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const launcher = useMemo<TutorialLauncher>(
    () => ({
      start: () => {
        setWelcomeOpen(false); // the welcome and the tour are never both on screen
        controller.start();
      },
    }),
    [controller],
  );
  useEffect(() => {
    if (!onList || seen.read()) return;
    seen.write(); // saved the moment the welcome shows, whatever happens next
    setWelcomeOpen(true);
  }, [onList, seen]);

  return (
    <LauncherContext.Provider value={launcher}>
      {children}
      {failures.map((failure) => (
        <p key={failure} role="alert" className="saved-sets__error">The tutorial project could not be imported. {failure}</p>
      ))}
      <WelcomeFrame
        open={welcomeOpen}
        texts={WELCOME_TEXTS}
        partsBeforeLinks={['what', 'needs', 'where']}
        partsAfterLinks={['privacy']}
        markupLinks={WELCOME_LINKS}
        links={
          <>
            <a className="welcome__link" href={WEB_APP_URL} target="_blank" rel="noopener noreferrer">www.texturium.com</a>
            <a className="welcome__link" href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
              <Icon name="github" size={18} />
              GitHub
            </a>
          </>
        }
        agentPrompt={AGENT_SETUP_PROMPT_TEXT}
        secondaryLabel="New project"
        onStartTour={launcher.start}
        onSecondary={() => {
          setWelcomeOpen(false);
          openReveal(REVEAL_NEW_PROJECT);
        }}
        onClose={() => setWelcomeOpen(false)}
      />
      <TourLayer controller={controller} />
    </LauncherContext.Provider>
  );
}
