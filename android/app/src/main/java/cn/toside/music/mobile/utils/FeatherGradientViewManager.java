package cn.toside.music.mobile.utils;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.view.View;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import com.facebook.react.uimanager.PointerEvents;
import com.facebook.react.uimanager.ReactPointerEventsView;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;

/**
 * Hardware-accelerated smooth multi-stop vertical feathered gradient scrim.
 * Uses a 10-stop smoothstep/cosine alpha ramp with dithering so there is never
 * a hard horizontal box edge or 8-bit banding over blurred artwork.
 * Implements ReactPointerEventsView returning PointerEvents.NONE so touches pass
 * straight through the feathered top strip to underlying lyrics.
 */
public class FeatherGradientViewManager extends SimpleViewManager<FeatherGradientViewManager.FeatherGradientView> {
  public static final String REACT_CLASS = "BYDFeatherGradient";

  public static final class FeatherGradientView extends View implements ReactPointerEventsView {
    private static final float[] CURVE_POS = new float[] {
      0.00f, 0.12f, 0.24f, 0.36f, 0.48f, 0.60f, 0.72f, 0.84f, 0.93f, 1.00f,
    };
    private static final float[] CURVE_ALPHA = new float[] {
      0.00f, 0.02f, 0.07f, 0.16f, 0.30f, 0.48f, 0.67f, 0.83f, 0.94f, 1.00f,
    };

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG);
    private int baseColor = Color.rgb(11, 14, 20);
    private float maxAlpha = 0.86f;
    private boolean topToBottom = false;
    private float featherRatio = 0.68f;
    private int cachedW = -1;
    private int cachedH = -1;
    private boolean shaderDirty = true;

    public FeatherGradientView(Context context) {
      super(context);
      setWillNotDraw(false);
      setClickable(false);
      setFocusable(false);
    }

    @NonNull
    @Override
    public PointerEvents getPointerEvents() {
      return PointerEvents.NONE;
    }

    public void setBaseColor(int color) {
      int rgb = color & 0x00FFFFFF;
      if (baseColor != rgb) {
        baseColor = rgb;
        shaderDirty = true;
        invalidate();
      }
    }

    public void setMaxAlpha(float alpha) {
      float clamped = Float.isFinite(alpha) ? Math.max(0f, Math.min(1f, alpha)) : 0.86f;
      if (Math.abs(maxAlpha - clamped) > 0.001f) {
        maxAlpha = clamped;
        shaderDirty = true;
        invalidate();
      }
    }

    public void setTopToBottom(boolean value) {
      if (topToBottom != value) {
        topToBottom = value;
        shaderDirty = true;
        invalidate();
      }
    }

    public void setFeatherRatio(float ratio) {
      float clamped = Float.isFinite(ratio) ? Math.max(0.15f, Math.min(1.0f, ratio)) : 0.68f;
      if (Math.abs(featherRatio - clamped) > 0.001f) {
        featherRatio = clamped;
        shaderDirty = true;
        invalidate();
      }
    }

    private void rebuildShader(int w, int h) {
      cachedW = w;
      cachedH = h;
      shaderDirty = false;
      if (h <= 0) {
        paint.setShader(null);
        return;
      }

      int r = Color.red(baseColor);
      int g = Color.green(baseColor);
      int b = Color.blue(baseColor);

      int n = CURVE_POS.length;
      int[] colors = new int[n + 1];
      float[] stops = new float[n + 1];

      if (!topToBottom) {
        // Transparent at top (y=0), smoothly feathering over [0 .. featherRatio], holding maxAlpha to bottom (1.0)
        for (int i = 0; i < n; i++) {
          int a = Math.round(CURVE_ALPHA[i] * maxAlpha * 255f);
          colors[i] = Color.argb(a, r, g, b);
          stops[i] = CURVE_POS[i] * featherRatio;
        }
        colors[n] = Color.argb(Math.round(maxAlpha * 255f), r, g, b);
        stops[n] = 1.0f;
      } else {
        // Opaque maxAlpha at top (y=0), holding until (1 - featherRatio), smoothly feathering to 0 at bottom (1.0)
        float solidSpan = 1.0f - featherRatio;
        colors[0] = Color.argb(Math.round(maxAlpha * 255f), r, g, b);
        stops[0] = 0.0f;
        for (int i = 0; i < n; i++) {
          int rev = n - 1 - i;
          int a = Math.round(CURVE_ALPHA[rev] * maxAlpha * 255f);
          colors[i + 1] = Color.argb(a, r, g, b);
          stops[i + 1] = solidSpan + CURVE_POS[i] * featherRatio;
        }
      }

      paint.setShader(new LinearGradient(0f, 0f, 0f, h, colors, stops, Shader.TileMode.CLAMP));
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
      super.onSizeChanged(w, h, oldw, oldh);
      shaderDirty = true;
    }

    @Override
    protected void onDraw(@NonNull Canvas canvas) {
      int w = getWidth();
      int h = getHeight();
      if (w <= 0 || h <= 0) return;
      if (shaderDirty || cachedW != w || cachedH != h) {
        rebuildShader(w, h);
      }
      canvas.drawRect(0f, 0f, w, h, paint);
    }

    @Override
    protected void onDetachedFromWindow() {
      paint.setShader(null);
      shaderDirty = true;
      super.onDetachedFromWindow();
    }
  }

  @NonNull
  @Override
  public String getName() {
    return REACT_CLASS;
  }

  @NonNull
  @Override
  protected FeatherGradientView createViewInstance(@NonNull ThemedReactContext reactContext) {
    return new FeatherGradientView(reactContext);
  }

  @ReactProp(name = "color", customType = "Color")
  public void setColor(@NonNull FeatherGradientView view, @Nullable Integer color) {
    view.setBaseColor(color != null ? color : Color.rgb(11, 14, 20));
  }

  @ReactProp(name = "maxAlpha", defaultFloat = 0.86f)
  public void setMaxAlpha(@NonNull FeatherGradientView view, float maxAlpha) {
    view.setMaxAlpha(maxAlpha);
  }

  @ReactProp(name = "direction")
  public void setDirection(@NonNull FeatherGradientView view, @Nullable String direction) {
    view.setTopToBottom("topToBottom".equals(direction));
  }

  @ReactProp(name = "featherRatio", defaultFloat = 0.68f)
  public void setFeatherRatio(@NonNull FeatherGradientView view, float featherRatio) {
    view.setFeatherRatio(featherRatio);
  }
}
