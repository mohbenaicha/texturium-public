import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { downloadModelFiles } from '../../modelPackage/downloadModelFiles';
import { listMissingFiles, openModelPackageCache, type PackageCache, type PackageFile } from '../../modelPackage/packageCache';
import type { SetImages } from '../../projection/engine';
import { UPSCALE_PACKAGE_FILES } from '../upscalePackage';
import { upscaleSetImages } from '../upscaleSetImages';
import { UpscaleDialog, type UpscaleDialogState } from './UpscaleDialog';

export interface UpscalePrompt {
  /** True once every file is stored, asking and downloading when it must; false after Cancel or a failure. Never rejects. */
  ensurePackage(): Promise<boolean>;
  /** What to bake with: the upscaled images, `{}` for a plain bake the user chose after a failure, or null to bake nothing. Never rejects. */
  upscale(images: SetImages): Promise<{ images?: SetImages } | null>;
  dialog: ReactNode;
}

interface PromptDeps {
  openCache?: () => Promise<PackageCache>;
  download?: typeof downloadModelFiles;
  run?: typeof upscaleSetImages;
}

type Answer = 'download' | 'cancel' | 'plain';

/** Upscale R4, R5, R8, R9: the questions and the progress around the download and the work. One at a time: the dialog is modal. */
export function useUpscalePrompt({ openCache = openModelPackageCache, download = downloadModelFiles, run = upscaleSetImages }: PromptDeps = {}): UpscalePrompt {
  const [state, setState] = useState<UpscaleDialogState | null>(null);
  const answer = useRef<((value: Answer) => void) | null>(null); // what the open question waits for
  const working = useRef<AbortController | null>(null);

  const ask = useCallback((next: UpscaleDialogState): Promise<Answer> => {
    setState(next);
    return new Promise((resolve) => {
      answer.current = resolve;
    });
  }, []);

  const reply = useCallback((value: Answer): void => {
    const resolve = answer.current;
    answer.current = null;
    resolve?.(value);
  }, []);

  const cancel = useCallback((): void => {
    working.current?.abort();
    reply('cancel');
  }, [reply]);

  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      cancel(); // leaving ends whatever is running and answers whatever is asked
    };
  }, [cancel]);

  const ensurePackage = useCallback(async (): Promise<boolean> => {
    let cache: PackageCache;
    let missing: PackageFile[];
    try {
      cache = await openCache();
      missing = await listMissingFiles(cache, UPSCALE_PACKAGE_FILES);
      if (left.current) return false; // left during the check: nothing is asked or started
    } catch {
      if (left.current) return false;
      await ask({ phase: 'download-failed' });
      setState(null);
      return false;
    }
    if (missing.length === 0) return true;
    const total = missing.reduce((sum, file) => sum + file.bytes, 0);
    if ((await ask({ phase: 'asking', bytes: total })) !== 'download') {
      setState(null);
      return false;
    }
    const controller = new AbortController();
    working.current = controller;
    setState({ phase: 'downloading', progress: { loaded: 0, total } });
    const outcome = await download({ cache, files: missing }, { signal: controller.signal, onProgress: (progress) => setState({ phase: 'downloading', progress }) });
    working.current = null;
    if (!outcome.ok && outcome.reason === 'failed') await ask({ phase: 'download-failed' });
    setState(null);
    return outcome.ok;
  }, [ask, download, openCache]);

  const upscale = useCallback(async (images: SetImages): Promise<{ images?: SetImages } | null> => {
    if (!(await ensurePackage())) return null;
    const controller = new AbortController();
    working.current = controller;
    setState({ phase: 'upscaling', progress: null });
    const outcome = await run(images, { signal: controller.signal, onProgress: (progress) => setState({ phase: 'upscaling', progress }) });
    working.current = null;
    if (outcome.ok) {
      setState(null);
      return { images: outcome.images };
    }
    const plain = outcome.reason === 'failed' && (await ask({ phase: 'failed', message: outcome.message })) === 'plain';
    setState(null);
    return plain ? {} : null;
  }, [ask, ensurePackage, run]);

  const dialog = <UpscaleDialog state={state} onDownload={() => reply('download')} onCancel={cancel} onBakePlain={() => reply('plain')} />;
  return { ensurePackage, upscale, dialog };
}
