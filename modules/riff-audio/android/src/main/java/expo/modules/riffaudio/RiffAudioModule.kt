package expo.modules.riffaudio

import android.Manifest
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.log2
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Live monophonic pitch detection for the Riff Trainer.
 *
 * AudioRecord -> YIN -> note segmentation -> Expo events.
 * All processing stays on the device. When JS asks for a Follow take
 * recording, the same captured PCM stream is also written to a temporary
 * local WAV file; nothing is uploaded.
 */
class RiffAudioModule : Module() {
  companion object {
    private const val TAG = "RiffAudio"
    private const val SAMPLE_RATE = 44_100
    private const val FRAME_SIZE = 2_048
    private const val HOP_SIZE = 1_024
    // Defaults cover the full standard-tuning guitar range, including the
    // low E open string and the 24th fret of the high e string.
    private const val DEFAULT_MIN_FREQ = 70.0
    private const val DEFAULT_MAX_FREQ = 1_400.0
    // Quiet guitar input, especially the high e upper frets, can sit around
    // -57 dBFS (about 5% on the trainer meter). Keep the floor well below that.
    private const val DEFAULT_MIN_RMS = 0.0008
    private const val DEFAULT_MIN_CONFIDENCE = 0.70
    private const val DEFAULT_STABILITY_FRAMES = 3
    private const val DEFAULT_STABILITY_CENTS = 60.0
    private const val STABILITY_WINDOW = 4
    private const val HIGH_PASS_HZ = 70.0
  }

  private var recorder: AudioRecord? = null
  private var captureThread: Thread? = null
  private val running = AtomicBoolean(false)
  private val frame = ShortArray(FRAME_SIZE)
  private val normalized = DoubleArray(FRAME_SIZE)
  private val difference = DoubleArray(FRAME_SIZE)
  private val cumulative = DoubleArray(FRAME_SIZE)
  private var noteTracker: NoteTracker? = null
  private var lastPitchEmit = 0L
  private var lastLevelEmit = 0L
  private var lastDebugLog = 0L
  private var inputSourceName = "unknown"
  private var noiseFloorRms = 0.00025
  private var highPassPrevInput = 0.0
  private var highPassPrevOutput = 0.0
  private val highPassAlpha = exp(-2.0 * PI * HIGH_PASS_HZ / SAMPLE_RATE)
  private val pitchHistory = DoubleArray(4)
  private var pitchHistoryCount = 0
  private var pitchHistoryIndex = 0
  private var lastPitchFrameAt = 0L
  @Volatile private var toneTrack: AudioTrack? = null
  private val recordingLock = Any()
  @Volatile private var wavRecorder: WavRecorder? = null

  // Runtime detection thresholds. Tune mode updates these from JS without
  // restarting the microphone.
  @Volatile private var minFreq = DEFAULT_MIN_FREQ
  @Volatile private var maxFreq = DEFAULT_MAX_FREQ
  @Volatile private var minRms = DEFAULT_MIN_RMS
  @Volatile private var minConfidence = DEFAULT_MIN_CONFIDENCE
  @Volatile private var stabilityFrames = DEFAULT_STABILITY_FRAMES
  @Volatile private var stabilityCents = DEFAULT_STABILITY_CENTS

