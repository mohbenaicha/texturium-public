// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PackageCache } from '../../../src/modelPackage/packageCache';
import type { SetImages } from '../../../src/projection/engine';
import { UPSCALE_MODEL_FILE, UPSCALE_PACKAGE_FILES } from '../../../src/upscale/upscalePackage';
import type { UpscaleDeps, UpscaleOutcome } from '../../../src/upscale/upscaleSetImages';
import { useUpscalePrompt, type UpscalePrompt } from '../../../src/upscale/ui/useUpscalePrompt';

afterEach(cleanup);

const images = { sizes: [], open: vi.fn() } as unknown as SetImages;
const larger = { sizes: [], open: vi.fn() } as unknown as SetImages;
const done: UpscaleOutcome = { ok: true, images: larger };

function cacheHolding(urls: string[]): PackageCache {
  return { match: async (url) => (urls.includes(url) ? new Response('x') : undefined), put: async () => undefined };
}

function mount(options: { stored?: string[]; download?: ReturnType<typeof vi.fn>; run?: ReturnType<typeof vi.fn>; openCache?: () => Promise<PackageCache> } = {}) {
  const download = options.download ?? vi.fn(async () => ({ ok: true as const }));
  const run = options.run ?? vi.fn(async () => done);
  const openCache = options.openCache ?? (async () => cacheHolding(options.stored ?? UPSCALE_PACKAGE_FILES.map((file) => file.url)));
  const holder: { current: UpscalePrompt | null } = { current: null };
  function Harness() {
    holder.current = useUpscalePrompt({ openCache, download: download as never, run: run as never });
    return <>{holder.current.dialog}</>;
  }
  const view = render(<Harness />);
  return { holder, download, run, view };
}

const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); });
const click = (name: string) => act(async () => { await userEvent.setup().click(screen.getByRole('button', { name })); });

async function start<T>(work: () => Promise<T>): Promise<{ value: () => T | undefined }> {
  let value: T | undefined;
  void work().then((result) => { value = result; });
  await settle();
  return { value: () => value };
}

