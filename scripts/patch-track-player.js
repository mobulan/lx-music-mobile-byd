/**
 * Idempotent BYD DiLink + 10-band DSP Equalizer patch for react-native-track-player.
 * Automatically invoked via npm "postinstall".
 */
const fs = require('fs')
const path = require('path')

const baseJava = path.join(
  __dirname,
  '..',
  'node_modules',
  'react-native-track-player',
  'android',
  'src',
  'main',
  'java',
  'com',
  'guichaguri',
  'trackplayer',
)

if (!fs.existsSync(baseJava)) {
  console.log('[patch-track-player] react-native-track-player not installed yet, skipping.')
  process.exit(0)
}

const dspDir = path.join(baseJava, 'dsp')
fs.mkdirSync(dspDir, { recursive: true })

// 1. Biquad.java (with Nyquist stability guard for <=32kHz streams)
const biquadJava = `package com.guichaguri.trackplayer.dsp;

final class Biquad {
    private double b0 = 1.0d;
    private double b1 = 0.0d;
    private double b2 = 0.0d;
    private double a1 = 0.0d;
    private double a2 = 0.0d;

    private double x1 = 0.0d;
    private double x2 = 0.0d;
    private double y1 = 0.0d;
    private double y2 = 0.0d;

    private void resetCoeffs() {
        this.b0 = 1.0d;
        this.b1 = 0.0d;
        this.b2 = 0.0d;
        this.a1 = 0.0d;
        this.a2 = 0.0d;
    }

    public double process(double x0) {
        double y0 = (this.b0 * x0) + (this.b1 * this.x1) + (this.b2 * this.x2)
            - (this.a1 * this.y1) - (this.a2 * this.y2);
        if (!Double.isFinite(y0)) {
            reset();
            return x0;
        }
        this.x2 = this.x1;
        this.x1 = x0;
        this.y2 = this.y1;
        this.y1 = y0;
        return y0;
    }

    public void reset() {
        this.x1 = 0.0d;
        this.x2 = 0.0d;
        this.y1 = 0.0d;
        this.y2 = 0.0d;
    }

    public void setPeaking(double sampleRate, double centerFreq, double gainDb, double q) {
        // Guard against Nyquist violation (e.g., 16kHz band on 22.05kHz/24kHz streams)
        if (Math.abs(gainDb) < 0.01d || sampleRate <= 0.0d || centerFreq <= 0.0d || centerFreq >= sampleRate * 0.45d) {
            resetCoeffs();
            return;
        }
        double a = Math.pow(10.0d, gainDb / 40.0d);
        double w0 = (centerFreq * 2.0d * Math.PI) / sampleRate;
        double cosW0 = Math.cos(w0);
        double alpha = Math.sin(w0) / (2.0d * q);
        double a0 = 1.0d + (alpha / a);
        this.b0 = (1.0d + (alpha * a)) / a0;
        this.b1 = (-2.0d * cosW0) / a0;
        this.b2 = (1.0d - (alpha * a)) / a0;
        this.a1 = (-2.0d * cosW0) / a0;
        this.a2 = (1.0d - (alpha / a)) / a0;
    }
}
`

