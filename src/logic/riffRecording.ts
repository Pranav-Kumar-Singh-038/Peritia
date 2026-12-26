export const RIFF_RECORDING_DIRECTORY = 'riff-take-recordings';

const MAX_RECORDING_LABEL_LENGTH = 48;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Directory under the app cache that holds temporary Follow take recordings. */
export function riffRecordingDirectory(cacheDirectory: string): string {
  const trimmed = cacheDirectory.replace(/\/+$/, '');
  return `${trimmed}/${RIFF_RECORDING_DIRECTORY}/`;
}

/** Local-time stamp used in exported recording file names. */
export function riffRecordingTimestamp(date: Date): string {
  return [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate()),
    '-',
    pad2(date.getHours()),
    pad2(date.getMinutes()),
    pad2(date.getSeconds()),
  ].join('');
}

export function riffRecordingLabel(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_RECORDING_LABEL_LENGTH)
    .trim();
  return cleaned || 'Riff';
}

/** Share-sheet friendly WAV file name, e.g. `Peritia - My Riff - 20261226-143005.wav`. */
export function riffTakeRecordingFileName(title: string, date: Date = new Date()): string {
  return `Peritia - ${riffRecordingLabel(title)} - ${riffRecordingTimestamp(date)}.wav`;
}

export function riffTakeRecordingUri(
  cacheDirectory: string,
  title: string,
  date: Date = new Date(),
): string {
  return `${riffRecordingDirectory(cacheDirectory)}${riffTakeRecordingFileName(title, date)}`;
}

/** The recordings directory is dedicated to Peritia temp recordings; only .wav children are ours. */
export function isRiffRecordingArtifactName(name: string): boolean {
  return (
    name.length > 4 &&
    !/[\\/]/.test(name) &&
    name.toLowerCase().endsWith('.wav')
  );
}

export function formatRecordingDuration(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${pad2(seconds)}`;
}

export function formatRecordingSize(byteSize: number): string {
  const bytes = Math.max(0, Math.round(byteSize));
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 100 ? kb.toFixed(1) : Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