describe('the upscale prompt (upscale R4, R5, R8, R9)', () => {
  it('TestR4_with_the_files_stored_nothing_is_asked', async () => {
    const { holder, download } = mount();
    const ensured = await start(() => holder.current!.ensurePackage());
    expect(ensured.value()).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(download).not.toHaveBeenCalled();
  });

  it('TestR4_the_question_states_the_missing_size_only_and_downloads_only_those', async () => {
    const runtime = UPSCALE_PACKAGE_FILES.find((file) => file.id === 'runtime')!;
    const { holder, download } = mount({ stored: [runtime.url] });
    const ensured = await start(() => holder.current!.ensurePackage());
    expect(screen.getByRole('dialog', { name: 'Download the upscaling model?' }).textContent).toContain('67.1 MB');
    expect(download).not.toHaveBeenCalled();
    await click('Download');
    expect(download.mock.calls[0]![0]).toMatchObject({ files: [UPSCALE_MODEL_FILE] });
    expect(ensured.value()).toBe(true);
  });

  it('TestR4_cancel_in_the_question_refuses_and_asks_again_next_time', async () => {
    const { holder, download } = mount({ stored: [] });
    const first = await start(() => holder.current!.ensurePackage());
    await click('Cancel');
    expect(first.value()).toBe(false);
    await start(() => holder.current!.ensurePackage());
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(download).not.toHaveBeenCalled();
  });

  it('TestR4_cancel_during_the_download_refuses', async () => {
    const download = vi.fn((_deps: unknown, options: { signal: AbortSignal }) => new Promise((resolve) => options.signal.addEventListener('abort', () => resolve({ ok: false, reason: 'aborted' }))));
    const { holder } = mount({ stored: [], download });
    const ensured = await start(() => holder.current!.ensurePackage());
    await click('Download');
    await click('Cancel');
    expect(ensured.value()).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('TestR4_a_failed_download_says_so_and_refuses_on_close', async () => {
    const { holder } = mount({ stored: [], download: vi.fn(async () => ({ ok: false, reason: 'failed' })) });
    const ensured = await start(() => holder.current!.ensurePackage());
    await click('Download');
    expect(screen.getByRole('dialog').textContent).toContain('could not be downloaded');
    await click('Close');
    expect(ensured.value()).toBe(false);
  });

  it('TestR4_where_nothing_can_be_stored_it_says_so_and_refuses', async () => {
    const { holder } = mount({ openCache: async () => { throw new Error('no caches'); } });
    const ensured = await start(() => holder.current!.ensurePackage());
    expect(screen.getByRole('dialog').textContent).toContain('could not be downloaded');
    await click('Close');
    expect(ensured.value()).toBe(false);
  });

  it('TestR5_a_refused_question_does_not_upscale_or_bake', async () => {
    const { holder, run } = mount({ stored: [] });
    const upscaled = await start(() => holder.current!.upscale(images));
    await click('Cancel');
    expect(upscaled.value()).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it('TestR8_the_dialog_shows_which_image_and_how_far_and_gives_the_new_images', async () => {
    let finish: (outcome: UpscaleOutcome) => void = () => undefined;
    const run = vi.fn((_images: SetImages, deps: UpscaleDeps) => {
      deps.onProgress!({ image: 2, count: 3, fraction: 0.5 });
      return new Promise<UpscaleOutcome>((resolve) => { finish = resolve; });
    });
    const { holder } = mount({ run });
    const upscaled = await start(() => holder.current!.upscale(images));
    expect(screen.getByRole('dialog', { name: 'Upscaling images' }).textContent).toContain('Image 2 of 3');
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('0.5');
    await act(async () => finish(done));
    expect(upscaled.value()).toEqual({ images: larger });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('TestR8_cancel_while_upscaling_aborts_and_bakes_nothing', async () => {
    const run = vi.fn((_images: SetImages, deps: UpscaleDeps) => new Promise<UpscaleOutcome>((resolve) => deps.signal!.addEventListener('abort', () => resolve({ ok: false, reason: 'aborted' }))));
    const { holder } = mount({ run });
    const upscaled = await start(() => holder.current!.upscale(images));
    await click('Cancel');
    expect(upscaled.value()).toBeNull();
  });

  it('TestR8_leaving_the_view_aborts_the_work', async () => {
    let signal: AbortSignal | undefined;
    const run = vi.fn((_images: SetImages, deps: UpscaleDeps) => { signal = deps.signal; return new Promise<UpscaleOutcome>(() => undefined); });
    const { holder, view } = mount({ run });
    await start(() => holder.current!.upscale(images));
    view.unmount();
    expect(signal!.aborted).toBe(true);
  });

  it('TestR8_leaving_while_the_files_are_checked_starts_nothing', async () => {
    let opened: (cache: PackageCache) => void = () => undefined;
    const { holder, run, view } = mount({ openCache: () => new Promise((resolve) => { opened = resolve; }) });
    const upscaled = await start(() => holder.current!.upscale(images));
    view.unmount();
    opened(cacheHolding(UPSCALE_PACKAGE_FILES.map((file) => file.url)));
    await settle();
    expect(run).not.toHaveBeenCalled();
    expect(upscaled.value()).toBeNull();
  });

  it('TestR4_the_download_shows_how_much_has_arrived', async () => {
    const download = vi.fn((_deps: unknown, options: { onProgress: (progress: { loaded: number; total: number }) => void }) => {
      options.onProgress({ loaded: 12_000_000, total: 88_700_000 });
      return new Promise(() => undefined);
    });
    const { holder } = mount({ stored: [], download });
    await start(() => holder.current!.ensurePackage());
    await click('Download');
    expect(screen.getByRole('dialog').textContent).toContain('12.0 of 88.7 MB');
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('12000000');
  });

  it('TestR9_a_failure_offers_a_plain_bake_or_cancel', async () => {
    const { holder } = mount({ run: vi.fn(async () => ({ ok: false, reason: 'failed', message: 'no WebGPU' })) });
    const plain = await start(() => holder.current!.upscale(images));
    expect(screen.getByRole('dialog', { name: 'Upscaling failed' }).textContent).toContain('no WebGPU');
    expect(plain.value()).toBeUndefined();
    await click('Bake without upscaling');
    expect(plain.value()).toEqual({});
    const cancelled = await start(() => holder.current!.upscale(images));
    await click('Cancel');
    expect(cancelled.value()).toBeNull();
  });
});
