package cn.toside.music.mobile.utils;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

/**
 * Non-intrusive car audio mode observer.
 * IMPORTANT: Do NOT call AudioManager.requestAudioFocus() here because Media3 ExoPlayer
 * (react-native-track-player) already manages the sole AudioFocusRequest for this process.
 * Requesting a second focus inside the same process steals focus from ExoPlayer and silences audio.
 */
public class AudioGuardModule extends ReactContextBaseJavaModule {
  private static final String TAG = "AudioGuard";
  private static final String EVENT_NAME = "audio-guard";

  private final ReactApplicationContext reactContext;
  private final AudioManager audioManager;
  private final Handler handler = new Handler(Looper.getMainLooper());
  private Object modeListener;
  private BroadcastReceiver scoReceiver;
  private volatile boolean active = false;
  private volatile boolean wasInCall = false;
  private final Runnable resumeRunnable = () -> {
    if (!active || wasInCall) return;
    emit("resume", "call");
  };

  public AudioGuardModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
    this.audioManager = (AudioManager) reactContext.getSystemService(Context.AUDIO_SERVICE);
  }

  @NonNull
  @Override
  public String getName() {
    return "AudioGuard";
  }

  private boolean isCallMode(int mode) {
    return mode == AudioManager.MODE_IN_CALL
      || mode == AudioManager.MODE_IN_COMMUNICATION
      || mode == AudioManager.MODE_RINGTONE;
  }

  private void emit(String action, String reason) {
    try {
      if (!reactContext.hasActiveReactInstance()) return;
      WritableMap map = Arguments.createMap();
      map.putString("action", action);
      map.putString("reason", reason);
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
        .emit(EVENT_NAME, map);
    } catch (Exception e) {
      Log.w(TAG, "emit failed", e);
    }
  }

  private void handleCallStateChanged(boolean inCall) {
    if (!active) return;
    if (inCall && !wasInCall) {
      wasInCall = true;
      handler.removeCallbacks(resumeRunnable);
      emit("pause", "call");
    } else if (!inCall && wasInCall) {
      wasInCall = false;
      handler.removeCallbacks(resumeRunnable);
      handler.postDelayed(resumeRunnable, 800L);
    }
  }

  private void registerModeListener() {
    if (audioManager == null) return;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (modeListener != null) return;
      try {
        AudioManager.OnModeChangedListener listener = mode -> {
          Log.d(TAG, "audio mode changed: " + mode);
          handleCallStateChanged(isCallMode(mode));
        };
        audioManager.addOnModeChangedListener(ContextCompat.getMainExecutor(reactContext), listener);
        modeListener = listener;
      } catch (Exception e) {
        Log.w(TAG, "addOnModeChangedListener failed", e);
      }
      return;
    }
    // Android 9-11 (DiLink 3.0/4.0) non-intrusive Bluetooth SCO fallback
    if (scoReceiver != null) return;
    try {
      scoReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
          if (!active || intent == null) return;
          int scoState = intent.getIntExtra(AudioManager.EXTRA_SCO_AUDIO_STATE, AudioManager.SCO_AUDIO_STATE_DISCONNECTED);
          boolean inCall = scoState == AudioManager.SCO_AUDIO_STATE_CONNECTED
            || (audioManager != null && isCallMode(audioManager.getMode()));
          handleCallStateChanged(inCall);
        }
      };
      IntentFilter filter = new IntentFilter(AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED);
      reactContext.registerReceiver(scoReceiver, filter);
    } catch (Exception e) {
      Log.w(TAG, "registerReceiver SCO fallback failed", e);
      scoReceiver = null;
    }
  }

  private void unregisterModeListener() {
    if (audioManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && modeListener != null) {
      try {
        audioManager.removeOnModeChangedListener((AudioManager.OnModeChangedListener) modeListener);
      } catch (Exception e) {
        Log.w(TAG, "removeOnModeChangedListener failed", e);
      } finally {
        modeListener = null;
      }
    }
    if (scoReceiver != null) {
      try {
        reactContext.unregisterReceiver(scoReceiver);
      } catch (Exception ignored) {
      } finally {
        scoReceiver = null;
      }
    }
  }

  @ReactMethod
  public void start() {
    active = true;
    registerModeListener();
  }

  @ReactMethod
  public void pauseKeepFocus() {
    // No-op: Media3 ExoPlayer owns audio focus directly.
  }

  @ReactMethod
  public void retryFocus() {
    // No-op: Media3 ExoPlayer owns audio focus directly.
  }

  @ReactMethod
  public void stop() {
    active = false;
    wasInCall = false;
    handler.removeCallbacks(resumeRunnable);
    handler.removeCallbacksAndMessages(null);
    unregisterModeListener();
  }

  @Override
  public void invalidate() {
    stop();
    super.invalidate();
  }

  @ReactMethod
  public void addListener(String eventName) {
  }

  @ReactMethod
  public void removeListeners(double count) {
  }
}