  override fun definition() = ModuleDefinition {
    Name("RiffAudio")
    Events("onPitch", "onNote", "onNoteEnd", "onLevel", "onError")

    AsyncFunction("start") { promise: Promise ->
      if (running.get()) {
        promise.resolve(null)
        return@AsyncFunction
      }
      if (!hasMicrophonePermission()) {
        promise.reject("ERR_PERMISSION", "Microphone permission is required.", null)
        return@AsyncFunction
      }
      try {
        startCapture()
        promise.resolve(null)
      } catch (error: Exception) {
        Log.e(TAG, "Could not start microphone", error)
        stopCapture()
        promise.reject("ERR_START", error.message ?: "Could not start microphone", error)
      }
    }

    AsyncFunction("stop") { promise: Promise ->
      stopCapture()
      promise.resolve(null)
    }

    Function("isRecording") {
      running.get()
    }

    AsyncFunction("startAudioRecording") { path: String, promise: Promise ->
      try {
        synchronized(recordingLock) {
          if (wavRecorder != null) {
            throw IllegalStateException("Audio recording is already active.")
          }
          if (!running.get()) {
            throw IllegalStateException("Microphone is not running.")
          }
          wavRecorder = WavRecorder(path, SAMPLE_RATE)
        }
        promise.resolve(null)
      } catch (error: Exception) {
        Log.e(TAG, "Could not start audio recording", error)
        promise.reject(
          "ERR_RECORDING_START",
          error.message ?: "Could not start audio recording.",
          error,
        )
      }
    }

    AsyncFunction("stopAudioRecording") { promise: Promise ->
      promise.resolve(finalizeAudioRecording())
    }

    Function("isAudioRecording") {
      synchronized(recordingLock) { wavRecorder != null }
    }

    Function("playTone") { frequency: Double, durationMs: Int ->
      playTone(frequency, durationMs)
    }

    Function("configure") {
      minRmsValue: Double,
      minConfidenceValue: Double,
      stabilityFramesValue: Int,
      stabilityCentsValue: Double,
      minFreqValue: Double,
      maxFreqValue: Double ->
      minRms = minRmsValue.coerceIn(0.00002, 0.2)
      minConfidence = minConfidenceValue.coerceIn(0.1, 0.99)
      stabilityFrames = stabilityFramesValue.coerceIn(2, STABILITY_WINDOW)
      stabilityCents = stabilityCentsValue.coerceIn(10.0, 200.0)
      minFreq = minFreqValue.coerceIn(40.0, 1_000.0)
      maxFreq = maxFreqValue.coerceIn(minFreq + 50.0, 4_000.0)
    }

    OnDestroy {
      stopCapture()
      stopTone()
    }
  }

