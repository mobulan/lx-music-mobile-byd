package cn.toside.music.mobile.utils;

import android.graphics.RenderEffect;
import android.graphics.Shader;
import android.os.Build;
import android.view.View;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import com.facebook.react.uimanager.annotations.ReactProp;
import com.facebook.react.views.view.ReactViewGroup;
import com.facebook.react.views.view.ReactViewManager;

/**
 * Hardware-accelerated GPU blur container backed by Android 12+ (API 31+) RenderEffect.
 * Extends ReactViewManager for full <View> prop parity and isolates API 31+ RenderEffect
 * calls into an inner helper class to avoid ART verification warnings on Android <= 11.
 */
public class BlurBoxViewManager extends ReactViewManager {
  public static final String REACT_CLASS = "BYDBlurBox";
  private static final float MAX_RADIUS_DP = 24.0f;

  @RequiresApi(Build.VERSION_CODES.S)
  private static final class Api31Impl {
    static void clearBlur(@NonNull View view) {
      view.setRenderEffect(null);
    }

    static void applyBlur(@NonNull View view, float radiusPx) {
      view.setRenderEffect(RenderEffect.createBlurEffect(radiusPx, radiusPx, Shader.TileMode.DECAL));
    }
  }

  @NonNull
  @Override
  public String getName() {
    return REACT_CLASS;
  }

  @ReactProp(name = "blurRadius", defaultFloat = 0f)
  public void setBlurRadius(@NonNull ReactViewGroup view, float radiusDp) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return;
    if (!Float.isFinite(radiusDp) || radiusDp <= 0.15f) {
      Api31Impl.clearBlur(view);
      return;
    }
    float clampedDp = Math.min(radiusDp, MAX_RADIUS_DP);
    float density = view.getResources().getDisplayMetrics().density;
    float radiusPx = Math.max(0.5f, clampedDp * density);
    Api31Impl.applyBlur(view, radiusPx);
  }

  @Override
  public void onDropViewInstance(@NonNull ReactViewGroup view) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      Api31Impl.clearBlur(view);
    }
    super.onDropViewInstance(view);
  }
}
