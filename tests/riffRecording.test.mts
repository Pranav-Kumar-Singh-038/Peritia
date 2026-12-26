import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RIFF_RECORDING_DIRECTORY,
  formatRecordingDuration,
  formatRecordingSize,
  isRiffRecordingArtifactName,
  riffRecordingDirectory,
  riffRecordingLabel,
  riffRecordingTimestamp,
  riffTakeRecordingFileName,
  riffTakeRecordingUri,
} from '../src/logic/riffRecording.ts';

test('recording directory is isolated under cache with one trailing slash', () => {
  assert.equal(
    riffRecordingDirectory('file:///data/user/0/com.peritia.app/cache/'),
    `file:///data/user/0/com.peritia.app/cache/${RIFF_RECORDING_DIRECTORY}/`,
  );
  assert.equal(
    riffRecordingDirectory('/tmp/cache///'),
    `/tmp/cache/${RIFF_RECORDING_DIRECTORY}/`,
  );
});

test('friendly recording names use local timestamp and sanitize titles', () => {
  const date = new Date(2026, 11, 26, 9, 5, 7);
  assert.equal(riffRecordingTimestamp(date), '20261226-090507');
  assert.equal(
    riffTakeRecordingFileName('Ek Haseena Thi', date),
    'Peritia - Ek Haseena Thi - 20261226-090507.wav',
  );
  assert.equal(
    riffRecordingLabel('  A/B:C*D?  "E" | F <G>  '),
    'A B C D E F G',
  );
  assert.equal(riffRecordingLabel('   '), 'Riff');
  assert.ok(riffRecordingLabel('x'.repeat(80)).length <= 48);
});

test('recording URI lives inside the dedicated recordings directory', () => {
  const date = new Date(2026, 0, 2, 3, 4, 5);
  assert.equal(
    riffTakeRecordingUri('/cache/', 'My Riff', date),
    `/cache/${RIFF_RECORDING_DIRECTORY}/Peritia - My Riff - 20260102-030405.wav`,
  );
});

test('only direct .wav entries in the recordings directory are cleanup artifacts', () => {
  assert.equal(isRiffRecordingArtifactName('Peritia - My Riff - 20261226-090507.wav'), true);
  assert.equal(isRiffRecordingArtifactName('TAKE.WAV'), true);
  assert.equal(isRiffRecordingArtifactName('notes.json'), false);
  assert.equal(isRiffRecordingArtifactName('.wav'), false);
  assert.equal(isRiffRecordingArtifactName('../escape.wav'), false);
  assert.equal(isRiffRecordingArtifactName('nested/file.wav'), false);
});

test('duration and size labels stay compact for Results', () => {
  assert.equal(formatRecordingDuration(0), '0:00');
  assert.equal(formatRecordingDuration(1), '0:01');
  assert.equal(formatRecordingDuration(61_200), '1:02');
  assert.equal(formatRecordingSize(0), '0 B');
  assert.equal(formatRecordingSize(512), '512 B');
  assert.equal(formatRecordingSize(1536), '1.5 KB');
  assert.equal(formatRecordingSize(88_200 * 60), '5.0 MB');
});