// 2. DspEqualizerProcessor.java (per-sink instance, thread-safe volatile snapshot, safe error recovery)
const dspEqJava = `package com.guichaguri.trackplayer.dsp;

import android.util.Log;
import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

@UnstableApi
public class DspEqualizerProcessor extends BaseAudioProcessor {
    public static final int BAND_COUNT = 10;
    public static final int[] FREQUENCIES = {31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000};
    private static final double Q = 1.41d;
    private static final String TAG = "DspEq";

    private static final class ConfigSnapshot {
        final int version;
        final boolean enabled;
        final float[] gains;
        final boolean allZero;

        ConfigSnapshot(int version, boolean enabled, float[] gains) {
            this.version = version;
            this.enabled = enabled;
            this.gains = gains;
            boolean zero = true;
            for (float g : gains) {
                if (Math.abs(g) > 0.01f) {
                    zero = false;
                    break;
                }
            }
            this.allZero = zero;
        }
    }

    private static volatile ConfigSnapshot sharedConfig = new ConfigSnapshot(0, false, new float[BAND_COUNT]);
    private static final Object CONFIG_LOCK = new Object();

    public static void updateEnabled(boolean enabled) {
        synchronized (CONFIG_LOCK) {
            ConfigSnapshot prev = sharedConfig;
            sharedConfig = new ConfigSnapshot(prev.version + 1, enabled, prev.gains);
        }
    }

    public static void updateGains(float[] newGains) {
        float[] copy = new float[BAND_COUNT];
        if (newGains != null) {
            for (int i = 0; i < BAND_COUNT; i++) {
                float val = i < newGains.length ? newGains[i] : 0.0f;
                copy[i] = Float.isFinite(val) ? Math.max(-15.0f, Math.min(15.0f, val)) : 0.0f;
            }
        }
        synchronized (CONFIG_LOCK) {
            ConfigSnapshot prev = sharedConfig;
            sharedConfig = new ConfigSnapshot(prev.version + 1, prev.enabled, copy);
        }
    }

    private Biquad[][] filters;
    private int appliedVersion = -1;
    private int channelCount = 2;
    private int sampleRate = 44100;
    private int encoding = C.ENCODING_PCM_16BIT;
    private boolean encodingSupported = true;
    private int errorStreak = 0;

    public DspEqualizerProcessor() {
    }

    private static boolean isEncodingSupported(int enc) {
        return enc == C.ENCODING_PCM_16BIT
            || enc == C.ENCODING_PCM_FLOAT
            || enc == C.ENCODING_PCM_24BIT
            || enc == C.ENCODING_PCM_32BIT;
    }

    private double readSample(ByteBuffer buf, int enc) {
        if (enc == C.ENCODING_PCM_16BIT) {
            return buf.getShort() / 32768.0d;
        }
        if (enc == C.ENCODING_PCM_FLOAT) {
            return buf.getFloat();
        }
        if (enc == C.ENCODING_PCM_24BIT) {
            int sample = (buf.get() & 0xFF)
                | ((buf.get() & 0xFF) << 8)
                | ((buf.get() & 0xFF) << 16);
            if ((sample & 0x800000) != 0) sample |= 0xFF000000;
            return sample / 8388608.0d;
        }
        if (enc == C.ENCODING_PCM_32BIT) {
            return buf.getInt() / 2147483648.0d;
        }
        return buf.getShort() / 32768.0d;
    }

    private void writeSample(ByteBuffer buf, int enc, double val) {
        double clamped = Math.max(-1.0d, Math.min(1.0d, val));
        if (enc == C.ENCODING_PCM_FLOAT) {
            buf.putFloat((float) clamped);
            return;
        }
        if (enc == C.ENCODING_PCM_24BIT) {
            int v = Math.max(-8388608, Math.min(8388607, (int) Math.round(clamped * 8388607.0d)));
            buf.put((byte) (v & 0xFF));
            buf.put((byte) ((v >> 8) & 0xFF));
            buf.put((byte) ((v >> 16) & 0xFF));
            return;
        }
        if (enc == C.ENCODING_PCM_32BIT) {
            buf.putInt((int) Math.round(clamped * 2147483647.0d));
            return;
        }
        buf.putShort((short) Math.round(clamped * 32767.0d));
    }

    private void rebuildFilters(ConfigSnapshot cfg) {
        Biquad[][] next = new Biquad[this.channelCount][BAND_COUNT];
        for (int ch = 0; ch < this.channelCount; ch++) {
            for (int b = 0; b < BAND_COUNT; b++) {
                Biquad filter = new Biquad();
                filter.setPeaking(this.sampleRate, FREQUENCIES[b], cfg.gains[b], Q);
                next[ch][b] = filter;
            }
        }
        this.filters = next;
        this.appliedVersion = cfg.version;
    }

    private void resetStates() {
        if (this.filters != null) {
            for (Biquad[] chFilters : this.filters) {
                for (Biquad b : chFilters) {
                    b.reset();
                }
            }
        }
    }

    @Override
    public boolean isActive() {
        return super.isActive() && this.encodingSupported && this.errorStreak < 3;
    }

    @Override
    protected AudioFormat onConfigure(AudioFormat inputAudioFormat) throws UnhandledAudioFormatException {
        this.encoding = inputAudioFormat.encoding;
        this.channelCount = Math.max(1, inputAudioFormat.channelCount);
        this.sampleRate = Math.max(1, inputAudioFormat.sampleRate);
        this.errorStreak = 0;
        this.encodingSupported = isEncodingSupported(this.encoding)
            && inputAudioFormat.channelCount >= 1
            && inputAudioFormat.sampleRate > 0;
        try {
            rebuildFilters(sharedConfig);
        } catch (Throwable t) {
            this.encodingSupported = false;
            this.filters = null;
            Log.w(TAG, "onConfigure rebuildFilters failed, bypass: " + t.getMessage());
        }
        return inputAudioFormat;
    }

    @Override
    protected void onFlush() {
        resetStates();
    }

    @Override
    protected void onReset() {
        resetStates();
        this.filters = null;
        this.appliedVersion = -1;
    }

    @Override
    public void queueInput(ByteBuffer inputBuffer) {
        AudioFormat fmt = this.inputAudioFormat;
        if (fmt == null || fmt == AudioFormat.NOT_SET || !inputBuffer.hasRemaining()) {
            return;
        }
        int startPos = inputBuffer.position();
        int remaining = inputBuffer.remaining();
        int bytesPerFrame = fmt.bytesPerFrame;
        int channels = fmt.channelCount;
        if (bytesPerFrame <= 0 || channels <= 0) {
            ByteBuffer out = replaceOutputBuffer(remaining);
            out.order(ByteOrder.LITTLE_ENDIAN);
            out.put(inputBuffer);
            out.flip();
            return;
        }
        int frameCount = remaining / bytesPerFrame;

        ConfigSnapshot cfg = sharedConfig;
        if (!cfg.enabled || cfg.allZero || frameCount <= 0) {
            ByteBuffer out = replaceOutputBuffer(remaining);
            out.order(ByteOrder.LITTLE_ENDIAN);
            out.put(inputBuffer);
            out.flip();
            return;
        }

        try {
            if (this.filters == null || this.filters.length != channels || this.appliedVersion != cfg.version) {
                rebuildFilters(cfg);
            }
            ByteBuffer out = replaceOutputBuffer(frameCount * bytesPerFrame);
            out.order(ByteOrder.LITTLE_ENDIAN);
            inputBuffer.order(ByteOrder.LITTLE_ENDIAN);
            int enc = fmt.encoding;
            Biquad[][] localFilters = this.filters;
            for (int f = 0; f < frameCount; f++) {
                for (int ch = 0; ch < channels; ch++) {
                    double sample = readSample(inputBuffer, enc);
                    for (Biquad b : localFilters[ch]) {
                        sample = b.process(sample);
                    }
                    writeSample(out, enc, sample);
                }
            }
            out.flip();
            inputBuffer.position(startPos + frameCount * bytesPerFrame);
            this.errorStreak = 0;
        } catch (Throwable t) {
            this.errorStreak++;
            Log.w(TAG, "queueInput failed, bypass: " + t.getMessage());
            inputBuffer.position(startPos);
            ByteBuffer out = replaceOutputBuffer(inputBuffer.remaining());
            out.order(ByteOrder.LITTLE_ENDIAN);
            out.put(inputBuffer);
            out.flip();
        }
    }
}
`

