package cn.toside.music.mobile.utils;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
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

public class AudioGuardModule extends ReactContextBaseJavaModule implements AudioManager.OnAudioFocusChangeListener {
  private static final String TAG = "AudioGuard";
  private static final String EVENT_NAME = "audio-guard";
  private static final long RETRY_FOCUS_DELAY = 1500L;

  private final ReactApplicationContext reactContext;
  private final AudioManager audioManager;
  private final Handler handler = new Handler(Looper.getMainLooper());
  private AudioFocusRequest focusRequest;
  private Object modeListener;
  private volatile boolean active = false;
  private volatile boolean holding = false;
  private volatile boolean keepFocusOnPause = false;
  private volatile boolean wasInCall = false;

  private final Runnable retryRunnable = this::requestFocusInternal;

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

  private void registerModeListener() {
    if (audioManager == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S || modeListener != null) {
      return;
    }
    try {
      AudioManager.OnModeChangedListener listener = mode -> {
        Log.d(TAG, "audio mode changed: " + mode);
        if (!active) return;
        boolean inCall = isCallMode(mode);
        if (inCall && !wasInCall) {
          wasInCall = true;
          emit("pause", "call");
        } else if (!inCall && wasInCall) {
          wasInCall = false;
          handler.removeCallbacks(retryRunnable);
          handler.postDelayed(() -> {
            if (!active) return;
            requestFocusInternal();
            emit("resume", "call");
          }, 800L);
        }
      };
      audioManager.addOnModeChangedListener(ContextCompat.getMainExecutor(reactContext), listener);
      modeListener = listener;
    } catch (Exception e) {
      Log.w(TAG, "addOnModeChangedListener failed", e);
    }
  }

  private void unregisterModeListener() {
    if (audioManager == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S || modeListener == null) {
      return;
    }
    try {
      audioManager.removeOnModeChangedListener((AudioManager.OnModeChangedListener) modeListener);
    } catch (Exception e) {
      Log.w(TAG, "removeOnModeChangedListener failed", e);
    } finally {
      modeListener = null;
    }
  }

  private void requestFocusInternal() {
    if (audioManager == null) return;
    try {
      int result;
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        AudioAttributes attrs = new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
          .build();
        focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
          .setAudioAttributes(attrs)
          .setAcceptsDelayedFocusGain(true)
          .setWillPauseWhenDucked(false)
          .setOnAudioFocusChangeListener(this, handler)
          .build();
        result = audioManager.requestAudioFocus(focusRequest);
      } else {
        @SuppressWarnings("deprecation")
        int legacyResult = audioManager.requestAudioFocus(
          this,
          AudioManager.STREAM_MUSIC,
          AudioManager.AUDIOFOCUS_GAIN
        );
        result = legacyResult;
      }
      Log.d(TAG, "requestAudioFocus result=" + result);
      holding = (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
      if (result == AudioManager.AUDIOFOCUS_REQUEST_FAILED && active) {
        handler.removeCallbacks(retryRunnable);
        handler.postDelayed(retryRunnable, RETRY_FOCUS_DELAY);
      }
    } catch (Exception e) {
      Log.w(TAG, "requestAudioFocus failed", e);
    }
  }

  private void abandonFocusInternal() {
    if (audioManager == null) return;
    handler.removeCallbacks(retryRunnable);
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
        audioManager.abandonAudioFocusRequest(focusRequest);
        focusRequest = null;
      } else {
        @SuppressWarnings("deprecation")
        int ignored = audioManager.abandonAudioFocus(this);
      }
    } catch (Exception e) {
      Log.w(TAG, "abandonAudioFocus failed", e);
    } finally {
      holding = false;
    }
  }

  @Override
  public void onAudioFocusChange(int focusChange) {
    if (!active) return;
    switch (focusChange) {
      case AudioManager.AUDIOFOCUS_GAIN:
        holding = true;
        emit("resume", "gain");
        break;
      case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
        emit("duck", "transient");
        break;
      case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
        holding = false;
        if (audioManager != null && isCallMode(audioManager.getMode())) {
          wasInCall = true;
          emit("pause", "call");
        } else {
          emit("pause", "transient");
        }
        break;
      case AudioManager.AUDIOFOCUS_LOSS:
        holding = false;
        if (audioManager != null && isCallMode(audioManager.getMode())) {
          wasInCall = true;
          emit("pause", "call");
        } else if (keepFocusOnPause) {
          emit("pause", "system");
        } else {
          emit("pause", "system");
        }
        break;
      default:
        break;
    }
  }

  @ReactMethod
  public void start() {
    active = true;
    keepFocusOnPause = false;
    registerModeListener();
    requestFocusInternal();
  }

  @ReactMethod
  public void pauseKeepFocus() {
    keepFocusOnPause = true;
  }

  @ReactMethod
  public void retryFocus() {
    if (!active) return;
    keepFocusOnPause = false;
    requestFocusInternal();
  }

  @ReactMethod
  public void stop() {
    active = false;
    keepFocusOnPause = false;
    wasInCall = false;
    unregisterModeListener();
    abandonFocusInternal();
  }

  @ReactMethod
  public void addListener(String eventName) {
  }

  @ReactMethod
  public void removeListeners(double count) {
  }
}