  private fun hasMicrophonePermission(): Boolean {
    val context = appContext.reactContext ?: return false
    return ContextCompat.checkSelfPermission(
      context,
      Manifest.permission.RECORD_AUDIO,
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun startCapture() {
    val minBuffer = AudioRecord.getMinBufferSize(
      SAMPLE_RATE,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
    )
    val bufferSize = max(minBuffer, FRAME_SIZE * 4)

    val record = createAudioRecord(bufferSize)
    if (record.state != AudioRecord.STATE_INITIALIZED) {
      record.release()
      throw IllegalStateException("AudioRecord could not be initialized.")
    }

    noteTracker = NoteTracker(
      onStart = { event ->
        sendEvent(
          "onNote",
          Bundle().apply {
            putInt("midi", event.midi)
            putDouble("frequency", event.frequency)
            putLong("startMs", event.startMs)
            putDouble("confidence", event.confidence)
          },
        )
      },
      onEnd = { event ->
        sendEvent(
          "onNoteEnd",
          Bundle().apply {
            putInt("midi", event.midi)
            putLong("startMs", event.startMs)
            putLong("endMs", event.endMs)
            putLong("durationMs", event.durationMs)
          },
        )
      },
    )

    recorder = record
    running.set(true)
    record.startRecording()
    lastPitchEmit = 0L
    lastLevelEmit = 0L
    lastDebugLog = 0L
    noiseFloorRms = 0.00025
    highPassPrevInput = 0.0
    highPassPrevOutput = 0.0
    pitchHistoryCount = 0
    pitchHistoryIndex = 0
    lastPitchFrameAt = 0L

    captureThread = Thread({ captureLoop(record) }, "RiffAudioCapture").also { thread ->
      thread.priority = Thread.NORM_PRIORITY + 1
      thread.start()
    }
    Log.d(TAG, "Microphone started at $SAMPLE_RATE Hz, source=$inputSourceName")
  }

  private fun createAudioRecord(bufferSize: Int): AudioRecord {
    val sources = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      listOf(
        MediaRecorder.AudioSource.MIC,
        MediaRecorder.AudioSource.VOICE_RECOGNITION,
        MediaRecorder.AudioSource.UNPROCESSED,
      )
    } else {
      listOf(MediaRecorder.AudioSource.MIC, MediaRecorder.AudioSource.VOICE_RECOGNITION)
    }

    var lastError: Exception? = null
    for (source in sources) {
      try {
        val record = AudioRecord(
          source,
          SAMPLE_RATE,
          AudioFormat.CHANNEL_IN_MONO,
          AudioFormat.ENCODING_PCM_16BIT,
          bufferSize,
        )
        if (record.state == AudioRecord.STATE_INITIALIZED) {
          inputSourceName = sourceName(source)
          return record
        }
        record.release()
      } catch (error: Exception) {
        lastError = error
      }
    }
    throw lastError ?: IllegalStateException("No usable microphone source.")
  }

  private fun sourceName(source: Int): String = when (source) {
    MediaRecorder.AudioSource.MIC -> "MIC"
    MediaRecorder.AudioSource.VOICE_RECOGNITION -> "VOICE_RECOGNITION"
    MediaRecorder.AudioSource.UNPROCESSED -> "UNPROCESSED"
    else -> "SOURCE_$source"
  }

  private fun captureLoop(record: AudioRecord) {
    val hop = ShortArray(HOP_SIZE)
    var filled = 0

    while (running.get()) {
      val read = record.read(hop, 0, hop.size)
      if (read <= 0) {
        if (read < 0) break
        continue
      }

      // Write the untouched mic stream before pitch processing. This is a
      // no-op unless JS armed a Follow take recording.
      wavRecorder?.write(hop, 0, read)

      if (filled < FRAME_SIZE) {
        val copy = min(read, FRAME_SIZE - filled)
        System.arraycopy(hop, 0, frame, filled, copy)
        filled += copy
        if (filled < FRAME_SIZE) continue
      } else {
        System.arraycopy(frame, read, frame, 0, FRAME_SIZE - read)
        System.arraycopy(hop, 0, frame, FRAME_SIZE - read, read)
      }

      processFrame(frame)
    }
    Log.d(TAG, "Capture loop stopped")
  }

  private fun processFrame(input: ShortArray) {
    var mean = 0.0
    for (sample in input) mean += sample
    mean /= input.size

    var energy = 0.0
    for (index in input.indices) {
      val value = (input[index] - mean) / 32768.0
      normalized[index] = value
      energy += value * value
    }
    val rms = sqrt(energy / input.size)
    val now = System.currentTimeMillis()
    val db = if (rms > 0.0) 20 * log10(rms) else -90.0

    // Emit the meter and silence detection at a steady rate. The old
    // 1 dB/500 ms condition never refreshed on a steady quiet note.
    if (now - lastLevelEmit >= 90) {
      lastLevelEmit = now
      sendEvent(
        "onLevel",
        Bundle().apply {
          putDouble("rms", rms)
          putDouble("db", db)
          putLong("timestampMs", now)
        },
      )
    }

    // Remove DC and low-frequency handling noise. Every chart note is above
    // 500 Hz, so a 70 Hz high-pass leaves the targets untouched.
    var previousInput = highPassPrevInput
    var previousOutput = highPassPrevOutput
    for (index in normalized.indices) {
      val x = normalized[index]
      val y = highPassAlpha * (previousOutput + x - previousInput)
      previousInput = x
      previousOutput = y
      normalized[index] = y
    }
    highPassPrevInput = previousInput
    highPassPrevOutput = previousOutput

    val gate = minRms
    if (rms < gate) {
      updateNoiseFloor(rms, false)
      noteTracker?.silence(now)
      logDiagnostics(now, rms, db, gate, null)
      return
    }

    val pitch = detectPitch(normalized, SAMPLE_RATE)
    if (pitch == null || pitch.confidence < minConfidence) {
      updateNoiseFloor(rms, false)
      noteTracker?.silence(now)
      logDiagnostics(now, rms, db, gate, pitch)
      return
    }

    val stable = stabilizePitch(pitch, now)
    if (stable == null) {
      updateNoiseFloor(rms, false)
      noteTracker?.silence(now)
      logDiagnostics(now, rms, db, gate, pitch)
      return
    }
    updateNoiseFloor(rms, true)

    val midi = 69.0 + 12.0 * log2(stable.frequency / 440.0)
    val cents = (midi - midi.roundToInt()) * 100.0

    if (now - lastPitchEmit >= 32) {
      lastPitchEmit = now
      sendEvent(
        "onPitch",
        Bundle().apply {
          putDouble("frequency", stable.frequency)
          putDouble("midi", midi)
          putDouble("cents", cents)
          putDouble("confidence", stable.confidence)
          putDouble("rms", rms)
          putLong("timestampMs", now)
        },
      )
    }

    noteTracker?.update(midi, stable.frequency, stable.confidence, rms, now)
    logDiagnostics(now, rms, db, gate, stable)
  }

  /**
   * Room noise can fool a single YIN frame, especially at low levels. Only
   * report a pitch when enough recent frames agree within the configured
   * tolerance. With the defaults (3 of the last 4 frames, 60 cents) a real
   * note appears after about 50-70 ms; random noise does not.
   */
  private fun stabilizePitch(pitch: PitchResult, now: Long): PitchResult? {
    if (now - lastPitchFrameAt > 250) {
      pitchHistoryCount = 0
      pitchHistoryIndex = 0
    }
    lastPitchFrameAt = now

    val required = stabilityFrames
    val tolerance = stabilityCents / 100.0
    val midi = 69.0 + 12.0 * log2(pitch.frequency / 440.0)
    pitchHistory[pitchHistoryIndex] = midi
    pitchHistoryIndex = (pitchHistoryIndex + 1) % pitchHistory.size
    pitchHistoryCount = min(STABILITY_WINDOW, pitchHistoryCount + 1)
    if (pitchHistoryCount < required) return null

    val values = DoubleArray(pitchHistoryCount)
    for (offset in 0 until pitchHistoryCount) {
      val index = (pitchHistoryIndex - 1 - offset + pitchHistory.size * 2) % pitchHistory.size
      values[offset] = pitchHistory[index]
    }
    values.sort()
    val median = values[values.size / 2]
    var inliers = 0
    for (value in values) {
      if (abs(value - median) <= tolerance) inliers += 1
    }
    if (inliers < required) return null

    val frequency = 440.0 * Math.pow(2.0, (median - 69.0) / 12.0)
    return PitchResult(frequency, pitch.confidence)
  }

  private fun updateNoiseFloor(rms: Double, voiced: Boolean) {
    if (voiced) {
      noiseFloorRms = max(0.00008, noiseFloorRms * 0.999)
      return
    }
    if (rms < noiseFloorRms * 3.0) {
      noiseFloorRms = (noiseFloorRms * 0.98 + rms * 0.02).coerceIn(0.00008, 0.02)
    } else {
      // A loud but temporarily unvoiced note must not drag the floor up to
      // its own level and gate itself out.
      noiseFloorRms = max(0.00008, noiseFloorRms * 0.9995)
    }
  }

  private fun logDiagnostics(now: Long, rms: Double, db: Double, gate: Double, pitch: PitchResult?) {
    if (now - lastDebugLog < 300) return
    lastDebugLog = now
    val pitchText = pitch?.let { "f=${it.frequency} conf=${it.confidence}" } ?: "none"
    Log.d(
      TAG,
      "src=$inputSourceName rms=$rms db=$db gate=$gate floor=$noiseFloorRms pitch=$pitchText",
    )
  }

  private data class PitchResult(val frequency: Double, val confidence: Double)

  /**
   * YIN pitch detector. The implementation follows the original paper's
   * cumulative mean normalized difference function and parabolic refinement.
   */
  private fun detectPitch(samples: DoubleArray, sampleRate: Int): PitchResult? {
    val lowFrequency = minFreq
    val highFrequency = maxFreq
    val tauMin = max(2, (sampleRate / highFrequency).toInt())
    val tauMax = min(sampleRate / lowFrequency, (samples.size / 2).toDouble()).toInt()
    if (tauMax <= tauMin) return null

    val window = samples.size - tauMax
    if (window <= 0) return null

    for (tau in tauMin..tauMax) {
      var sum = 0.0
      for (index in 0 until window) {
        val delta = samples[index] - samples[index + tau]
        sum += delta * delta
      }
      difference[tau] = sum
    }

    var runningSum = 0.0
    cumulative[0] = 1.0
    for (tau in 1..tauMax) {
      runningSum += difference[tau]
      cumulative[tau] = if (runningSum <= 0.0) 1.0 else difference[tau] * tau / runningSum
    }

    var tau = -1
    var candidate = tauMin
    while (candidate <= tauMax) {
      if (cumulative[candidate] < 0.20) {
        while (candidate + 1 <= tauMax && cumulative[candidate + 1] < cumulative[candidate]) {
          candidate += 1
        }
        tau = candidate
        break
      }
      candidate += 1
    }

    if (tau < 0) {
      var best = tauMin
      for (index in tauMin..tauMax) {
        if (cumulative[index] < cumulative[best]) best = index
      }
      if (cumulative[best] > 0.55) return null
      tau = best
    }

    val y0 = cumulative[max(1, tau - 1)]
    val y1 = cumulative[tau]
    val y2 = cumulative[min(tauMax, tau + 1)]
    val denominator = 2.0 * (2.0 * y1 - y2 - y0)
    val shift = if (abs(denominator) > 1e-9) {
      ((y2 - y0) / denominator).coerceIn(-1.0, 1.0)
    } else {
      0.0
    }
    val refinedTau = tau + shift
    if (refinedTau <= 0.0) return null

    val frequency = sampleRate / refinedTau
    if (frequency < lowFrequency || frequency > highFrequency) return null

    return PitchResult(
      frequency = frequency,
      confidence = (1.0 - cumulative[tau]).coerceIn(0.0, 1.0),
    )
  }

  private fun stopCapture() {
    running.set(false)
    try {
      recorder?.stop()
    } catch (error: Exception) {
      Log.w(TAG, "AudioRecord stop failed", error)
    }
    try {
      recorder?.release()
    } catch (_: Exception) {
    }
    recorder = null

    val thread = captureThread
    captureThread = null
    if (thread != null && thread !== Thread.currentThread()) {
      try {
        thread.join(500)
      } catch (_: InterruptedException) {
      }
    }
    // Finalize any still-open recording so stopping the mic never leaves a
    // half-written WAV behind. JS that expects the result calls
    // stopAudioRecording() before stop().
    finalizeAudioRecording()
    noteTracker = null
    Log.d(TAG, "Microphone stopped")
  }

  private fun finalizeAudioRecording(): Map<String, Any?>? {
    val recorder = synchronized(recordingLock) {
      val current = wavRecorder
      wavRecorder = null
      current
    } ?: return null
    return recorder.finish()
  }

  private fun playTone(frequency: Double, durationMs: Int) {
    if (frequency <= 0.0 || durationMs <= 0) return
    stopTone()
    val thread = Thread({
      val length = max(1, SAMPLE_RATE * durationMs / 1000)
      val samples = ShortArray(length)
      val fadeSamples = max(1, SAMPLE_RATE / 60)
      for (index in 0 until length) {
        val fadeIn = min(1.0, index.toDouble() / fadeSamples)
        val fadeOut = min(1.0, (length - index).toDouble() / fadeSamples)
        val envelope = min(fadeIn, fadeOut)
        val value = sin(2.0 * PI * frequency * index / SAMPLE_RATE) * 0.32 * envelope
        samples[index] = (value * Short.MAX_VALUE).toInt().toShort()
      }

      val track = AudioTrack.Builder()
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build(),
        )
        .setAudioFormat(
          AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(SAMPLE_RATE)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build(),
        )
        .setBufferSizeInBytes(samples.size * 2)
        .setTransferMode(AudioTrack.MODE_STATIC)
        .build()

      try {
        toneTrack = track
        track.write(samples, 0, samples.size)
        track.play()
        Thread.sleep(durationMs.toLong() + 80)
      } catch (error: Exception) {
        Log.w(TAG, "Tone playback failed", error)
      } finally {
        try {
          track.stop()
        } catch (_: Exception) {
        }
        try {
          track.release()
        } catch (_: Exception) {
        }
        if (toneTrack === track) toneTrack = null
      }
    }, "RiffAudioTone")
    thread.start()
  }

