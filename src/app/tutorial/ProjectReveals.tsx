import { generateStore } from '../../generation';
import { useRevealOnTour } from '../../tutorial';
import type { SetKind } from '../../projects/records/savedSetRecord';
import type { ProjectionHost } from '../host/useProjectionHost';
import type { NormalReauthorView } from '../normal/useNormalReauthor';
import type { useShellPanels } from '../useShellPanels';
import * as show from './revealIds';

type Shell = Pick<ReturnType<typeof useShellPanels>, 'leftTab' | 'setLeftTab'>;
type Tab = Shell['leftTab'];

interface ProjectRevealsProps {
  shell: Shell;
  host: Pick<ProjectionHost, 'rows' | 'open' | 'entering' | 'disabledReason' | 'enter' | 'leave'>;
  setup: { open: boolean; show(): void; close(): void } | null; // null until the setup can be opened
  normal: Pick<NormalReauthorView, 'rows' | 'panelOpen' | 'preview' | 'enter' | 'session'>;
}

function TabReveal({ id, tab, shell }: { id: string; tab: Tab; shell: Shell }): null {
  useRevealOnTour(id, { open: () => shell.setLeftTab(tab), close: () => undefined });
  return null;
}

function SetReveal({ id, kind, host }: { id: string; kind: SetKind; host: ProjectRevealsProps['host'] }): null {
  useRevealOnTour(id, {
    open: () => {
      const row = host.rows.find((entry) => entry.ok && entry.set.kind === kind);
      if (row?.ok === true && host.open === null) void host.enter(row.set.id);
    },
    close: async () => {
      if (host.open !== null) await host.leave('exit'); // the set's ordinary Exit
    },
    isReady: () => host.open?.set.kind === kind && !host.entering,
  });
  return null;
}

function SetupReveal({ setup }: { setup: NonNullable<ProjectRevealsProps['setup']> }): null {
  useRevealOnTour(show.REVEAL_SETUP, {
    open: () => {
      generateStore.getState().setMode('custom');
      setup.show();
    },
    close: () => {
      generateStore.getState().setMode('standard'); // as Cancel does, never Confirm (app/tutorial R8)
      setup.close();
    },
    isReady: () => setup.open,
  });
  return null;
}

function NormalReveal({ normal }: { normal: ProjectRevealsProps['normal'] }): null {
  useRevealOnTour(show.REVEAL_NORMAL_PANEL, {
    open: () => {
      const row = normal.rows[0];
      if (row !== undefined && !normal.panelOpen) normal.enter(row.pictureId);
    },
    close: () => normal.session.close(),
    isReady: () => normal.panelOpen && normal.preview !== null,
  });
  return null;
}

/**
 * What the tour may open inside a project (app/tutorial R4). A reveal is drawn only once it can work, so the stage waits for it. An owner stays drawn while what it
 * opened is up, so it can close it.
 */
export function ProjectReveals({ shell, host, setup, normal }: ProjectRevealsProps): React.JSX.Element {
  const canEnter = (kind: SetKind): boolean => host.open?.set.kind === kind || (host.open === null && host.disabledReason === null && host.rows.some((row) => row.ok && row.set.kind === kind));
  return (
    <>
      <TabReveal id={show.REVEAL_TAB_MATERIALS} tab="textures" shell={shell} />
      <TabReveal id={show.REVEAL_TAB_UV} tab="uv" shell={shell} />
      <TabReveal id={show.REVEAL_TAB_PROJECTIONS} tab="projections" shell={shell} />
      {canEnter('albedo') && <SetReveal id={show.REVEAL_SET_ALBEDO} kind="albedo" host={host} />}
      {canEnter('mask') && <SetReveal id={show.REVEAL_SET_MASKS} kind="mask" host={host} />}
      {setup !== null && <SetupReveal setup={setup} />}
      {(normal.panelOpen || normal.rows.some((row) => row.disabledReason === null)) && <NormalReveal normal={normal} />}
    </>
  );
}