fs.writeFileSync(path.join(dspDir, 'Biquad.java'), biquadJava, 'utf8')
fs.writeFileSync(path.join(dspDir, 'DspEqualizerProcessor.java'), dspEqJava, 'utf8')

// 2b. DspEqualizerBridge.java (decouples :app from Media3 compile classpath)
const dspBridgeJava = `package com.guichaguri.trackplayer.dsp;

public final class DspEqualizerBridge {
    public static final int BAND_COUNT = DspEqualizerProcessor.BAND_COUNT;
    public static final int[] FREQUENCIES = DspEqualizerProcessor.FREQUENCIES;

    private DspEqualizerBridge() {
    }

    public static void setEnabled(boolean enabled) {
        DspEqualizerProcessor.updateEnabled(enabled);
    }

    public static void setGains(float[] gains) {
        DspEqualizerProcessor.updateGains(gains);
    }
}
`
fs.writeFileSync(path.join(dspDir, 'DspEqualizerBridge.java'), dspBridgeJava, 'utf8')

// 2c. LoudnessGainProcessor.java (lossless linear 64-bit float ReplayGain / EBU R128 stage)
const loudnessProcessorJava = `package com.guichaguri.trackplayer.dsp;

import android.util.Log;
import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Audiophile pure-linear loudness leveling processor (zero dynamic compression / zero limiting).
 * - Scales PCM in 64-bit double precision using track peak headroom guard (-0.5 dBFS ceiling)
 * - Smoothly ramps gain over ~45ms on mid-track updates to eliminate audible clicks/pops
 * - Applies mastering-grade 1-LSB TPDF dither when scaling 16-bit PCM
 * - Bit-exact zero-overhead bypass when disabled or unity gain
 */
@UnstableApi
public class LoudnessGainProcessor extends BaseAudioProcessor {
    private static final String TAG = "LoudnessGain";
    private static final double HEADROOM_CEILING = 0.9440608762859234d; // -0.5 dBFS true-peak margin
    private static final double MIN_LINEAR = 0.06309573444801933d; // -24 dB
    private static final double MAX_LINEAR = 3.9810717055349722d;  // +12 dB

    private static final class GainState {
        final boolean enabled;
        final double targetLinear;

        GainState(boolean enabled, double targetLinear) {
            this.enabled = enabled;
            this.targetLinear = targetLinear;
        }
    }

    private static volatile GainState sharedState = new GainState(false, 1.0d);

    public static void updateGain(boolean enabled, double gainDb, double peakLinear) {
        if (!enabled || !Double.isFinite(gainDb)) {
            sharedState = new GainState(false, 1.0d);
            return;
        }
        double clampedDb = Math.max(-24.0d, Math.min(12.0d, gainDb));
        double rawLinear = Math.pow(10.0d, clampedDb / 20.0d);
        double safeLinear;
        if (Double.isFinite(peakLinear) && peakLinear > 1e-6d) {
            double maxSafe = HEADROOM_CEILING / peakLinear;
            safeLinear = Math.min(rawLinear, maxSafe);
        } else {
            // Without verified peak data, never amplify above unity (prevent clipping)
            safeLinear = Math.min(rawLinear, 1.0d);
        }
        safeLinear = Math.max(MIN_LINEAR, Math.min(MAX_LINEAR, safeLinear));
        sharedState = new GainState(true, safeLinear);
    }

    public static void resetShared() {
        sharedState = new GainState(false, 1.0d);
    }

    private int sampleRate = 44100;
    private int channelCount = 2;
    private int encoding = C.ENCODING_PCM_16BIT;
    private boolean encodingSupported = true;
    private double currentGain = 1.0d;
    private long prngState = 0x9E3779B97F4A7C15L;
    private int errorStreak = 0;

    private static boolean isEncodingSupported(int enc) {
        return enc == C.ENCODING_PCM_16BIT
            || enc == C.ENCODING_PCM_FLOAT
            || enc == C.ENCODING_PCM_24BIT
            || enc == C.ENCODING_PCM_32BIT;
    }

    private double nextUniform01() {
        long x = this.prngState;
        x ^= (x << 13);
        x ^= (x >>> 7);
        x ^= (x << 17);
        this.prngState = x;
        return ((x >>> 11) * 0x1.0p-53);
    }

    private double readSample(ByteBuffer buf, int enc) {
        if (enc == C.ENCODING_PCM_16BIT) {
            return buf.getShort() / 32768.0d;
        }
        if (enc == C.ENCODING_PCM_FLOAT) {
            return buf.getFloat();
        }
        if (enc == C.ENCODING_PCM_24BIT) {
            int sample = (buf.get() & 0xFF)
                | ((buf.get() & 0xFF) << 8)
                | ((buf.get() & 0xFF) << 16);
            if ((sample & 0x800000) != 0) sample |= 0xFF000000;
            return sample / 8388608.0d;
        }
        if (enc == C.ENCODING_PCM_32BIT) {
            return buf.getInt() / 2147483648.0d;
        }
        return buf.getShort() / 32768.0d;
    }

    private void writeSample(ByteBuffer buf, int enc, double val) {
        if (!Double.isFinite(val)) val = 0.0d;
        if (enc == C.ENCODING_PCM_16BIT) {
            double dither = (nextUniform01() - nextUniform01()) / 32768.0d;
            double clamped = Math.max(-1.0d, Math.min(1.0d, val + dither));
            long rounded = Math.round(clamped * 32767.0d);
            buf.putShort((short) Math.max(-32768L, Math.min(32767L, rounded)));
            return;
        }
        double clamped = Math.max(-1.0d, Math.min(1.0d, val));
        if (enc == C.ENCODING_PCM_FLOAT) {
            buf.putFloat((float) clamped);
            return;
        }
        if (enc == C.ENCODING_PCM_24BIT) {
            int v = Math.max(-8388608, Math.min(8388607, (int) Math.round(clamped * 8388607.0d)));
            buf.put((byte) (v & 0xFF));
            buf.put((byte) ((v >> 8) & 0xFF));
            buf.put((byte) ((v >> 16) & 0xFF));
            return;
        }
        if (enc == C.ENCODING_PCM_32BIT) {
            buf.putInt((int) Math.round(clamped * 2147483647.0d));
            return;
        }
        buf.putShort((short) Math.round(clamped * 32767.0d));
    }

    @Override
    public boolean isActive() {
        return super.isActive() && this.encodingSupported && this.errorStreak < 3;
    }

    @Override
    protected AudioFormat onConfigure(AudioFormat inputAudioFormat) throws UnhandledAudioFormatException {
        this.encoding = inputAudioFormat.encoding;
        this.channelCount = Math.max(1, inputAudioFormat.channelCount);
        this.sampleRate = Math.max(8000, inputAudioFormat.sampleRate);
        this.errorStreak = 0;
        this.encodingSupported = isEncodingSupported(this.encoding)
            && inputAudioFormat.channelCount >= 1
            && inputAudioFormat.sampleRate > 0;
        GainState st = sharedState;
        this.currentGain = st.enabled ? st.targetLinear : 1.0d;
        return inputAudioFormat;
    }

    @Override
    protected void onFlush() {
        // Snap immediately to new track's balanced gain on track switch / seek
        GainState st = sharedState;
        this.currentGain = st.enabled ? st.targetLinear : 1.0d;
    }

    @Override
    protected void onReset() {
        this.currentGain = 1.0d;
        this.errorStreak = 0;
    }

    @Override
    public void queueInput(ByteBuffer inputBuffer) {
        AudioFormat fmt = this.inputAudioFormat;
        if (fmt == null || fmt == AudioFormat.NOT_SET || !inputBuffer.hasRemaining()) {
            return;
        }
        int startPos = inputBuffer.position();
        int remaining = inputBuffer.remaining();
        int bytesPerFrame = fmt.bytesPerFrame;
        int channels = fmt.channelCount;
        if (bytesPerFrame <= 0 || channels <= 0) {
            ByteBuffer out = replaceOutputBuffer(remaining);
            out.order(ByteOrder.LITTLE_ENDIAN);
            out.put(inputBuffer);
            out.flip();
            return;
        }

        GainState st = sharedState;
        double target = st.enabled ? st.targetLinear : 1.0d;
        int frameCount = remaining / bytesPerFrame;

        // Bit-exact zero-overhead bypass when unity gain is settled
        if (frameCount <= 0 || (Math.abs(this.currentGain - 1.0d) < 1e-5d && Math.abs(target - 1.0d) < 1e-5d)) {
            this.currentGain = target;
            ByteBuffer out = replaceOutputBuffer(remaining);
            out.order(ByteOrder.LITTLE_ENDIAN);
            out.put(inputBuffer);
            out.flip();
            return;
        }

        try {
            ByteBuffer out = replaceOutputBuffer(frameCount * bytesPerFrame);
            out.order(ByteOrder.LITTLE_ENDIAN);
            inputBuffer.order(ByteOrder.LITTLE_ENDIAN);
            int enc = fmt.encoding;

            double g = this.currentGain;
            double diff = target - g;
            // Smooth ~45ms ramp across frames to prevent any audible click on mid-track gain change
            double maxStepPerFrame = Math.max(1e-6d, Math.abs(diff) / Math.max(64.0d, this.sampleRate * 0.045d));
            if (Math.abs(diff) < 1e-5d) {
                g = target;
                diff = 0.0d;
            }

            for (int f = 0; f < frameCount; f++) {
                if (diff != 0.0d) {
                    if (Math.abs(target - g) <= maxStepPerFrame) {
                        g = target;
                        diff = 0.0d;
                    } else {
                        g += (diff > 0.0d ? maxStepPerFrame : -maxStepPerFrame);
                    }
                }
                for (int ch = 0; ch < channels; ch++) {
                    double sample = readSample(inputBuffer, enc) * g;
                    writeSample(out, enc, sample);
                }
            }
            this.currentGain = g;
            out.flip();
            inputBuffer.position(startPos + frameCount * bytesPerFrame);
            this.errorStreak = 0;
        } catch (Throwable t) {
            this.errorStreak++;
            Log.w(TAG, "queueInput failed, bypass: " + t.getMessage());
            inputBuffer.position(startPos);
            ByteBuffer out = replaceOutputBuffer(inputBuffer.remaining());
            out.order(ByteOrder.LITTLE_ENDIAN);
            out.put(inputBuffer);
            out.flip();
        }
    }
}
`
fs.writeFileSync(path.join(dspDir, 'LoudnessGainProcessor.java'), loudnessProcessorJava, 'utf8')