  private fun stopTone() {
    val track = toneTrack ?: return
    try {
      track.stop()
    } catch (_: Exception) {
    }
    try {
      track.release()
    } catch (_: Exception) {
    }
    toneTrack = null
  }

  private data class NoteStart(
    val midi: Int,
    val frequency: Double,
    val startMs: Long,
    val confidence: Double,
  )

  private data class NoteEnd(
    val midi: Int,
    val startMs: Long,
    val endMs: Long,
    val durationMs: Long,
  )

  private class WavRecorder(private val path: String, private val sampleRate: Int) {
    private val lock = Any()
    private val file = File(path)
    private val output: BufferedOutputStream
    private var byteBuffer = ByteArray(0)
    private var closed = false
    private var headerPatched = false
    private var dataBytes = 0L
    private var errorMessage: String? = null

    init {
      file.parentFile?.mkdirs()
      output = BufferedOutputStream(FileOutputStream(file, false), 32 * 1024)
      try {
        writeHeader(0L)
      } catch (error: Exception) {
        errorMessage = error.message ?: "Could not write the recording header."
        closeStreamLocked()
      }
    }

    fun write(samples: ShortArray, offset: Int, count: Int) {
      if (count <= 0) return
      synchronized(lock) {
        if (closed || errorMessage != null) return
        try {
          val byteCount = count * 2
          if (byteBuffer.size < byteCount) byteBuffer = ByteArray(byteCount)
          var cursor = 0
          for (index in offset until offset + count) {
            val sample = samples[index].toInt()
            byteBuffer[cursor++] = (sample and 0xFF).toByte()
            byteBuffer[cursor++] = ((sample shr 8) and 0xFF).toByte()
          }
          output.write(byteBuffer, 0, byteCount)
          dataBytes += byteCount.toLong()
        } catch (error: Exception) {
          errorMessage = error.message ?: "Could not write the recording."
          closeStreamLocked()
        }
      }
    }

