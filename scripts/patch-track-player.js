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

// 1. Biquad.java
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
        if (Math.abs(gainDb) < 0.01d || sampleRate <= 0.0d) {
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

// 2. DspEqualizerProcessor.java (Media3 BaseAudioProcessor)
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

    private static DspEqualizerProcessor instance;
    private Biquad[][] filters;
    private volatile boolean enabled = false;
    private final float[] gains = new float[BAND_COUNT];
    private int channelCount = 2;
    private int sampleRate = 44100;
    private int encoding = C.ENCODING_PCM_16BIT;
    private boolean encodingSupported = true;
    private volatile int errorStreak = 0;

    private DspEqualizerProcessor() {
    }

    public static synchronized DspEqualizerProcessor getInstance() {
        if (instance == null) {
            instance = new DspEqualizerProcessor();
        }
        return instance;
    }

    private boolean allZero() {
        for (float g : this.gains) {
            if (Math.abs(g) > 0.01f) return false;
        }
        return true;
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

    private synchronized void rebuildFilters() {
        this.filters = new Biquad[this.channelCount][BAND_COUNT];
        for (int ch = 0; ch < this.channelCount; ch++) {
            for (int b = 0; b < BAND_COUNT; b++) {
                Biquad filter = new Biquad();
                filter.setPeaking(this.sampleRate, FREQUENCIES[b], this.gains[b], Q);
                this.filters[ch][b] = filter;
            }
        }
    }

    private synchronized void resetStates() {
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
        return this.encodingSupported && this.errorStreak < 3;
    }

    @Override
    protected AudioFormat onConfigure(AudioFormat inputAudioFormat) throws UnhandledAudioFormatException {
        this.encoding = inputAudioFormat.encoding;
        this.channelCount = Math.max(1, inputAudioFormat.channelCount);
        this.sampleRate = Math.max(1, inputAudioFormat.sampleRate);
        this.encodingSupported = isEncodingSupported(this.encoding)
            && inputAudioFormat.channelCount >= 1
            && inputAudioFormat.sampleRate > 0;
        try {
            rebuildFilters();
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
    }

    @Override
    public void queueInput(ByteBuffer inputBuffer) {
        AudioFormat fmt = this.inputAudioFormat;
        if (fmt == null || fmt == AudioFormat.NOT_SET || !inputBuffer.hasRemaining()) {
            return;
        }
        int bytesPerFrame = fmt.bytesPerFrame;
        int channels = fmt.channelCount;
        int remaining = inputBuffer.remaining();
        int frameCount = remaining / bytesPerFrame;

        if (!this.enabled || allZero() || this.filters == null) {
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
            inputBuffer.position(inputBuffer.limit());
            this.errorStreak = 0;
        } catch (Throwable t) {
            this.errorStreak++;
            Log.w(TAG, "queueInput failed, bypass: " + t.getMessage());
            ByteBuffer out = replaceOutputBuffer(inputBuffer.remaining());
            out.order(ByteOrder.LITTLE_ENDIAN);
            out.put(inputBuffer);
            out.flip();
        }
    }

    public synchronized void setEnabled(boolean enabled) {
        this.enabled = enabled;
        resetStates();
    }

    public synchronized void setGains(float[] newGains) {
        if (newGains != null) {
            for (int i = 0; i < BAND_COUNT; i++) {
                this.gains[i] = i < newGains.length ? newGains[i] : 0.0f;
            }
        }
        rebuildFilters();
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
        DspEqualizerProcessor.getInstance().setEnabled(enabled);
    }

    public static void setGains(float[] gains) {
        DspEqualizerProcessor.getInstance().setGains(gains);
    }
}
`
fs.writeFileSync(path.join(dspDir, 'DspEqualizerBridge.java'), dspBridgeJava, 'utf8')

// 3. Patch MusicManager.java to attach DspEqualizerProcessor
const musicManagerPath = path.join(baseJava, 'service', 'MusicManager.java')
let mm = fs.readFileSync(musicManagerPath, 'utf8')
if (!mm.includes('DspEqualizerProcessor')) {
  mm = mm.replace(
    'import androidx.media3.exoplayer.LoadControl;',
    `import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.exoplayer.LoadControl;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import com.guichaguri.trackplayer.dsp.DspEqualizerProcessor;`,
  )
  mm = mm.replace(
    'DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(service);',
    `DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(service) {
            @Override
            protected AudioSink buildAudioSink(Context context, boolean enableFloatOutput, boolean enableAudioTrackPlaybackParams) {
                Log.d(Utils.LOG, "buildAudioSink: attach DspEqualizerProcessor");
                return new DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .setAudioProcessors(new AudioProcessor[]{DspEqualizerProcessor.getInstance()})
                    .build();
            }
        };`,
  )
  fs.writeFileSync(musicManagerPath, mm, 'utf8')
  console.log('[patch-track-player] Patched MusicManager.java (DspEqualizerProcessor)')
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
      updatePlaybackState(manager.getPlayback());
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

console.log('[patch-track-player] Done.')
