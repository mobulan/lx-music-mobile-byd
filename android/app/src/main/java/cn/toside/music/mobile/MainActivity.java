package cn.toside.music.mobile;

import android.content.res.Configuration;
import android.os.Bundle;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import com.facebook.react.ReactInstanceManager;
import com.facebook.react.bridge.ReactContext;
import com.facebook.react.modules.deviceinfo.DeviceInfoModule;
import com.facebook.react.uimanager.DisplayMetricsHolder;
import com.reactnativenavigation.NavigationActivity;
import com.reactnativenavigation.NavigationApplication;

public class MainActivity extends NavigationActivity {

  private void syncDisplayMetricsToReact() {
    try {
      DisplayMetricsHolder.initDisplayMetrics(this);
      if (getApplication() instanceof NavigationApplication) {
        ReactInstanceManager rim = ((NavigationApplication) getApplication())
          .getReactNativeHost()
          .getReactInstanceManager();
        ReactContext ctx = rim != null ? rim.getCurrentReactContext() : null;
        if (ctx != null) {
          DeviceInfoModule deviceInfo = ctx.getNativeModule(DeviceInfoModule.class);
          if (deviceInfo != null) {
            deviceInfo.emitUpdateDimensionsEvent();
          }
        }
      }
    } catch (Exception ignored) {}
  }

  @Override
  protected void onCreate(@Nullable Bundle savedInstanceState) {
    DisplayMetricsHolder.initDisplayMetrics(this);
    super.onCreate(savedInstanceState);
  }

  @Override
  public void onConfigurationChanged(@NonNull Configuration newConfig) {
    super.onConfigurationChanged(newConfig);
    syncDisplayMetricsToReact();
  }
}
