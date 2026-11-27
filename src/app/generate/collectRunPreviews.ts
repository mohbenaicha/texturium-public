// Generate R24, R25: the smaller pictures one run writes to its log row.

// R24: the longest side a log row keeps of an image.
export const IMAGE_PREVIEW_SIDE = 1024;

// R25: how long the end of a run waits for its previews; one that is slower is dropped.
const PREVIEW_WAIT_MS = 5000;

export async function waitForPreviews(previews: Promise<void>[]): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, PREVIEW_WAIT_MS);
  });
  await Promise.race([Promise.allSettled(previews), timeout]);
  clearTimeout(timer);
}

// Whether a preview is still wanted, asked before it is made and again before it is written. A check that is left out always passes.
export interface PreviewChecks {
  before?: () => boolean;
  after?: () => boolean;
}

export interface RunPreviews {
  keep: (picture: Blob, maxSide: number, write: (preview: Blob) => void) => void;
  settle: () => Promise<void>; // waits for the previews, at most 5 s; one that is ready later is not written
}

export function collectRunPreviews(makePreview: (picture: Blob, maxSide: number) => Promise<Blob>, { before, after }: PreviewChecks): RunPreviews {
  const pending: Promise<void>[] = [];
  let rowEnded = false;
  return {
    keep: (picture, maxSide, write) => {
      if (before !== undefined && !before()) return;
      pending.push(makePreview(picture, maxSide).then((preview) => {
        if (!rowEnded && (after === undefined || after())) write(preview);
      }));
    },
    settle: async () => {
      await waitForPreviews(pending);
      rowEnded = true; // so an old preview cannot land after the row has ended
    },
  };
}
