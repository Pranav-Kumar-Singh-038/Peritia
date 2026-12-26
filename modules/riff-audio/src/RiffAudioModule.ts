import { EventEmitter, requireNativeModule } from 'expo-modules-core';

export interface RiffPitchEvent {
  frequency: number;
  midi: number;
  cents: number;
  confidence: number;
  rms: number;
  timestampMs: number;
}

export interface RiffNoteEvent {
  midi: number;
  frequency: number;
  startMs: number;
  confidence: number;
}

export interface RiffNoteEndEvent {
  midi: number;
  startMs: number;
  endMs: number;
  durationMs: number;
}

export interface RiffLevelEvent {
  rms: number;
  db: number;
  timestampMs: number;
}

export interface RiffErrorEvent {
  message: string;
}

export interface RiffAudioRecordingResult {
  /** Filesystem path of the finalized WAV file (not a file:// URI). */
  path: string;
  durationMs: number;
  byteSize: number;
  /** Present when the native recorder hit a write/finalize error. */
  error?: string;
}

export interface RiffDetectionConfig {
  /** Noise gate in RMS. Below this level the frame is treated as silence. */
  minRms: number;
  /** Minimum YIN confidence before a pitch is considered. */
  minConfidence: number;
  /** How many of the last frames must agree before a pitch is reported. */
  stabilityFrames: number;
  /** Maximum drift, in cents, between agreeing frames. */
  stabilityCents: number;
  /** Lowest detected frequency in Hz. */
  minFreq: number;
  /** Highest detected frequency in Hz. */
  maxFreq: number;
}

type RiffEvents = {
  onPitch: (event: RiffPitchEvent) => void;
  onNote: (event: RiffNoteEvent) => void;
  onNoteEnd: (event: RiffNoteEndEvent) => void;
  onLevel: (event: RiffLevelEvent) => void;
  onError: (event: RiffErrorEvent) => void;
};

type NativeRiffAudio = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  isRecording: () => boolean;
  startAudioRecording: (path: string) => Promise<void>;
  stopAudioRecording: () => Promise<RiffAudioRecordingResult | null>;
  isAudioRecording: () => boolean;
  playTone: (frequency: number, durationMs: number) => void;
  configure: (
    minRms: number,
    minConfidence: number,
    stabilityFrames: number,
    stabilityCents: number,
    minFreq: number,
    maxFreq: number,
  ) => void;
};

let nativeModule: NativeRiffAudio | null = null;
try {
  nativeModule = requireNativeModule<NativeRiffAudio>('RiffAudio');
} catch {
  nativeModule = null;
}

const emitter = nativeModule
  ? (nativeModule as unknown as EventEmitter<RiffEvents>)
  : null;

export const isRiffAudioAvailable = Boolean(nativeModule && emitter);

export const RiffAudio = {
  available: isRiffAudioAvailable,
  start(): Promise<void> {
    if (!nativeModule) {
      return Promise.reject(
        new Error('Riff audio module is not linked. Rebuild the Android app.'),
      );
    }
    return nativeModule.start();
  },
  stop(): Promise<void> {
    if (!nativeModule) return Promise.resolve();
    return nativeModule.stop();
  },
  isRecording(): boolean {
    return nativeModule?.isRecording() ?? false;
  },
  isAudioRecording(): boolean {
    return nativeModule?.isAudioRecording() ?? false;
  },
  /** Start writing the live mic stream to a local WAV while pitch detection keeps running. */
  startAudioRecording(path: string): Promise<void> {
    if (!nativeModule) {
      return Promise.reject(
        new Error('Riff audio module is not linked. Rebuild the Android app.'),
      );
    }
    return nativeModule.startAudioRecording(path);
  },
  /** Finalize the WAV; returns null when no recording was active. */
  stopAudioRecording(): Promise<RiffAudioRecordingResult | null> {
    if (!nativeModule) return Promise.resolve(null);
    return nativeModule.stopAudioRecording();
  },
  playTone(frequency: number, durationMs = 900): void {
    nativeModule?.playTone(frequency, durationMs);
  },
  configure(config: RiffDetectionConfig): void {
    nativeModule?.configure?.(
      config.minRms,
      config.minConfidence,
      config.stabilityFrames,
      config.stabilityCents,
      config.minFreq,
      config.maxFreq,
    );
  },
  addPitchListener(listener: (event: RiffPitchEvent) => void) {
    return emitter?.addListener('onPitch', listener) ?? null;
  },
  addNoteListener(listener: (event: RiffNoteEvent) => void) {
    return emitter?.addListener('onNote', listener) ?? null;
  },
  addNoteEndListener(listener: (event: RiffNoteEndEvent) => void) {
    return emitter?.addListener('onNoteEnd', listener) ?? null;
  },
  addLevelListener(listener: (event: RiffLevelEvent) => void) {
    return emitter?.addListener('onLevel', listener) ?? null;
  },
  addErrorListener(listener: (event: RiffErrorEvent) => void) {
    return emitter?.addListener('onError', listener) ?? null;
  },
};