// 2d. LoudnessGainBridge.java (decouples :app from Media3 compile classpath)
const loudnessBridgeJava = `package com.guichaguri.trackplayer.dsp;

public final class LoudnessGainBridge {
    private LoudnessGainBridge() {
    }

    public static void setGain(boolean enabled, double gainDb, double peakLinear) {
        LoudnessGainProcessor.updateGain(enabled, gainDb, peakLinear);
    }

    public static void reset() {
        LoudnessGainProcessor.resetShared();
    }
}
`
fs.writeFileSync(path.join(dspDir, 'LoudnessGainBridge.java'), loudnessBridgeJava, 'utf8')

// 3. Patch MusicManager.java to attach LoudnessGainProcessor + DspEqualizerProcessor per DefaultAudioSink
const musicManagerPath = path.join(baseJava, 'service', 'MusicManager.java')
let mm = fs.readFileSync(musicManagerPath, 'utf8')
if (!mm.includes('DspEqualizerProcessor')) {
  mm = mm.replace(
    'import androidx.media3.exoplayer.LoadControl;',
    `import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.exoplayer.LoadControl;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import com.guichaguri.trackplayer.dsp.DspEqualizerProcessor;
import com.guichaguri.trackplayer.dsp.LoudnessGainProcessor;`,
  )
  mm = mm.replace(
    'DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(service);',
    `DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(service) {
            @Override
            protected AudioSink buildAudioSink(Context context, boolean enableFloatOutput, boolean enableAudioTrackPlaybackParams) {
                Log.d(Utils.LOG, "buildAudioSink: attach LoudnessGainProcessor + DspEqualizerProcessor");
                return new DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .setAudioProcessors(new AudioProcessor[]{new LoudnessGainProcessor(), new DspEqualizerProcessor()})
                    .build();
            }
        };`,
  )
  fs.writeFileSync(musicManagerPath, mm, 'utf8')
  console.log('[patch-track-player] Patched MusicManager.java (LoudnessGainProcessor + DspEqualizerProcessor)')
} else {
  let mmChanged = false
  if (mm.includes('DspEqualizerProcessor.getInstance()')) {
    mm = mm.replace('DspEqualizerProcessor.getInstance()', 'new DspEqualizerProcessor()')
    mmChanged = true
  }
  if (!mm.includes('LoudnessGainProcessor')) {
    mm = mm.replace(
      'import com.guichaguri.trackplayer.dsp.DspEqualizerProcessor;',
      'import com.guichaguri.trackplayer.dsp.DspEqualizerProcessor;\nimport com.guichaguri.trackplayer.dsp.LoudnessGainProcessor;',
    )
    mm = mm.replace(
      '.setAudioProcessors(new AudioProcessor[]{new DspEqualizerProcessor()})',
      '.setAudioProcessors(new AudioProcessor[]{new LoudnessGainProcessor(), new DspEqualizerProcessor()})',
    )
    mmChanged = true
  }
  if (mmChanged) {
    fs.writeFileSync(musicManagerPath, mm, 'utf8')
    console.log('[patch-track-player] Upgraded MusicManager.java with LoudnessGainProcessor')
  }
}

