declare module '@aac-wasm' {
  export interface AacWasmModule {
    _ae_create(sampleRate: number, channels: number, bitrate: number): number;
    _ae_input(handle: number, numSamples: number): number;
    _ae_encode(handle: number, numSamples: number): number;
    _ae_flush(handle: number): number;
    _ae_destroy(handle: number): void;
    _ae_output_ptr(handle: number): number;
    _ae_output_len(handle: number): number;
    _ae_output_reset(handle: number): void;
    _ae_error(): number;
    _ae_delay(handle: number): number;
    _ae_frame_length(handle: number): number;
    HEAPF32: Float32Array;
    HEAPU8: Uint8Array;
  }

  export default function createAacWasm(): Promise<AacWasmModule>;
}
