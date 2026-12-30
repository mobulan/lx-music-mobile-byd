package cn.toside.music.mobile.loudness;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.os.Build;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;

/**
 * Full-track ITU-R BS.1770-4 / EBU R128 integrated loudness (LUFS) & sample peak analyzer.
 * Decodes 100% of a local audio file via Android MediaExtractor + MediaCodec with zero external binaries.
 */
final class LoudnessAnalyzer {
  private static final long MAX_ANALYZE_WALL_MS = 30_000L;
  private static final long DEQUEUE_TIMEOUT_US = 10_000L;
  private static final int MAX_STALL_POLLS_AFTER_EOS = 180;
  private static final double ABS_GATE_LUFS = -70.0d;

  static final class Result {
    final double lufs;
    final double peak;
    final long durationMs;
    final long fileSize;
    final long lastModified;
    final int sampleRate;

    Result(double lufs, double peak, long durationMs, long fileSize, long lastModified, int sampleRate) {
      this.lufs = lufs;
      this.peak = peak;
      this.durationMs = durationMs;
      this.fileSize = fileSize;
      this.lastModified = lastModified;
      this.sampleRate = sampleRate;
    }
  }

  private static final class KWeightChannel {
    // Stage 1: High-shelf pre-filter (+4 dB @ 1681.97 Hz)
    double b01, b11, b21, a11, a21;
    double x11, x21, y11, y21;
    // Stage 2: RLB High-pass (38.14 Hz)
    double b02, b12, b22, a12, a22;
    double x12, x22, y12, y22;

    void configure(double fs) {
      double safeFs = Math.max(8000.0d, fs);
      // Stage 1 exact BS.1770-4 bilinear transform
      double f0 = 1681.974450955533d;
      double gDb = 3.999843853973347d;
      double q1 = 0.7071752369554196d;
      double k1 = Math.tan(Math.PI * f0 / safeFs);
      double vh = Math.pow(10.0d, gDb / 20.0d);
      double vb = Math.pow(vh, 0.4996667741545416d);
      double a01 = 1.0d + k1 / q1 + k1 * k1;
      b01 = (vh + vb * k1 / q1 + k1 * k1) / a01;
      b11 = 2.0d * (k1 * k1 - vh) / a01;
      b21 = (vh - vb * k1 / q1 + k1 * k1) / a01;
      a11 = 2.0d * (k1 * k1 - 1.0d) / a01;
      a21 = (1.0d - k1 / q1 + k1 * k1) / a01;

      // Stage 2 exact RLB high-pass bilinear transform
      double f02 = 38.13547087602444d;
      double q2 = 0.5003270373238773d;
      double k2 = Math.tan(Math.PI * f02 / safeFs);
      double a02 = 1.0d + k2 / q2 + k2 * k2;
      b02 = 1.0d;
      b12 = -2.0d;
      b22 = 1.0d;
      a12 = 2.0d * (k2 * k2 - 1.0d) / a02;
      a22 = (1.0d - k2 / q2 + k2 * k2) / a02;

      reset();
    }

    void reset() {
      x11 = x21 = y11 = y21 = 0.0d;
      x12 = x22 = y12 = y22 = 0.0d;
    }

    double process(double x) {
      double y1 = b01 * x + b11 * x11 + b21 * x21 - a11 * y11 - a21 * y21;
      if (!Double.isFinite(y1)) {
        reset();
        return 0.0d;
      }
      x21 = x11;
      x11 = x;
      y21 = y11;
      y11 = y1;

      double y2 = b02 * y1 + b12 * x12 + b22 * x22 - a12 * y12 - a22 * y22;
      if (!Double.isFinite(y2)) {
        reset();
        return 0.0d;
      }
      x22 = x12;
      x12 = y1;
      y22 = y12;
      y12 = y2;
      return y2;
    }
  }

  private static double channelWeight(int ch, int totalChannels) {
    if (totalChannels <= 3) return 1.0d;
    if (totalChannels == 4 || totalChannels == 5) {
      return (ch == 3 || ch == 4) ? 1.41d : 1.0d;
    }
    // 5.1 / 7.1 layout: L(0), R(1), C(2), LFE(3), Ls(4), Rs(5)
    if (ch == 3) return 0.0d;
    if (ch == 4 || ch == 5) return 1.41d;
    return 1.0d;
  }

