// The WebGPU entry of onnxruntime-web is not among its declarations. Only what the upscaler uses is declared.
declare module 'onnxruntime-web/webgpu' {
  export const env: { wasm: { wasmPaths?: { wasm: string }; numThreads?: number } };

  export class Tensor {
    constructor(type: 'float32', data: Float32Array, dims: number[]);
    getData(): Promise<unknown>;
    dispose(): void;
  }

  export interface InferenceSession {
    inputNames: readonly string[];
    outputNames: readonly string[];
    run(feeds: Record<string, Tensor>): Promise<Record<string, Tensor>>;
  }

  export const InferenceSession: {
    create(model: Uint8Array, options: { executionProviders: string[] }): Promise<InferenceSession>;
  };
}
