import { openTileModel } from './openTileModel';
import { serveUpscale, type UpscaleWorkerScope } from './serveUpscale';

serveUpscale(self as unknown as UpscaleWorkerScope, { openModel: openTileModel });
