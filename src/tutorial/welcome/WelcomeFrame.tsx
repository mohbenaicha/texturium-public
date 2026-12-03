import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog } from '../../ui-kit';
import { renderInlineMarkup } from '../inlineMarkup';
import type { StepText } from '../tutorialText';
import './welcome.css';

const COPY_FEEDBACK_MS = 2000;
type CopyState = 'idle' | 'copied' | 'failed';
const COPY_LABEL: Record<CopyState, string> = { idle: 'Copy instructions for an agent', copied: 'Copied', failed: 'Copy failed' };

export interface WelcomeFrameProps {
  open: boolean;
  texts: Record<string, StepText>; // `title` is the dialog's title; the part ids are its sections
  partsBeforeLinks: readonly string[];
  partsAfterLinks: readonly string[];
  markupLinks: Readonly<Record<string, string>>; // what `[text](key)` may point to (tutorial R20)
  links: ReactNode;
  agentPrompt: string;
  secondaryLabel: string;
  onStartTour: () => void;
  onSecondary: () => void;
  onClose: () => void; // Esc
}

/** The first-launch welcome both apps draw (tutorial R14-R16): the words in parts, the links, the agent instructions and the two ways in. */
export function WelcomeFrame({ open, texts, partsBeforeLinks, partsAfterLinks, markupLinks, links, agentPrompt, secondaryLabel, onStartTour, onSecondary, onClose }: WelcomeFrameProps): React.JSX.Element | null {
  const [copy, setCopy] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copyInstructions = async (): Promise<void> => {
    let next: CopyState = 'copied';
    try {
      await navigator.clipboard.writeText(agentPrompt);
    } catch {
      next = 'failed'; // a refused or missing clipboard changes nothing else (R16)
    }
    setCopy(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopy('idle'), COPY_FEEDBACK_MS);
  };

  const part = (id: string): ReactNode => {
    const text = texts[id];
    if (text === undefined) return null;
    return (
      <section key={id} className="welcome__part">
        <h3 className="welcome__heading">{text.heading}</h3>
        {text.paragraphs.map((paragraph) => (
          <p key={paragraph} className="welcome__words">{renderInlineMarkup(paragraph, markupLinks)}</p>
        ))}
      </section>
    );
  };

  return (
    <Dialog
      open={open}
      title={texts.title?.heading ?? 'Welcome'}
      size="wide"
      closeOnOutsideClick={false}
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" onClick={onStartTour}>Start with tutorial</Button>
          <Button onClick={onSecondary}>{secondaryLabel}</Button>
        </>
      }
    >
      <div className="welcome">
        {partsBeforeLinks.map(part)}
        <div className="welcome__links">
          {links}
          <Button onClick={() => void copyInstructions()}>{COPY_LABEL[copy]}</Button>
        </div>
        {partsAfterLinks.map(part)}
      </div>
    </Dialog>
  );
}