    fun finish(): Map<String, Any?> {
      synchronized(lock) {
        if (!closed) closeStreamLocked()
        if (!headerPatched) {
          headerPatched = true
          try {
            patchHeader()
          } catch (error: Exception) {
            if (errorMessage == null) {
              errorMessage = error.message ?: "Could not finalize the recording."
            }
          }
        }
      }
      val durationMs =
        if (sampleRate > 0) dataBytes * 1000L / (sampleRate * 2L) else 0L
      val result = mutableMapOf<String, Any?>(
        "path" to path,
        "durationMs" to durationMs,
        "byteSize" to if (file.exists()) file.length() else dataBytes,
      )
      errorMessage?.let { result["error"] = it }
      return result
    }

    private fun closeStreamLocked() {
      if (closed) return
      closed = true
      try {
        output.flush()
      } catch (error: Exception) {
        if (errorMessage == null) {
          errorMessage = error.message ?: "Could not flush the recording."
        }
      }
      try {
        output.close()
      } catch (error: Exception) {
        if (errorMessage == null) {
          errorMessage = error.message ?: "Could not close the recording."
        }
      }
    }

    private fun writeHeader(dataSize: Long) {
      val dataInt = dataSize.coerceIn(0L, Int.MAX_VALUE.toLong() - 36L).toInt()
      writeAscii("RIFF")
      writeIntLE(36 + dataInt)
      writeAscii("WAVE")
      writeAscii("fmt ")
      writeIntLE(16)
      writeShortLE(1)
      writeShortLE(1)
      writeIntLE(sampleRate)
      writeIntLE(sampleRate * 2)
      writeShortLE(2)
      writeShortLE(16)
      writeAscii("data")
      writeIntLE(dataInt)
    }

