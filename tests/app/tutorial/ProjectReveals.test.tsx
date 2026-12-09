// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectReveals } from '../../../src/app/tutorial/ProjectReveals';
import { generateStore } from '../../../src/generation';
import { closeReveal, isRevealReady, openReveal } from '../../../src/tutorial';

afterEach(cleanup);

type Props = Parameters<typeof ProjectReveals>[0];
const albedoRow = { ok: true, set: { id: 'set-a', kind: 'albedo' } };

const makeProps = (patch: { host?: object; setup?: object | null; normal?: object } = {}): Props =>
  ({
    shell: { leftTab: 'textures', setLeftTab: vi.fn() },
    host: { rows: [albedoRow], open: null, entering: false, disabledReason: null, enter: vi.fn(async () => undefined), leave: vi.fn(async () => undefined), ...patch.host },
    setup: patch.setup === null ? null : { open: false, show: vi.fn(), close: vi.fn(), ...patch.setup },
    normal: { rows: [], panelOpen: false, preview: null, enter: vi.fn(), session: { close: vi.fn() }, ...patch.normal },
  }) as unknown as Props;

describe('app/tutorial what the tour opens in a project', () => {
  it('TestR4_a_tab_step_only_shows_the_tab', () => {
    const props = makeProps();
    render(<ProjectReveals {...props} />);
    expect(openReveal('tab:uv')).toBe(true);
    expect(props.shell.setLeftTab).toHaveBeenCalledWith('uv');
  });

  it('TestR4_a_set_is_entered_by_its_kind_and_left_by_its_ordinary_exit', async () => {
    const props = makeProps();
    const view = render(<ProjectReveals {...props} />);
    openReveal('set:albedo');
    expect(props.host.enter).toHaveBeenCalledWith('set-a');
    const opened = makeProps({ host: { open: { set: albedoRow.set } } });
    view.rerender(<ProjectReveals {...opened} />);
    await closeReveal('set:albedo');
    expect(opened.host.leave).toHaveBeenCalledWith('exit');
  });

  it('TestR6_a_set_is_ready_only_once_it_is_open_and_no_longer_entering', () => {
    const view = render(<ProjectReveals {...makeProps()} />);
    expect(isRevealReady('set:albedo')).toBe(false);
    view.rerender(<ProjectReveals {...makeProps({ host: { open: { set: albedoRow.set }, entering: true } })} />);
    expect(isRevealReady('set:albedo')).toBe(false);
    view.rerender(<ProjectReveals {...makeProps({ host: { open: { set: albedoRow.set } } })} />);
    expect(isRevealReady('set:albedo')).toBe(true);
  });

  it('TestR6_what_cannot_work_yet_has_no_owner', () => {
    render(<ProjectReveals {...makeProps({ host: { disabledReason: 'The model is loading.' }, setup: null })} />);
    expect(openReveal('set:albedo')).toBe(false);
    expect(openReveal('set:masks')).toBe(false);
    expect(openReveal('setup')).toBe(false);
    expect(openReveal('normal-panel')).toBe(false);
  });

  it('TestR8_the_setup_is_left_as_cancel_leaves_it', () => {
    const props = makeProps();
    render(<ProjectReveals {...props} />);
    openReveal('setup');
    expect(generateStore.getState().mode).toBe('custom');
    expect(props.setup!.show).toHaveBeenCalledTimes(1);
    void closeReveal('setup');
    expect(generateStore.getState().mode).toBe('standard');
    expect(props.setup!.close).toHaveBeenCalledTimes(1);
  });

  it('TestR4_the_normal_panel_opens_the_first_map_and_closes_its_session', () => {
    const props = makeProps({ normal: { rows: [{ pictureId: 'picture-1', disabledReason: null }] } });
    render(<ProjectReveals {...props} />);
    openReveal('normal-panel');
    expect(props.normal.enter).toHaveBeenCalledWith('picture-1');
    void closeReveal('normal-panel');
    expect(props.normal.session.close).toHaveBeenCalledTimes(1);
  });
});
