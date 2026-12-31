package cn.toside.music.mobile.utils;

import android.graphics.Color;
import android.graphics.Paint;
import android.text.StaticLayout;
import android.text.TextPaint;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import com.facebook.react.uimanager.BaseViewManager;
import com.facebook.react.uimanager.LayoutShadowNode;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;
import com.facebook.yoga.YogaMeasureFunction;
import com.facebook.yoga.YogaMeasureMode;
import com.facebook.yoga.YogaMeasureOutput;
import com.facebook.yoga.YogaNode;

/**
 * React Native ViewManager + Yoga ShadowNode for AppleLyricTextView ("BYDLyricText").
 * Uses the exact same StaticLayout builder during Yoga layout measurement and Canvas drawing
 * so wrapped multi-line lyrics measure with pixel-perfect height.
 */
public class AppleLyricTextViewManager
    extends BaseViewManager<AppleLyricTextView, AppleLyricTextViewManager.LyricShadowNode> {
  public static final String REACT_CLASS = "BYDLyricText";

  public static final class LyricShadowNode extends LayoutShadowNode implements YogaMeasureFunction {
    private String text = "";
    private float fontSizeDp = 18f;
    private float lineHeightDp = 0f;
    private boolean fontBold = true;
    private String textAlign = "left";
    private float liftDp = 2.6f;

    public LyricShadowNode() {
      setMeasureFunction(this);
    }

    @Override
    public void markUpdated() {
      super.markUpdated();
      super.dirty();
    }

    @ReactProp(name = "text")
    public void setText(@Nullable String value) {
      String safe = value != null ? value : "";
      if (!safe.equals(text)) {
        text = safe;
        markUpdated();
      }
    }

    @ReactProp(name = "fontSize", defaultFloat = 18f)
    public void setFontSize(float size) {
      float safe = Float.isFinite(size) && size > 6f ? size : 18f;
      if (Math.abs(fontSizeDp - safe) > 0.05f) {
        fontSizeDp = safe;
        markUpdated();
      }
    }

    @ReactProp(name = "lineHeight", defaultFloat = 0f)
    public void setLineHeight(float lh) {
      float safe = Float.isFinite(lh) && lh >= 0f ? lh : 0f;
      if (Math.abs(lineHeightDp - safe) > 0.05f) {
        lineHeightDp = safe;
        markUpdated();
      }
    }

    @ReactProp(name = "fontBold", defaultBoolean = true)
    public void setFontBold(boolean bold) {
      if (fontBold != bold) {
        fontBold = bold;
        markUpdated();
      }
    }

    @ReactProp(name = "textAlign")
    public void setTextAlign(@Nullable String align) {
      String safe = align != null ? align : "left";
      if (!safe.equals(textAlign)) {
        textAlign = safe;
        markUpdated();
      }
    }

    @ReactProp(name = "liftDp", defaultFloat = 2.6f)
    public void setLiftDp(float value) {
      float safe = Float.isFinite(value) ? Math.max(0f, Math.min(8f, value)) : 2.6f;
      if (Math.abs(liftDp - safe) > 0.05f) {
        liftDp = safe;
        markUpdated();
      }
    }

    @Override
    public long measure(
        YogaNode node,
        float width,
        YogaMeasureMode widthMode,
        float height,
        YogaMeasureMode heightMode
    ) {
      ThemedReactContext ctx = getThemedContext();
      float density = ctx != null ? ctx.getResources().getDisplayMetrics().density : 1.5f;

      TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
      AppleLyricTextView.configureBasePaint(paint, density, fontSizeDp, fontBold);

      int availWidthPx;
      if (widthMode == YogaMeasureMode.UNDEFINED || !Float.isFinite(width) || width <= 0f) {
        availWidthPx = (int) Math.ceil(Math.max(1f, paint.measureText(text)));
      } else {
        availWidthPx = Math.max(1, (int) Math.floor(width));
      }

      StaticLayout layout = AppleLyricTextView.buildStaticLayout(
          text,
          paint,
          availWidthPx,
          density,
          lineHeightDp,
          textAlign
      );

      float measuredWidth = widthMode == YogaMeasureMode.EXACTLY ? width : availWidthPx;
      if (widthMode == YogaMeasureMode.AT_MOST) {
        float maxLineW = 0f;
        for (int i = 0; i < layout.getLineCount(); i++) {
          maxLineW = Math.max(maxLineW, layout.getLineWidth(i));
        }
        measuredWidth = Math.min(width, (float) Math.ceil(maxLineW));
      }

      int topPad = AppleLyricTextView.computeTopPadPx(density, liftDp);
      int bottomPad = AppleLyricTextView.computeBottomPadPx(density);
      float measuredHeight = layout.getHeight() + topPad + bottomPad;

      if (heightMode == YogaMeasureMode.EXACTLY && Float.isFinite(height)) {
        measuredHeight = height;
      } else if (heightMode == YogaMeasureMode.AT_MOST && Float.isFinite(height)) {
        measuredHeight = Math.min(measuredHeight, height);
      }

      return YogaMeasureOutput.make(measuredWidth, measuredHeight);
    }
  }

  @NonNull
  @Override
  public String getName() {
    return REACT_CLASS;
  }

  @NonNull
  @Override
  protected AppleLyricTextView createViewInstance(@NonNull ThemedReactContext reactContext) {
    return new AppleLyricTextView(reactContext);
  }

  @NonNull
  @Override
  public LyricShadowNode createShadowNodeInstance() {
    return new LyricShadowNode();
  }

  @NonNull
  @Override
  public Class<LyricShadowNode> getShadowNodeClass() {
    return LyricShadowNode.class;
  }

  @Override
  public void updateExtraData(@NonNull AppleLyricTextView root, Object extraData) {
    // No extra data needed; layout and rendering share the same props
  }

  @ReactProp(name = "text")
  public void setText(@NonNull AppleLyricTextView view, @Nullable String value) {
    view.setTextValue(value);
  }

  @ReactProp(name = "fontSize", defaultFloat = 18f)
  public void setFontSize(@NonNull AppleLyricTextView view, float size) {
    view.setFontSizeDp(size);
  }

  @ReactProp(name = "lineHeight", defaultFloat = 0f)
  public void setLineHeight(@NonNull AppleLyricTextView view, float lh) {
    view.setLineHeightDp(lh);
  }

  @ReactProp(name = "fontBold", defaultBoolean = true)
  public void setFontBold(@NonNull AppleLyricTextView view, boolean bold) {
    view.setFontBold(bold);
  }

  @ReactProp(name = "textAlign")
  public void setTextAlign(@NonNull AppleLyricTextView view, @Nullable String align) {
    view.setTextAlignValue(align);
  }

  @ReactProp(name = "liftDp", defaultFloat = 2.6f)
  public void setLiftDp(@NonNull AppleLyricTextView view, float liftDp) {
    view.setLiftDp(liftDp);
  }

  @ReactProp(name = "activeColor", customType = "Color")
  public void setActiveColor(@NonNull AppleLyricTextView view, @Nullable Integer color) {
    view.setActiveColor(color != null ? color : Color.WHITE);
  }

  @ReactProp(name = "inactiveColor", customType = "Color")
  public void setInactiveColor(@NonNull AppleLyricTextView view, @Nullable Integer color) {
    view.setInactiveColor(color != null ? color : Color.argb(102, 255, 255, 255));
  }

  @ReactProp(name = "glowColor", customType = "Color")
  public void setGlowColor(@NonNull AppleLyricTextView view, @Nullable Integer color) {
    view.setGlowColor(color != null ? color : Color.argb(72, 255, 255, 255));
  }

  @ReactProp(name = "isActive", defaultBoolean = false)
  public void setIsActive(@NonNull AppleLyricTextView view, boolean isActive) {
    view.setActiveState(isActive);
  }

  @ReactProp(name = "isPlaying", defaultBoolean = false)
  public void setIsPlaying(@NonNull AppleLyricTextView view, boolean isPlaying) {
    view.setPlayingState(isPlaying);
  }

  @ReactProp(name = "lineDurationMs", defaultFloat = 4000f)
  public void setLineDurationMs(@NonNull AppleLyricTextView view, float durationMs) {
    view.setLineDurationMs(durationMs);
  }

  @ReactProp(name = "playbackRate", defaultFloat = 1.0f)
  public void setPlaybackRate(@NonNull AppleLyricTextView view, float rate) {
    view.setPlaybackRate(rate);
  }

  @ReactProp(name = "wordTimings")
  public void setWordTimings(@NonNull AppleLyricTextView view, @Nullable String wordTimings) {
    view.setWordTimings(wordTimings);
  }

  // Packed progress sync payload: "token:progress" queued and committed in onAfterUpdateTransaction
  // after lineDurationMs / wordTimings / isActive have all settled in the same RN prop batch.
  @ReactProp(name = "progressSync")
  public void setProgressSync(@NonNull AppleLyricTextView view, @Nullable String payload) {
    if (payload == null || payload.isEmpty()) return;
    int colon = payload.indexOf(':');
    if (colon <= 0 || colon >= payload.length() - 1) return;
    try {
      int token = Integer.parseInt(payload.substring(0, colon));
      float initialProgress = Float.parseFloat(payload.substring(colon + 1));
      view.queueProgressSync(token, initialProgress);
    } catch (NumberFormatException ignored) {
    }
  }

  @Override
  protected void onAfterUpdateTransaction(@NonNull AppleLyricTextView view) {
    super.onAfterUpdateTransaction(view);
    view.commitPendingProgressSync();
  }
}