// 4. Patch MetadataManager.java for BYD DiLink SR mini-card & steering wheel keys
const metadataManagerPath = path.join(baseJava, 'service', 'metadata', 'MetadataManager.java')
let mdm = fs.readFileSync(metadataManagerPath, 'utf8')
if (!mdm.includes('session.setSessionActivity')) {
  mdm = mdm.replace(
    'session.setFlags(MediaSessionCompat.FLAG_HANDLES_QUEUE_COMMANDS);',
    'session.setFlags(MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS | MediaSessionCompat.FLAG_HANDLES_QUEUE_COMMANDS);',
  )
  mdm = mdm.replace(
    'builder.setContentIntent(PendingIntent.getActivity(context, 0, openApp, PendingIntent.FLAG_CANCEL_CURRENT));',
    `int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
            : PendingIntent.FLAG_CANCEL_CURRENT;
        PendingIntent contentIntent = PendingIntent.getActivity(context, 0, openApp, piFlags);
        builder.setContentIntent(contentIntent);
        session.setSessionActivity(contentIntent);`,
  )
  mdm = mdm.replace(
    `    public void updateTitles(Bundle data) {
      if (prevMetadata == null) return;
      if (data.containsKey("title")) {
        prevMetadata.putString(METADATA_KEY_TITLE, data.getString("title"));
      }
      if (data.containsKey("artist")) {
        prevMetadata.putString(METADATA_KEY_ARTIST, data.getString("artist"));
      }
      if (data.containsKey("album")) {
        prevMetadata.putString(METADATA_KEY_ALBUM, data.getString("album"));
      }
      if (data.containsKey("lyric")) {
        prevMetadata.putString("android.media.metadata.LYRICS", data.getString("lyric"));
      }
      session.setMetadata(prevMetadata.build());
      updatePlaybackState(manager.getPlayback());
    }`,
    `    public void updateTitles(Bundle data) {
      if (prevMetadata == null) return;
      if (data.containsKey("title")) {
        String title = data.getString("title");
        prevMetadata.putString(METADATA_KEY_TITLE, title);
        builder.setContentTitle(title);
      }
      if (data.containsKey("artist")) {
        String artist = data.getString("artist");
        prevMetadata.putString(METADATA_KEY_ARTIST, artist);
        builder.setContentText(artist);
      }
      if (data.containsKey("album")) {
        String album = data.getString("album");
        prevMetadata.putString(METADATA_KEY_ALBUM, album);
        builder.setSubText(album);
      }
      if (data.containsKey("lyric")) {
        String lrc = data.getString("lyric");
        prevMetadata.putString("android.media.metadata.LYRICS", lrc == null ? "" : lrc);
      }
      session.setMetadata(prevMetadata.build());
      if (manager.getPlayback() != null) {
        updatePlaybackState(manager.getPlayback());
      }
      updateNotification();
    }`,
  )
  mdm = mdm.replace(
    'metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, prevArtResource);',
    `metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, prevArtResource);
            metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, prevArtResource);
            metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON, prevArtResource);`,
  )
  mdm = mdm.replace(
    'metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, resource);',
    `metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, resource);
                        metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, resource);
                        metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON, resource);`,
  )
  fs.writeFileSync(metadataManagerPath, mdm, 'utf8')
  console.log('[patch-track-player] Patched MetadataManager.java (BYD sessionActivity, artwork, updateTitles)')
} else if (mdm.includes('updatePlaybackState(manager.getPlayback());') && !mdm.includes('if (manager.getPlayback() != null)')) {
  mdm = mdm.replace(
    'updatePlaybackState(manager.getPlayback());',
    'if (manager.getPlayback() != null) {\n        updatePlaybackState(manager.getPlayback());\n      }',
  )
  fs.writeFileSync(metadataManagerPath, mdm, 'utf8')
  console.log('[patch-track-player] Added null guard in MetadataManager.updateTitles')
}