  static String resolveLocalFsPath(String trimmed) {
    if (trimmed == null) return null;
    if (!trimmed.startsWith("file://")) return trimmed;
    String direct = trimmed.substring(7);
    if (!direct.isEmpty() && new File(direct).exists()) {
      return direct;
    }
    return Uri.parse(trimmed).getPath();
  }

  static Result analyze(Context context, String rawPath) throws Exception {
    if (rawPath == null || rawPath.trim().isEmpty()) {
      throw new IllegalArgumentException("Empty audio path");
    }
    String trimmed = rawPath.trim();
    long fileSize = 0L;
    long lastModified = 0L;
    boolean isContentUri = trimmed.startsWith("content://");
    String localFsPath = isContentUri ? null : resolveLocalFsPath(trimmed);

    if (!isContentUri) {
      if (localFsPath == null) throw new IllegalArgumentException("Invalid file URI");
      File f = new File(localFsPath);
      if (!f.exists() || !f.isFile() || !f.canRead()) {
        throw new IllegalStateException("File unavailable: " + localFsPath);
      }
      fileSize = f.length();
      lastModified = f.lastModified();
    }

    MediaExtractor extractor = new MediaExtractor();
    MediaCodec codec = null;
    try {
      if (isContentUri) {
        extractor.setDataSource(context, Uri.parse(trimmed), null);
      } else {
        extractor.setDataSource(localFsPath);
      }

      int audioTrackIndex = -1;
      MediaFormat trackFormat = null;
      String mime = null;
      int trackCount = extractor.getTrackCount();
      for (int i = 0; i < trackCount; i++) {
        MediaFormat fmt = extractor.getTrackFormat(i);
        String m = fmt.getString(MediaFormat.KEY_MIME);
        if (m != null && m.startsWith("audio/")) {
          audioTrackIndex = i;
          trackFormat = fmt;
          mime = m;
          break;
        }
      }
      if (audioTrackIndex < 0 || trackFormat == null || mime == null) {
        throw new IllegalStateException("No audio track found");
      }

      extractor.selectTrack(audioTrackIndex);
      long durationUs = trackFormat.containsKey(MediaFormat.KEY_DURATION)
        ? trackFormat.getLong(MediaFormat.KEY_DURATION)
        : 0L;

      int sampleRate = Math.max(8000, trackFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE)
        ? trackFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        : 44100);
      int channelCount = Math.max(1, Math.min(16, trackFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT)
        ? trackFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        : 2));
      // MediaCodec decoders output 16-bit PCM by default unless outputFormat explicitly sets KEY_PCM_ENCODING
      int pcmEncoding = AudioFormat.ENCODING_PCM_16BIT;
      if ("audio/raw".equals(mime) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && trackFormat.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
        pcmEncoding = trackFormat.getInteger(MediaFormat.KEY_PCM_ENCODING);
      }

      codec = MediaCodec.createDecoderByType(mime);
      codec.configure(trackFormat, null, null, 0);
      codec.start();

      KWeightChannel[] filters = buildFilters(channelCount, sampleRate);
      double[] chWeights = buildWeights(channelCount);

      int hopFrames = Math.max(1, sampleRate / 10); // 100ms hop => 4 hops = 400ms BS.1770 block
      double[] hopEnergies = new double[4];
      int hopSlot = 0;
      int completedHops = 0;
      int framesInHop = 0;
      double curHopEnergy = 0.0d;

      double totalWeightedEnergy = 0.0d;
      long totalFrames = 0L;
      double maxPeak = 0.0d;

      ArrayList<Double> gatedBlocks = new ArrayList<>(4096);
      MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();

      boolean inputEos = false;
      boolean outputEos = false;
      int emptyPollsAfterEos = 0;
      long startWallMs = System.currentTimeMillis();