    private fun patchHeader() {
      if (!file.exists()) return
      val dataInt = dataBytes.coerceIn(0L, Int.MAX_VALUE.toLong() - 36L).toInt()
      RandomAccessFile(file, "rw").use { raf ->
        raf.seek(4L)
        raf.write(intLE(36 + dataInt))
        raf.seek(40L)
        raf.write(intLE(dataInt))
      }
    }

    private fun writeAscii(text: String) {
      output.write(text.toByteArray(Charsets.US_ASCII))
    }

    private fun writeIntLE(value: Int) {
      output.write(intLE(value))
    }

    private fun writeShortLE(value: Int) {
      output.write(value and 0xFF)
      output.write((value shr 8) and 0xFF)
    }

    private fun intLE(value: Int): ByteArray = byteArrayOf(
      (value and 0xFF).toByte(),
      ((value shr 8) and 0xFF).toByte(),
      ((value shr 16) and 0xFF).toByte(),
      ((value shr 24) and 0xFF).toByte(),
    )
  }

  private class NoteTracker(
    private val onStart: (NoteStart) -> Unit,
    private val onEnd: (NoteEnd) -> Unit,
  ) {
    private var currentMidi: Int? = null
    private var currentStart = 0L
    private var currentLast = 0L
    private var currentFrequency = 0.0
    private var currentConfidence = 0.0

    private var candidateMidi: Int? = null
    private var candidateStart = 0L
    private var candidateCount = 0

    private var smoothedRms = 0.0
    private var lastOnset = 0L

    fun update(midiValue: Double, frequency: Double, confidence: Double, rms: Double, now: Long) {
      val midi = midiValue.roundToInt()
      val attack = rms > 0.0010 && rms > smoothedRms * 1.30 && now - lastOnset > 140
      smoothedRms = max(rms, smoothedRms * 0.86)

      if (attack) {
        lastOnset = now
        if (currentMidi != null) {
          endCurrent(currentLast)
        }
        // Wait for a few stable frames before committing to the pitch. The
        // first frame after a pick can be a noisy transient; candidateStart
        // keeps the original attack time so timing stays accurate.
        candidateMidi = midi
        candidateStart = now
        candidateCount = 1
        return
      }

      val current = currentMidi
      if (current == null) {
        if (candidateMidi == midi) {
          candidateCount += 1
        } else {
          candidateMidi = midi
          candidateStart = now
          candidateCount = 1
        }
        if (candidateCount >= 2) {
          start(midi, frequency, confidence, candidateStart)
        }
        return
      }

      if (midi == current) {
        currentLast = now
        currentFrequency = frequency
        currentConfidence = confidence
        candidateMidi = null
        candidateCount = 0
        return
      }

      if (candidateMidi == midi) {
        candidateCount += 1
      } else {
        candidateMidi = midi
        candidateStart = now
        candidateCount = 1
      }
      if (candidateCount >= 2) {
        endCurrent(currentLast)
        start(midi, frequency, confidence, candidateStart)
      }
    }

    fun silence(now: Long) {
      val current = currentMidi ?: return
      if (now - currentLast > 150) {
        endCurrent(currentLast)
      }
    }

    private fun start(midi: Int, frequency: Double, confidence: Double, startMs: Long) {
      currentMidi = midi
      currentStart = startMs
      currentLast = startMs
      currentFrequency = frequency
      currentConfidence = confidence
      candidateMidi = null
      candidateCount = 0
      onStart(NoteStart(midi, frequency, startMs, confidence))
    }

    private fun endCurrent(endMs: Long) {
      val midi = currentMidi ?: return
      val duration = endMs - currentStart
      if (duration >= 40) {
        onEnd(NoteEnd(midi, currentStart, endMs, duration))
      }
      currentMidi = null
      candidateMidi = null
      candidateCount = 0
    }
  }
}
