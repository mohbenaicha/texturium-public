import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExportSource } from '../projects/zip/exportProjectZip';
import { downloadProjectZip } from './downloadProjectZip';

export interface ProjectExport {
  exporting: boolean;
  error: string | null;
  start(): Promise<void>;
}

/** Exports the open project as a zip the user keeps; one export at a time, a failure becomes a message. */
export function useProjectExport(source: ExportSource, project: { id: string; name: string } | null, download: typeof downloadProjectZip = downloadProjectZip): ProjectExport {
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const start = useCallback(async (): Promise<void> => {
    if (project === null || running.current) return;
    running.current = true;
    setExporting(true);
    setError(null);
    let message: string | null = null;
    try {
      const result = await download(source, { id: project.id, name: project.name });
      if (!result.ok) message = result.error.message;
    } catch {
      message = 'The project could not be exported.';
    }
    running.current = false;
    if (!mounted.current) return;
    setExporting(false);
    setError(message);
  }, [source, project, download]);

  return { exporting, error, start };
}