// 5. Patch TrackMetadata.java so local file:// artwork doesn't break BYD launcher URI loading
const trackMetaPath = path.join(baseJava, 'service', 'models', 'TrackMetadata.java')
let tm = fs.readFileSync(trackMetaPath, 'utf8')
if (!tm.includes('!artUriStr.startsWith("file://")')) {
  tm = tm.replace(
    `        if (artwork != null) {
            builder.putString(METADATA_KEY_ART_URI, artwork.toString());
        }`,
    `        if (artwork != null) {
            String artUriStr = artwork.toString();
            if (!artUriStr.startsWith("file://")) {
                builder.putString(METADATA_KEY_ART_URI, artUriStr);
            }
        }`,
  )
  fs.writeFileSync(trackMetaPath, tm, 'utf8')
  console.log('[patch-track-player] Patched TrackMetadata.java (local file:// artwork URI safety)')
}

// 6. Patch MusicModule.java to use startForegroundService on API 26+ (prevent background startService crash)
const musicModulePath = path.join(baseJava, 'module', 'MusicModule.java')
let modSrc = fs.readFileSync(musicModulePath, 'utf8')
if (!modSrc.includes('startForegroundService')) {
  if (!modSrc.includes('androidx.core.content.ContextCompat')) {
    modSrc = modSrc.replace(
      'import android.content.Intent;',
      'import android.content.Intent;\nimport androidx.core.content.ContextCompat;',
    )
  }
  modSrc = modSrc.replace(
    'context.startService(intent);',
    'ContextCompat.startForegroundService(context, intent);',
  )
  fs.writeFileSync(musicModulePath, modSrc, 'utf8')
  console.log('[patch-track-player] Patched MusicModule.java (startForegroundService for API 26+)')
}

