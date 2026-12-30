package cn.toside.music.mobile.loudness;

import android.os.Process;
import android.util.Log;
import androidx.annotation.NonNull;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.guichaguri.trackplayer.dsp.LoudnessGainBridge;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadFactory;

public class LoudnessModule extends ReactContextBaseJavaModule {
  private static final String TAG = "LoudnessModule";
  private final ReactApplicationContext reactContext;
  private final ExecutorService scanExecutor;

  public LoudnessModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
    this.scanExecutor = Executors.newSingleThreadExecutor(new ThreadFactory() {
      @Override
      public Thread newThread(@NonNull Runnable r) {
        Thread t = new Thread(new Runnable() {
          @Override
          public void run() {
            try {
              Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
            } catch (Throwable ignored) {}
            r.run();
          }
        }, "BYDLoudnessScan");
        t.setDaemon(true);
        return t;
      }
    });
  }

  @NonNull
  @Override
  public String getName() {
    return "LoudnessModule";
  }

  @ReactMethod
  public void setLoudnessGain(boolean enabled, double gainDb, double peakLinear) {
    try {
      LoudnessGainBridge.setGain(enabled, gainDb, peakLinear);
    } catch (Throwable t) {
      Log.w(TAG, "setLoudnessGain failed: " + t.getMessage());
    }
  }

  @ReactMethod
  public void getFileSignature(String rawPath, Promise promise) {
    try {
      WritableMap map = Arguments.createMap();
      if (rawPath == null || rawPath.trim().isEmpty()) {
        map.putBoolean("exists", false);
        map.putDouble("size", 0);
        map.putDouble("lastModified", 0);
        promise.resolve(map);
        return;
      }
      String trimmed = rawPath.trim();
      if (trimmed.startsWith("content://")) {
        map.putBoolean("exists", true);
        map.putDouble("size", 0);
        map.putDouble("lastModified", 0);
        promise.resolve(map);
        return;
      }
      String fsPath = LoudnessAnalyzer.resolveLocalFsPath(trimmed);
      File f = fsPath != null ? new File(fsPath) : null;
      if (f != null && f.exists() && f.isFile() && f.canRead()) {
        map.putBoolean("exists", true);
        map.putDouble("size", (double) f.length());
        map.putDouble("lastModified", (double) f.lastModified());
      } else {
        map.putBoolean("exists", false);
        map.putDouble("size", 0);
        map.putDouble("lastModified", 0);
      }
      promise.resolve(map);
    } catch (Throwable t) {
      promise.reject("E_SIG", t.getMessage(), t);
    }
  }

  @ReactMethod
  public void analyzeFile(final String filePath, final Promise promise) {
    if (scanExecutor.isShutdown()) {
      promise.reject("E_SHUTDOWN", "Analyzer shut down");
      return;
    }
    try {
      scanExecutor.execute(new Runnable() {
        @Override
        public void run() {
          try {
            LoudnessAnalyzer.Result r = LoudnessAnalyzer.analyze(reactContext, filePath);
            WritableMap map = Arguments.createMap();
            map.putDouble("lufs", r.lufs);
            map.putDouble("peak", r.peak);
            map.putDouble("durationMs", (double) r.durationMs);
            map.putDouble("fileSize", (double) r.fileSize);
            map.putDouble("lastModified", (double) r.lastModified);
            map.putInt("sampleRate", r.sampleRate);
            promise.resolve(map);
          } catch (Throwable t) {
            promise.reject("E_ANALYZE", t.getMessage() != null ? t.getMessage() : "Analyze failed");
          }
        }
      });
    } catch (RejectedExecutionException e) {
      promise.reject("E_SHUTDOWN", "Analyzer shut down");
    }
  }

  @Override
  public void invalidate() {
    super.invalidate();
    try {
      LoudnessGainBridge.reset();
    } catch (Throwable ignored) {}
    try {
      scanExecutor.shutdownNow();
    } catch (Throwable ignored) {}
  }
}
