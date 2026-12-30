package cn.toside.music.mobile.utils;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.UiModeManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Display;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.app.LocaleManagerCompat;
import androidx.core.content.FileProvider;
import androidx.core.os.LocaleListCompat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.bridge.WritableNativeArray;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Objects;

public class UtilsModule extends ReactContextBaseJavaModule {
  private final ReactApplicationContext reactContext;

  private int listenerCount = 0;

  UtilsEvent utilsEvent;

  UtilsModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
    utilsEvent = new UtilsEvent(reactContext);
    registerScreenBroadcastReceiver();
  }

  @Override
  public String getName() {
    return "UtilsModule";
  }

  @ReactMethod
  public void addListener(String eventName) {
    if (listenerCount == 0) {
      // Set up any upstream listeners or background tasks as necessary
    }

    listenerCount += 1;
  }

  @ReactMethod
  public void removeListeners(Integer count) {
    listenerCount -= count;
    if (listenerCount == 0) {
      // Remove upstream listeners, stop unnecessary background tasks
    }
  }

  private void registerScreenBroadcastReceiver() {
    final IntentFilter theFilter = new IntentFilter();
    /** System Defined Broadcast */
    theFilter.addAction(Intent.ACTION_SCREEN_ON);
    theFilter.addAction(Intent.ACTION_SCREEN_OFF);

    BroadcastReceiver screenOnOffReceiver = new BroadcastReceiver() {
      @Override
      public void onReceive(Context context, Intent intent) {
        String strAction = intent.getAction();

        WritableMap params = Arguments.createMap();

        switch (Objects.requireNonNull(strAction)) {
          case Intent.ACTION_SCREEN_OFF:

            params.putString("state", "OFF");
            utilsEvent.sendEvent(utilsEvent.SCREEN_STATE, params);
            break;
          case Intent.ACTION_SCREEN_ON:
            params.putString("state", "ON");
            utilsEvent.sendEvent(utilsEvent.SCREEN_STATE, params);
            break;
        }
      }
    };

    reactContext.registerReceiver(screenOnOffReceiver, theFilter);
  }

  @ReactMethod
  public void exitApp() {
    // https://github.com/wumke/react-native-exit-app/blob/master/android/src/main/java/com/github/wumke/RNExitApp/RNExitAppModule.java
    // android.os.Process.killProcess(android.os.Process.myPid());

    // https://stackoverflow.com/questions/6330200/how-to-quit-android-application-programmatically
    Activity currentActivity = reactContext.getCurrentActivity();
    Log.d("Utils", "Exit app...");
    if (currentActivity == null) {
      Log.d("Utils", "killProcess");
      android.os.Process.killProcess(android.os.Process.myPid());
    } else {
      currentActivity.finishAndRemoveTask();
      System.exit(0);
    }
  }

  private static String schemeOf(int nightMask) {
    if (nightMask == Configuration.UI_MODE_NIGHT_YES) return "dark";
    if (nightMask == Configuration.UI_MODE_NIGHT_NO) return "light";
    return "unknown";
  }

  @ReactMethod
  public void getLowBeamState(Promise promise) {
    WritableMap result = Arguments.createMap();
    result.putString("state", "unknown");
    result.putInt("raw", Integer.MIN_VALUE);
    result.putBoolean("available", false);
    try {
      Object device = Class.forName("android.hardware.bydauto.light.BYDAutoLightDevice")
        .getMethod("getInstance", Context.class)
        .invoke(null, reactContext.getApplicationContext());
      if (device == null) {
        Log.w("UtilsModule", "low beam: device instance null");
        promise.resolve(result);
        return;
      }
      Object status = device.getClass().getMethod("getLightStatus", int.class).invoke(device, 2);
      if (status instanceof Integer) {
        int raw = (Integer) status;
        result.putInt("raw", raw);
        result.putBoolean("available", true);
        if (raw == 1) {
          result.putString("state", "on");
        } else if (raw == 0) {
          result.putString("state", "off");
        } else {
          Log.w("UtilsModule", "low beam: unknown raw=" + raw);
        }
      }
    } catch (Throwable t) {
      Log.w("UtilsModule", "read low beam failed: " + t.getClass().getSimpleName() + " " + t.getMessage());
    }
    promise.resolve(result);
  }

  @ReactMethod
  public void getSystemColorScheme(Promise promise) {
    int sysMask = Resources.getSystem().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
    int appMask = reactContext.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
    Activity currentActivity = reactContext.getCurrentActivity();
    int actMask = currentActivity != null
      ? currentActivity.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK
      : appMask;
    int nightMode = -1;
    try {
      UiModeManager uiModeManager = (UiModeManager) reactContext.getSystemService(Context.UI_MODE_SERVICE);
      if (uiModeManager != null) {
        nightMode = uiModeManager.getNightMode();
      }
    } catch (Throwable t) {
      Log.w("UtilsModule", "read UiModeManager failed: " + t.getMessage());
    }
    WritableMap result = Arguments.createMap();
    result.putString("system", schemeOf(sysMask));
    result.putString("app", schemeOf(appMask));
    result.putString("activity", schemeOf(actMask));
    result.putInt("systemMask", sysMask);
    result.putInt("appMask", appMask);
    result.putInt("activityMask", actMask);
    result.putInt("nightMode", nightMode);
    promise.resolve(result);
  }

  @ReactMethod
  public void getSupportedAbis(Promise promise) {
    // https://github.com/react-native-device-info/react-native-device-info/blob/ff8f672cb08fa39a887567d6e23e2f08778e8340/android/src/main/java/com/learnium/RNDeviceInfo/RNDeviceModule.java#L877
    WritableArray array = new WritableNativeArray();
    for (String abi : Build.SUPPORTED_ABIS) {
      array.pushString(abi);
    }
    promise.resolve(array);
  }

  @ReactMethod
  public void installApk(String filePath, String fileProviderAuthority, Promise promise) {
    // https://github.com/mikehardy/react-native-update-apk/blob/master/android/src/main/java/net/mikehardy/rnupdateapk/RNUpdateAPK.java
    File file = new File(filePath);
    if (!file.exists()) {
      Log.e("Utils", "installApk: file doe snot exist '" + filePath + "'");
      // FIXME this should take a promise and fail it
      promise.reject("Utils", "installApk: file doe snot exist '" + filePath + "'");
      return;
    }

    if (Build.VERSION.SDK_INT >= 24) {
      // API24 and up has a package installer that can handle FileProvider content:// URIs
      String resolvedAuthority = getReactApplicationContext().getPackageName() + ".provider";
      Uri contentUri;
      try {
        contentUri = FileProvider.getUriForFile(getReactApplicationContext(), resolvedAuthority, file);
      } catch (Exception e) {
        // FIXME should be a Promise.reject really
        Log.e("Utils", "installApk exception with authority name '" + resolvedAuthority + "'", e);
        promise.reject("Utils", "installApk exception with authority name '" + resolvedAuthority + "'");
        return;
        // throw e;
      }
      Intent installApp = new Intent(Intent.ACTION_INSTALL_PACKAGE);
      installApp.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      installApp.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      installApp.setData(contentUri);
      installApp.putExtra(Intent.EXTRA_INSTALLER_PACKAGE_NAME, reactContext.getApplicationInfo().packageName);
      reactContext.startActivity(installApp);
      promise.resolve(null);
    } else {
      // Old APIs do not handle content:// URIs, so use an old file:// style
      String cmd = "chmod 777 " + file;
      try {
        Runtime.getRuntime().exec(cmd);
      } catch (Exception e) {
        // e.printStackTrace();
        Log.e("Utils", "installApk exception : " + e.getMessage(), e);
        promise.reject("Utils", e.getMessage());
      }
      Intent intent = new Intent(Intent.ACTION_VIEW);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      intent.setDataAndType(Uri.parse("file://" + file), "application/vnd.android.package-archive");
      reactContext.startActivity(intent);
      promise.resolve(null);
    }
  }

  @ReactMethod
  public void screenkeepAwake() {
    // https://github.com/corbt/react-native-keep-awake/blob/master/android/src/main/java/com/corbt/keepawake/KCKeepAwake.java
    final Activity activity = getCurrentActivity();

    if (activity != null) {
      activity.runOnUiThread(() -> {
        activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      });
    }
  }

  @ReactMethod
  public void screenUnkeepAwake() {
    // https://github.com/corbt/react-native-keep-awake/blob/master/android/src/main/java/com/corbt/keepawake/KCKeepAwake.java
    final Activity activity = getCurrentActivity();

    if (activity != null) {
      activity.runOnUiThread(() -> {
        activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      });
    }
  }

  /**
   Gets the device's WiFi interface IP address
   @return device's WiFi IP if connected to WiFi, else '0.0.0.0'
   */
  @ReactMethod
  public void getWIFIIPV4Address(final Promise promise) throws Exception {
    // https://github.com/pusherman/react-native-network-info/blob/master/android/src/main/java/com/pusherman/networkinfo/RNNetworkInfo.java
    WifiManager wifi = (WifiManager) reactContext.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    new Thread(new Runnable() {
      public void run() {
        try {
          WifiInfo info = wifi.getConnectionInfo();
          int ipAddress = info.getIpAddress();
          @SuppressLint("DefaultLocale") String stringip = String.format("%d.%d.%d.%d", (ipAddress & 0xff), (ipAddress >> 8 & 0xff),
            (ipAddress >> 16 & 0xff), (ipAddress >> 24 & 0xff));
          promise.resolve(stringip);
        }catch (Exception e) {
          promise.resolve(null);
        }
      }
    }).start();
  }

  // https://stackoverflow.com/a/26117646
  @ReactMethod
  public void getDeviceName(final Promise promise) {
    String manufacturer = Build.MANUFACTURER;
    String model = Build.MODEL;
    if (model.startsWith(manufacturer)) {
      promise.resolve(capitalize(model));
    } else {
      promise.resolve(capitalize(manufacturer) + " " + model);
    }
  }
  private String capitalize(String s) {
    if (s == null || s.isEmpty()) {
      return "";
    }
    char first = s.charAt(0);
    if (Character.isUpperCase(first)) {
      return s;
    } else {
      return Character.toUpperCase(first) + s.substring(1);
    }
  }

  @ReactMethod
  public void isNotificationsEnabled(final Promise promise) {
    new Thread(() -> {
      boolean enabled = NotificationPermissionUtil.isNotificationsEnabled(
        reactContext.getApplicationContext());
      promise.resolve(enabled);
    }).start();
  }

  @ReactMethod
  public void openNotificationPermissionActivity(Promise promise) {
    new Thread(() -> {
      boolean result = NotificationPermissionUtil.openNotificationPermissionActivity(
        reactContext.getApplicationContext());
      promise.resolve(result);
    }).start();
  }

  @ReactMethod
  public void shareText(String shareTitle, String title, String text) {
    Intent shareIntent = new Intent(Intent.ACTION_SEND);
    shareIntent.setType("text/plain");
    shareIntent.putExtra(Intent.EXTRA_TEXT,text);
    shareIntent.putExtra(Intent.EXTRA_SUBJECT, title);
    Objects.requireNonNull(reactContext.getCurrentActivity()).startActivity(Intent.createChooser(shareIntent, shareTitle));
  }

  // https://stackoverflow.com/questions/73463341/in-per-app-language-how-to-get-app-locale-in-api-33-if-system-locale-is-diffe
  @ReactMethod
  public void getSystemLocales(Promise promise) {
    Locale locale = null;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      LocaleListCompat list = LocaleManagerCompat.getSystemLocales(reactContext);
      if (!list.isEmpty()) {
        locale = list.get(0);
      } else {
        promise.resolve(null);
        return;
      }
    } else {
      locale = Locale.getDefault();
    }
    if (locale == null) {
      promise.resolve("");
      return;
    }

    // 格式化成 zh_cn、en_us 等
    String language = locale.getLanguage(); // zh, en
    String country = locale.getCountry();   // CN, US
    String localeStr;

    if (!country.isEmpty()) {
      localeStr = language.toLowerCase() + "_" + country.toLowerCase();
    } else {
      localeStr = language.toLowerCase();
    }

    promise.resolve(localeStr);
  }

  // https://github.com/Anthonyzou/react-native-full-screen/blob/master/android/src/main/java/com/rn/full/screen/FullScreen.java
  //  @ReactMethod
  //  public void onFullScreen() {
  //    UiThreadUtil.runOnUiThread(() -> {
  //      Activity currentActivity = reactContext.getCurrentActivity();
  //      if (currentActivity == null) return;
  //      currentActivity.getWindow().getDecorView().setSystemUiVisibility(
  //        View.SYSTEM_UI_FLAG_LAYOUT_STABLE
  //          | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
  //          | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
  //          | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION // hide nav bar
  //          | View.SYSTEM_UI_FLAG_FULLSCREEN // hide status bar
  //          | View.SYSTEM_UI_FLAG_IMMERSIVE
  //      );
  //    });
  //  }
  //  @ReactMethod
  //  public void offFullScreen() {
  //    UiThreadUtil.runOnUiThread(() -> {
  //      Activity currentActivity = reactContext.getCurrentActivity();
  //      if (currentActivity == null) return;
  //      currentActivity.getWindow().getDecorView().setSystemUiVisibility(
  //        View.SYSTEM_UI_FLAG_LAYOUT_STABLE
  //          | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
  //          | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
  //      );
  //    });
  //  }

  @ReactMethod
  public void getWindowSize(Promise promise) {
    Activity currentActivity = reactContext.getCurrentActivity();
    if (currentActivity == null) {
      WritableMap params = Arguments.createMap();
      params.putInt("width", 0);
      params.putInt("height", 0);
      promise.resolve(params);
      return;
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      try {
        WindowManager wm = currentActivity.getWindowManager();
        if (wm != null) {
          Rect bounds = wm.getCurrentWindowMetrics().getBounds();
          WritableMap params = Arguments.createMap();
          params.putInt("width", bounds.width());
          params.putInt("height", bounds.height());
          promise.resolve(params);
          return;
        }
      } catch (Exception ignored) {}
    }
    UiThreadUtil.runOnUiThread(() -> {
      WritableMap params = Arguments.createMap();
      try {
        Activity act = reactContext.getCurrentActivity();
        if (act == null || act.getWindow() == null) {
          params.putInt("width", 0);
          params.putInt("height", 0);
        } else {
          Rect rect = new Rect();
          act.getWindow().getDecorView().getWindowVisibleDisplayFrame(rect);
          params.putInt("width", rect.width());
          params.putInt("height", rect.height());
        }
      } catch (Exception e) {
        params.putInt("width", 0);
        params.putInt("height", 0);
      }
      promise.resolve(params);
    });
  }

  @ReactMethod
  @SuppressWarnings("deprecation")
  public void getDisplaySize(Promise promise) {
    WritableMap params = Arguments.createMap();
    try {
      Context appCtx = reactContext.getApplicationContext();
      int widthPx = 0;
      int heightPx = 0;
      Activity currentActivity = reactContext.getCurrentActivity();
      DisplayMetrics baseDm = currentActivity != null
        ? currentActivity.getResources().getDisplayMetrics()
        : appCtx.getResources().getDisplayMetrics();
      float density = baseDm.density > 0f ? baseDm.density : appCtx.getResources().getDisplayMetrics().density;
      float fontScale = currentActivity != null
        ? currentActivity.getResources().getConfiguration().fontScale
        : appCtx.getResources().getConfiguration().fontScale;

      WindowManager wm = (WindowManager) appCtx.getSystemService(Context.WINDOW_SERVICE);
      if (wm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Rect maxBounds = wm.getMaximumWindowMetrics().getBounds();
        widthPx = maxBounds.width();
        heightPx = maxBounds.height();
      }
      Display defaultDisplay = null;
      DisplayManager displayManager = (DisplayManager) appCtx.getSystemService(Context.DISPLAY_SERVICE);
      if (displayManager != null) {
        defaultDisplay = displayManager.getDisplay(Display.DEFAULT_DISPLAY);
      }
      if ((widthPx <= 0 || heightPx <= 0) && defaultDisplay != null) {
        DisplayMetrics realDm = new DisplayMetrics();
        defaultDisplay.getRealMetrics(realDm);
        widthPx = realDm.widthPixels;
        heightPx = realDm.heightPixels;
        if (realDm.density > 0f && density <= 0f) density = realDm.density;
      }
      if ((widthPx <= 0 || heightPx <= 0) && defaultDisplay != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Display.Mode mode = defaultDisplay.getMode();
        if (mode != null) {
          widthPx = mode.getPhysicalWidth();
          heightPx = mode.getPhysicalHeight();
        }
      }
      if (widthPx <= 0 || heightPx <= 0) {
        widthPx = baseDm.widthPixels;
        heightPx = baseDm.heightPixels;
      }

      params.putInt("widthPx", widthPx);
      params.putInt("heightPx", heightPx);
      params.putDouble("density", density > 0f ? density : 1.0);
      params.putDouble("fontScale", (fontScale > 0.5f && fontScale < 3.0f) ? fontScale : 1.0);
    } catch (Exception e) {
      params.putInt("widthPx", 0);
      params.putInt("heightPx", 0);
      params.putDouble("density", 1.0);
      params.putDouble("fontScale", 1.0);
    }
    promise.resolve(params);
  }

  private static void copyFileWithSync(File src, File dst) throws Exception {
    try (FileInputStream fis = new FileInputStream(src);
         FileOutputStream fos = new FileOutputStream(dst)) {
      byte[] buf = new byte[16384];
      int n;
      while ((n = fis.read(buf)) > 0) {
        fos.write(buf, 0, n);
      }
      fos.flush();
      fos.getFD().sync();
    }
  }

  @ReactMethod
  public void writeFileAtomic(final String path, final String content, final Promise promise) {
    new Thread(() -> {
      try {
        File dest = new File(path);
        File parent = dest.getParentFile();
        if (parent != null && !parent.exists()) {
          //noinspection ResultOfMethodCallIgnored
          parent.mkdirs();
        }
        File tmp = new File(path + ".tmp");
        File bak = new File(path + ".bak");
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
          fos.write(bytes);
          fos.flush();
          fos.getFD().sync();
        }
        if (dest.exists() && dest.length() > 0) {
          try {
            copyFileWithSync(dest, bak);
          } catch (Exception ignored) {}
        }
        boolean renamed = tmp.renameTo(dest);
        if (!renamed) {
          copyFileWithSync(tmp, dest);
          //noinspection ResultOfMethodCallIgnored
          tmp.delete();
        }
        promise.resolve(true);
      } catch (Exception e) {
        promise.reject("WRITE_ATOMIC_ERROR", e.getMessage(), e);
      }
    }).start();
  }

  @ReactMethod
  public void cascadeScrollLyric(int scrollViewTag, int linesBoxTag, int targetIndex, double anchorRatio, boolean animate) {
    LyricCascadeHelper.cascadeScrollToLine(reactContext, scrollViewTag, linesBoxTag, targetIndex, (float) anchorRatio, animate);
  }

  @ReactMethod
  public void cancelCascadeScrollLyric(int linesBoxTag, boolean immediate) {
    LyricCascadeHelper.cancelCascade(reactContext, linesBoxTag, immediate);
  }

  @ReactMethod
  public void isIgnoringBatteryOptimization(Promise promise) {
    new Thread(() -> {
      boolean result = BatteryOptimizationUtil.isIgnoringBatteryOptimization(
        reactContext.getApplicationContext(),
        reactContext.getPackageName()
      );
      promise.resolve(result);
    }).start();
  }

  @ReactMethod
  public void requestIgnoreBatteryOptimization(Promise promise) {
    new Thread(() -> {
      try {
        boolean result = BatteryOptimizationUtil.requestIgnoreBatteryOptimization(
          reactContext.getApplicationContext(),
          reactContext.getPackageName()
        );
        promise.resolve(result);
      } catch (Exception e) {
        promise.reject("ERROR", e);
      }
    }).start();
  }
}

