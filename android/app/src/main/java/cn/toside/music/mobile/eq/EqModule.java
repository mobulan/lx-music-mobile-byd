package cn.toside.music.mobile.eq;

import android.util.Log;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableArray;
import com.guichaguri.trackplayer.dsp.DspEqualizerBridge;
import java.util.ArrayList;
import java.util.List;

public class EqModule extends ReactContextBaseJavaModule {
  private static final String TAG = "EqModule";

  public EqModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "EqModule";
  }

  private int nearestBandIndex(int targetFreq, List<Integer> freqs) {
    int bestIndex = -1;
    long bestDiff = Long.MAX_VALUE;
    for (int i = 0; i < freqs.size(); i++) {
      long diff = Math.abs(targetFreq - freqs.get(i));
      if (diff < bestDiff) {
        bestIndex = i;
        bestDiff = diff;
      }
    }
    return bestIndex;
  }

  @ReactMethod
  public void applyEqualizer(boolean enabled, ReadableArray gainsArr, ReadableArray freqsArr) {
    if (!enabled) {
      DspEqualizerBridge.setEnabled(false);
      return;
    }
    try {
      List<Integer> freqs = new ArrayList<>();
      List<Double> gains = new ArrayList<>();
      for (int i = 0; i < freqsArr.size(); i++) {
        freqs.add(freqsArr.getInt(i));
      }
      for (int i = 0; i < gainsArr.size(); i++) {
        gains.add(gainsArr.getDouble(i));
      }
      float[] mapped = new float[DspEqualizerBridge.BAND_COUNT];
      for (int i = 0; i < DspEqualizerBridge.BAND_COUNT; i++) {
        int idx = nearestBandIndex(DspEqualizerBridge.FREQUENCIES[i], freqs);
        double db = (idx >= 0 && idx < gains.size()) ? gains.get(idx) : 0.0d;
        mapped[i] = (float) Math.max(-12.0d, Math.min(12.0d, db));
      }
      DspEqualizerBridge.setGains(mapped);
      DspEqualizerBridge.setEnabled(true);
    } catch (Throwable t) {
      Log.w(TAG, "apply equalizer failed: " + t.getMessage());
    }
  }

  @ReactMethod
  public void destroy() {
    try {
      DspEqualizerBridge.setEnabled(false);
    } catch (Throwable ignored) {
    }
  }
}