// 7. Patch MusicService.java to avoid recreating MusicManager on repeated onStartCommand calls
//    and ensure startForeground is satisfied on API 26+ when started via startForegroundService
const musicServicePath = path.join(baseJava, 'service', 'MusicService.java')
let svcSrc = fs.readFileSync(musicServicePath, 'utf8')
let svcChanged = false
if (svcSrc.includes('manager = new MusicManager(this);') && !svcSrc.includes('if (manager == null)')) {
  svcSrc = svcSrc.replace(
    '        manager = new MusicManager(this);\n        handler = new Handler();',
    '        if (manager == null) {\n            manager = new MusicManager(this);\n        }\n        if (handler == null) {\n            handler = new Handler();\n        }',
  )
  svcChanged = true
}
if (!svcSrc.includes('// [BYD] ensure foreground onStartCommand v2')) {
  if (svcSrc.includes('// [BYD] ensure foreground onStartCommand\n')) {
    svcSrc = svcSrc.replace(
      / {8}\/\/ \[BYD\] ensure foreground onStartCommand[\s\S]*?super\.onStartCommand\(intent, flags, startId\);/,
      '        // [BYD] ensure foreground onStartCommand v2\n        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O && (manager == null || manager.getMetadata() == null || !manager.getMetadata().getSession().isActive())) {\n            String channel = Utils.getNotificationChannel(this);\n            startForeground(1, new NotificationCompat.Builder(this, channel).build());\n        }\n        super.onStartCommand(intent, flags, startId);',
    )
  } else {
    svcSrc = svcSrc.replace(
      '        super.onStartCommand(intent, flags, startId);',
      '        // [BYD] ensure foreground onStartCommand v2\n        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O && (manager == null || manager.getMetadata() == null || !manager.getMetadata().getSession().isActive())) {\n            String channel = Utils.getNotificationChannel(this);\n            startForeground(1, new NotificationCompat.Builder(this, channel).build());\n        }\n        super.onStartCommand(intent, flags, startId);',
    )
  }
  svcChanged = true
}
if (svcChanged) {
  fs.writeFileSync(musicServicePath, svcSrc, 'utf8')
  console.log('[patch-track-player] Patched MusicService.java (idempotent manager + foreground safety)')
}

console.log('[patch-track-player] Done.')