      while (!outputEos) {
        if (System.currentTimeMillis() - startWallMs > MAX_ANALYZE_WALL_MS) {
          throw new IllegalStateException("Analyze timeout exceeded");
        }
        if (Thread.currentThread().isInterrupted()) {
          throw new InterruptedException("Analyze interrupted");
        }

        if (!inputEos) {
          int inIdx = codec.dequeueInputBuffer(DEQUEUE_TIMEOUT_US);
          if (inIdx >= 0) {
            ByteBuffer inBuf = codec.getInputBuffer(inIdx);
            if (inBuf != null) {
              int sampleSize = extractor.readSampleData(inBuf, 0);
              if (sampleSize < 0) {
                codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                inputEos = true;
              } else {
                long pts = Math.max(0L, extractor.getSampleTime());
                codec.queueInputBuffer(inIdx, 0, sampleSize, pts, 0);
                extractor.advance();
              }
            }
          }
        }

        int outIdx = codec.dequeueOutputBuffer(info, DEQUEUE_TIMEOUT_US);
        if (outIdx >= 0) {
          emptyPollsAfterEos = 0;
          if (info.size > 0 && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
            ByteBuffer outBuf = codec.getOutputBuffer(outIdx);
            if (outBuf != null && info.offset >= 0 && info.offset + info.size <= outBuf.capacity()) {
              outBuf.position(info.offset);
              outBuf.limit(info.offset + info.size);
              outBuf.order(ByteOrder.LITTLE_ENDIAN);

              int bytesPerSample = getBytesPerSample(pcmEncoding);
              int frameStride = bytesPerSample * channelCount;
              int frames = frameStride > 0 ? (info.size / frameStride) : 0;

              for (int f = 0; f < frames; f++) {
                double frameEnergy = 0.0d;
                for (int ch = 0; ch < channelCount; ch++) {
                  double raw = readPcmSample(outBuf, pcmEncoding);
                  if (!Double.isFinite(raw)) raw = 0.0d;
                  double absRaw = Math.abs(raw);
                  if (absRaw > maxPeak) maxPeak = absRaw;

                  double filtered = filters[ch].process(raw);
                  frameEnergy += chWeights[ch] * filtered * filtered;
                }
                curHopEnergy += frameEnergy;
                totalWeightedEnergy += frameEnergy;
                totalFrames++;
                framesInHop++;

                if (framesInHop >= hopFrames) {
                  hopEnergies[hopSlot] = curHopEnergy;
                  hopSlot = (hopSlot + 1) & 3;
                  completedHops++;
                  framesInHop = 0;
                  curHopEnergy = 0.0d;

                  if (completedHops >= 4) {
                    double blockEnergy = hopEnergies[0] + hopEnergies[1] + hopEnergies[2] + hopEnergies[3];
                    double blockMeanSq = blockEnergy / (4.0d * hopFrames);
                    if (blockMeanSq > 1e-12d) {
                      double blockLufs = -0.691d + 10.0d * Math.log10(blockMeanSq);
                      if (blockLufs > ABS_GATE_LUFS) {
                        gatedBlocks.add(blockMeanSq);
                      }
                    }
                  }
                }
              }
            }
          }
          codec.releaseOutputBuffer(outIdx, false);
          if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
            outputEos = true;
          }
        } else if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          MediaFormat outFmt = codec.getOutputFormat();
          int nextSr = Math.max(8000, outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)
            ? outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            : sampleRate);
          int nextCh = Math.max(1, Math.min(16, outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)
            ? outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            : channelCount));
          pcmEncoding = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && outFmt.containsKey(MediaFormat.KEY_PCM_ENCODING))
            ? outFmt.getInteger(MediaFormat.KEY_PCM_ENCODING)
            : AudioFormat.ENCODING_PCM_16BIT;
          if (nextSr != sampleRate || nextCh != channelCount) {
            sampleRate = nextSr;
            channelCount = nextCh;
            filters = buildFilters(channelCount, sampleRate);
            chWeights = buildWeights(channelCount);
            hopFrames = Math.max(1, sampleRate / 10);
            hopEnergies[0] = hopEnergies[1] = hopEnergies[2] = hopEnergies[3] = 0.0d;
            hopSlot = 0;
            completedHops = 0;
            framesInHop = 0;
            curHopEnergy = 0.0d;
          }
        } else if (outIdx == MediaCodec.INFO_TRY_AGAIN_LATER) {
          if (inputEos) {
            emptyPollsAfterEos++;
            if (emptyPollsAfterEos > MAX_STALL_POLLS_AFTER_EOS) {
              outputEos = true;
            }
          }
        }
      }

      if (totalFrames <= 0L) {
        throw new IllegalStateException("Decoded zero PCM frames");
      }

      double integratedLufs = computeIntegratedLufs(gatedBlocks, totalWeightedEnergy, totalFrames);
      long decodedDurationMs = (durationUs > 0L)
        ? (durationUs / 1000L)
        : ((totalFrames * 1000L) / Math.max(1, sampleRate));

      return new Result(
        integratedLufs,
        Math.max(1e-6d, maxPeak),
        decodedDurationMs,
        fileSize,
        lastModified,
        sampleRate
      );
    } finally {
      if (codec != null) {
        try {
          codec.stop();
        } catch (Throwable ignored) {}
        try {
          codec.release();
        } catch (Throwable ignored) {}
      }
      try {
        extractor.release();
      } catch (Throwable ignored) {}
    }
  }

  private static int getBytesPerSample(int pcmEncoding) {
    if (pcmEncoding == AudioFormat.ENCODING_PCM_FLOAT) return 4;
    if (pcmEncoding == AudioFormat.ENCODING_PCM_8BIT) return 1;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (pcmEncoding == AudioFormat.ENCODING_PCM_24BIT_PACKED) return 3;
      if (pcmEncoding == AudioFormat.ENCODING_PCM_32BIT) return 4;
    }
    return 2;
  }

  private static double readPcmSample(ByteBuffer buf, int pcmEncoding) {
    if (pcmEncoding == AudioFormat.ENCODING_PCM_FLOAT) {
      return buf.getFloat();
    }
    if (pcmEncoding == AudioFormat.ENCODING_PCM_8BIT) {
      return ((buf.get() & 0xFF) - 128) / 128.0d;
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (pcmEncoding == AudioFormat.ENCODING_PCM_24BIT_PACKED) {
        int s = (buf.get() & 0xFF)
          | ((buf.get() & 0xFF) << 8)
          | ((buf.get() & 0xFF) << 16);
        if ((s & 0x800000) != 0) s |= 0xFF000000;
        return s / 8388608.0d;
      }
      if (pcmEncoding == AudioFormat.ENCODING_PCM_32BIT) {
        return buf.getInt() / 2147483648.0d;
      }
    }
    return buf.getShort() / 32768.0d;
  }

  private static KWeightChannel[] buildFilters(int channelCount, int sampleRate) {
    KWeightChannel[] arr = new KWeightChannel[channelCount];
    for (int i = 0; i < channelCount; i++) {
      arr[i] = new KWeightChannel();
      arr[i].configure(sampleRate);
    }
    return arr;
  }

  private static double[] buildWeights(int channelCount) {
    double[] w = new double[channelCount];
    for (int i = 0; i < channelCount; i++) {
      w[i] = channelWeight(i, channelCount);
    }
    return w;
  }

  private static double computeIntegratedLufs(
    ArrayList<Double> gatedBlocks,
    double totalWeightedEnergy,
    long totalFrames
  ) {
    int count = gatedBlocks.size();
    if (count == 0) {
      double fallbackMean = totalWeightedEnergy / Math.max(1L, totalFrames);
      if (fallbackMean <= 1e-12d) return -70.0d;
      return -0.691d + 10.0d * Math.log10(fallbackMean);
    }

    // Pass 1: Ungated mean over blocks > -70 LUFS
    double sum1 = 0.0d;
    for (int i = 0; i < count; i++) {
      sum1 += gatedBlocks.get(i);
    }
    double mean1 = sum1 / count;
    double relThresholdLufs = -0.691d + 10.0d * Math.log10(Math.max(1e-12d, mean1)) - 10.0d;
    double relThresholdMeanSq = Math.pow(10.0d, (relThresholdLufs + 0.691d) / 10.0d);

    // Pass 2: Relative-gated mean over blocks > (ungated - 10 LU)
    double sum2 = 0.0d;
    int count2 = 0;
    for (int i = 0; i < count; i++) {
      double z = gatedBlocks.get(i);
      if (z > relThresholdMeanSq) {
        sum2 += z;
        count2++;
      }
    }
    double finalMean = count2 > 0 ? (sum2 / count2) : mean1;
    double lufs = -0.691d + 10.0d * Math.log10(Math.max(1e-12d, finalMean));
    return Math.max(-70.0d, Math.min(0.0d, lufs));
  }
}
