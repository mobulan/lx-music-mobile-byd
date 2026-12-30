package cn.toside.music.mobile.utils;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.os.SystemClock;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.view.View;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import java.text.BreakIterator;
import java.util.ArrayList;

/**
 * Apple Music style progressive lyric line view.
 *
 * Features:
 * - Zero JS frame overhead: 60fps Choreographer animation runs purely natively while active & playing.
 * - Feathered left-to-right gradient sweep (~1.35 character width soft feather zone) across wrapped lines.
 * - Already-sung characters brighten to solid activeColor with subtle bloom and gently float upward (~2dp).
 * - Pausing freezes sweep seamlessly in place; resuming continues without jump; seeking/rate-change snaps cleanly.
 * - Inactive lines render in a single fast StaticLayout pass with zero animation callbacks.
 */
public class AppleLyricTextView extends View {
  private static final float MAX_SWEEP_PROGRESS = 1.06f;

  private String text = "";
  private float fontSizeDp = 18f;
  private float lineHeightDp = 0f;
  private boolean fontBold = true;
  private String textAlign = "left";
  private float liftDp = 2.0f;

  private int activeColor = Color.WHITE;
  private int inactiveColor = Color.argb(102, 255, 255, 255);
  private int glowColor = Color.argb(72, 255, 255, 255);

  private boolean isActive = false;
  private boolean isPlaying = false;
  private float lineDurationMs = 4000f;
  private float playbackRate = 1.0f;
  private int syncToken = 0;

  private float anchorProgress = 0f;
  private long anchorUptimeMs = 0L;
  private boolean animRunning = false;

  private final TextPaint inactivePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
  private final TextPaint activePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
  private final TextPaint sweepPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);

  @Nullable private StaticLayout cachedLayout = null;
  private int cachedWidthPx = -1;
  private boolean layoutDirty = true;
  private final ArrayList<ArrayList<int[]>> cachedAllLineClusters = new ArrayList<>();
  @Nullable private BreakIterator breakIterator = null;
  @Nullable private LinearGradient unitSweepGradient = null;
  private final Matrix shaderMatrix = new Matrix();
  private boolean gradientDirty = true;

  private final Runnable frameTick = new Runnable() {
    @Override
    public void run() {
      animRunning = false;
      if (!isAttachedToWindow() || !isActive || !isPlaying) return;
      invalidate();
      if (computeCurrentProgress() < MAX_SWEEP_PROGRESS) {
        scheduleNextFrame();
      }
    }
  };

  public AppleLyricTextView(Context context) {
    super(context);
    setWillNotDraw(false);
    syncPaints();
  }

  public static Layout.Alignment resolveAlignment(@Nullable String align) {
    if ("center".equals(align)) return Layout.Alignment.ALIGN_CENTER;
    if ("right".equals(align)) return Layout.Alignment.ALIGN_OPPOSITE;
    return Layout.Alignment.ALIGN_NORMAL;
  }

  public static void configureBasePaint(
      @NonNull TextPaint paint,
      float density,
      float fontSizeDp,
      boolean bold
  ) {
    paint.setTextSize(Math.max(8f, fontSizeDp) * density);
    paint.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
    paint.setLetterSpacing(bold ? -0.012f : 0f);
  }

  public static int computeTopPadPx(float density, float liftDp) {
    float liftPx = Math.max(0f, liftDp) * density;
    return (int) Math.ceil(liftPx + 3f * density);
  }

  public static int computeBottomPadPx(float density) {
    return (int) Math.ceil(3f * density);
  }

  @SuppressWarnings("deprecation")
  public static StaticLayout buildStaticLayout(
      @NonNull String text,
      @NonNull TextPaint paint,
      int availWidthPx,
      float density,
      float lineHeightDp,
      @Nullable String textAlign
  ) {
    int safeWidth = Math.max(1, availWidthPx);
    Layout.Alignment alignment = resolveAlignment(textAlign);

    Paint.FontMetrics fm = paint.getFontMetrics();
    float naturalLineH = Math.max(1f, fm.descent - fm.ascent);
    float targetLineH = lineHeightDp > 0f ? lineHeightDp * density : naturalLineH * 1.24f;
    float spacingAdd = Math.max(0f, targetLineH - naturalLineH);

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      StaticLayout.Builder builder = StaticLayout.Builder
          .obtain(text, 0, text.length(), paint, safeWidth)
          .setAlignment(alignment)
          .setLineSpacing(spacingAdd, 1.0f)
          .setIncludePad(false)
          .setBreakStrategy(Layout.BREAK_STRATEGY_SIMPLE);
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        builder.setUseLineSpacingFromFallbacks(true);
      }
      return builder.build();
    }
    return new StaticLayout(text, paint, safeWidth, alignment, 1.0f, spacingAdd, false);
  }

  private void syncPaints() {
    float density = getResources().getDisplayMetrics().density;
    configureBasePaint(inactivePaint, density, fontSizeDp, fontBold);
    configureBasePaint(activePaint, density, fontSizeDp, fontBold);
    configureBasePaint(sweepPaint, density, fontSizeDp, fontBold);

    inactivePaint.setColor(inactiveColor);
    inactivePaint.clearShadowLayer();

    activePaint.setColor(activeColor);
    float glowRadiusPx = Math.min(5.5f * density, activePaint.getTextSize() * 0.22f);
    if (Color.alpha(glowColor) > 0) {
      activePaint.setShadowLayer(glowRadiusPx, 0f, 0f, glowColor);
    } else {
      activePaint.clearShadowLayer();
    }
  }

  private float computeCurrentProgress() {
    if (!isActive) return 0f;
    if (!isPlaying) return anchorProgress;
    float dur = Math.max(400f, lineDurationMs);
    float rate = playbackRate > 0.1f ? playbackRate : 1.0f;
    long elapsed = Math.max(0L, SystemClock.uptimeMillis() - anchorUptimeMs);
    float p = anchorProgress + ((elapsed * rate) / dur);
    return Math.max(0f, Math.min(MAX_SWEEP_PROGRESS, p));
  }

  private void scheduleNextFrame() {
    if (animRunning || !isAttachedToWindow() || !isActive || !isPlaying) return;
    animRunning = true;
    postOnAnimation(frameTick);
  }

  private void stopAnimation() {
    if (animRunning) {
      removeCallbacks(frameTick);
      animRunning = false;
    }
  }

  public void setTextValue(@Nullable String value) {
    String safe = value != null ? value : "";
    if (!safe.equals(text)) {
      text = safe;
      layoutDirty = true;
      cachedAllLineClusters.clear();
      invalidate();
    }
  }

  public void setFontSizeDp(float size) {
    float safe = Float.isFinite(size) && size > 6f ? size : 18f;
    if (Math.abs(fontSizeDp - safe) > 0.05f) {
      fontSizeDp = safe;
      layoutDirty = true;
      syncPaints();
      invalidate();
    }
  }

  public void setLineHeightDp(float lh) {
    float safe = Float.isFinite(lh) && lh >= 0f ? lh : 0f;
    if (Math.abs(lineHeightDp - safe) > 0.05f) {
      lineHeightDp = safe;
      layoutDirty = true;
      invalidate();
    }
  }

  public void setFontBold(boolean bold) {
    if (fontBold != bold) {
      fontBold = bold;
      layoutDirty = true;
      syncPaints();
      invalidate();
    }
  }

  public void setTextAlignValue(@Nullable String align) {
    String safe = align != null ? align : "left";
    if (!safe.equals(textAlign)) {
      textAlign = safe;
      layoutDirty = true;
      invalidate();
    }
  }

  public void setLiftDp(float value) {
    float safe = Float.isFinite(value) ? Math.max(0f, Math.min(8f, value)) : 2.0f;
    if (Math.abs(liftDp - safe) > 0.05f) {
      liftDp = safe;
      invalidate();
    }
  }

  public void setActiveColor(int color) {
    if (activeColor != color) {
      activeColor = color;
      gradientDirty = true;
      syncPaints();
      invalidate();
    }
  }

  public void setInactiveColor(int color) {
    if (inactiveColor != color) {
      inactiveColor = color;
      gradientDirty = true;
      syncPaints();
      invalidate();
    }
  }

  public void setGlowColor(int color) {
    if (glowColor != color) {
      glowColor = color;
      syncPaints();
      invalidate();
    }
  }

  public void setLineDurationMs(float durationMs) {
    float safe = Float.isFinite(durationMs) && durationMs >= 400f ? durationMs : 4000f;
    if (Math.abs(lineDurationMs - safe) > 5f) {
      if (isActive && isPlaying) {
        anchorProgress = computeCurrentProgress();
        anchorUptimeMs = SystemClock.uptimeMillis();
      }
      lineDurationMs = safe;
    }
  }

  public void setPlaybackRate(float rate) {
    float safe = Float.isFinite(rate) && rate >= 0.25f && rate <= 4.0f ? rate : 1.0f;
    if (Math.abs(playbackRate - safe) > 0.005f) {
      if (isActive && isPlaying) {
        anchorProgress = computeCurrentProgress();
        anchorUptimeMs = SystemClock.uptimeMillis();
      }
      playbackRate = safe;
    }
  }

  public void setActiveState(boolean active) {
    if (isActive == active) return;
    isActive = active;
    if (!isActive) {
      stopAnimation();
      anchorProgress = 0f;
      invalidate();
    } else {
      anchorUptimeMs = SystemClock.uptimeMillis();
      invalidate();
      if (isPlaying && computeCurrentProgress() < MAX_SWEEP_PROGRESS) {
        scheduleNextFrame();
      }
    }
  }

  public void setPlayingState(boolean playing) {
    if (isPlaying == playing) return;
    if (isActive) {
      anchorProgress = computeCurrentProgress();
      anchorUptimeMs = SystemClock.uptimeMillis();
    }
    isPlaying = playing;
    if (isActive && isPlaying && anchorProgress < MAX_SWEEP_PROGRESS) {
      scheduleNextFrame();
    } else {
      stopAnimation();
      invalidate();
    }
  }

  public void applyProgressSync(int token, float initialProgress) {
    float clamped = Float.isFinite(initialProgress)
        ? Math.max(0f, Math.min(MAX_SWEEP_PROGRESS, initialProgress))
        : 0f;
    if (token == syncToken && Math.abs(anchorProgress - clamped) < 0.01f) return;
    syncToken = token;
    anchorProgress = clamped;
    anchorUptimeMs = SystemClock.uptimeMillis();
    invalidate();
    if (isActive && isPlaying && anchorProgress < MAX_SWEEP_PROGRESS) {
      scheduleNextFrame();
    }
  }

  private void ensureLayout(int widthPx) {
    if (!layoutDirty && cachedLayout != null && cachedWidthPx == widthPx) return;
    float density = getResources().getDisplayMetrics().density;
    syncPaints();
    cachedWidthPx = widthPx;
    cachedLayout = buildStaticLayout(text, inactivePaint, widthPx, density, lineHeightDp, textAlign);
    layoutDirty = false;
    cachedAllLineClusters.clear();
  }

  private void ensureUnitGradient() {
    if (!gradientDirty && unitSweepGradient != null) return;
    unitSweepGradient = new LinearGradient(
        0f, 0f,
        1f, 0f,
        activeColor,
        inactiveColor,
        Shader.TileMode.CLAMP
    );
    gradientDirty = false;
  }

  private ArrayList<int[]> getLineGraphemeClusters(int lineIdx, int lineStart, int lineEnd) {
    while (cachedAllLineClusters.size() <= lineIdx) {
      cachedAllLineClusters.add(null);
    }
    ArrayList<int[]> existing = cachedAllLineClusters.get(lineIdx);
    if (existing != null) {
      return existing;
    }

    ArrayList<int[]> clusters = new ArrayList<>();
    if (lineEnd > lineStart) {
      if (breakIterator == null) {
        breakIterator = BreakIterator.getCharacterInstance();
      }
      String sub = text.substring(lineStart, lineEnd);
      breakIterator.setText(sub);
      int start = breakIterator.first();
      for (int end = breakIterator.next(); end != BreakIterator.DONE; start = end, end = breakIterator.next()) {
        clusters.add(new int[] { lineStart + start, lineStart + end });
      }
    }
    cachedAllLineClusters.set(lineIdx, clusters);
    return clusters;
  }

  @Override
  protected void onSizeChanged(int w, int h, int oldw, int oldh) {
    super.onSizeChanged(w, h, oldw, oldh);
    if (w != oldw) {
      layoutDirty = true;
    }
  }

  @Override
  protected void onAttachedToWindow() {
    super.onAttachedToWindow();
    if (isActive && isPlaying && computeCurrentProgress() < MAX_SWEEP_PROGRESS) {
      scheduleNextFrame();
    }
  }

  @Override
  protected void onDetachedFromWindow() {
    stopAnimation();
    sweepPaint.setShader(null);
    unitSweepGradient = null;
    gradientDirty = true;
    super.onDetachedFromWindow();
  }

  @Override
  protected void onDraw(@NonNull Canvas canvas) {
    int width = getWidth();
    if (width <= 0 || text.isEmpty()) return;

    ensureLayout(width);
    StaticLayout layout = cachedLayout;
    if (layout == null) return;

    float density = getResources().getDisplayMetrics().density;
    int topPadPx = computeTopPadPx(density, liftDp);

    // Fast path for non-active lines: single crisp StaticLayout draw
    if (!isActive) {
      canvas.save();
      canvas.translate(0f, topPadPx);
      layout.draw(canvas);
      canvas.restore();
      return;
    }

    float progress = computeCurrentProgress();
    float liftPx = Math.max(0f, liftDp) * density;
    float textSizePx = activePaint.getTextSize();
    float featherPx = Math.max(textSizePx * 1.35f, 18f * density);
    float glowRadiusPx = Math.min(5.5f * density, textSizePx * 0.22f);
    int baseGlowAlpha = Color.alpha(glowColor);
    int glowR = Color.red(glowColor);
    int glowG = Color.green(glowColor);
    int glowB = Color.blue(glowColor);

    int lineCount = layout.getLineCount();
    float totalWidth = 0f;
    for (int l = 0; l < lineCount; l++) {
      totalWidth += Math.max(1f, layout.getLineWidth(l));
    }

    float globalSweep = progress * (totalWidth + featherPx);
    float accumWidth = 0f;

    for (int l = 0; l < lineCount; l++) {
      int rawStart = layout.getLineStart(l);
      int rawEnd = layout.getLineEnd(l);
      while (rawEnd > rawStart) {
        char ch = text.charAt(rawEnd - 1);
        if (ch == '\n' || ch == '\r') rawEnd--;
        else break;
      }

      float lineW = Math.max(1f, layout.getLineWidth(l));
      float lineLeft = layout.getLineLeft(l);
      float lineRight = layout.getLineRight(l);
      float baseline = layout.getLineBaseline(l) + topPadPx;
      float localSweep = globalSweep - accumWidth;
      accumWidth += lineW;

      if (rawEnd <= rawStart) continue;

      // Sub-line completely unsung
      if (localSweep <= 0f) {
        canvas.drawText(text, rawStart, rawEnd, lineLeft, baseline, inactivePaint);
        continue;
      }

      // Sub-line completely sung (solid bright white + bloom + upward float)
      if (localSweep >= lineW + featherPx) {
        canvas.drawText(text, rawStart, rawEnd, lineLeft, baseline - liftPx, activePaint);
        continue;
      }

      // Active sweeping sub-line:
      // [lineLeft .. solidRight] -> solid sung + lifted
      // [solidRight .. featherEnd] -> smooth feathered LinearGradient + progressive upward float
      // [featherEnd .. lineRight] -> dim unsung at baseline
      float featherEnd = lineLeft + localSweep;
      float solidRight = featherEnd - featherPx;

      ensureUnitGradient();
      if (unitSweepGradient != null) {
        shaderMatrix.setScale(featherPx, 1f);
        shaderMatrix.postTranslate(solidRight, 0f);
        unitSweepGradient.setLocalMatrix(shaderMatrix);
        sweepPaint.setShader(unitSweepGradient);
      }
      sweepPaint.setColor(Color.WHITE);

      // Safe BiDi/RTL fallback: draw feathered sub-line directly with single shader pass to avoid x-origin reorder
      if (layout.getParagraphDirection(l) < 0) {
        float lineT = Math.max(0f, Math.min(1f, localSweep / (lineW + featherPx)));
        float easeLineT = lineT * lineT * (3f - 2f * lineT);
        int dynGlowAlpha = Math.round(baseGlowAlpha * easeLineT);
        if (dynGlowAlpha > 2) {
          sweepPaint.setShadowLayer(glowRadiusPx, 0f, 0f, Color.argb(dynGlowAlpha, glowR, glowG, glowB));
        } else {
          sweepPaint.clearShadowLayer();
        }
        canvas.drawText(text, rawStart, rawEnd, lineLeft, baseline - easeLineT * liftPx, sweepPaint);
        sweepPaint.setShader(null);
        sweepPaint.clearShadowLayer();
        continue;
      }

      ArrayList<int[]> clusters = getLineGraphemeClusters(l, rawStart, rawEnd);
      int n = clusters.size();

      int sungBatchStart = -1;
      int sungBatchEnd = -1;
      float sungBatchX = Float.MAX_VALUE;

      int unsungBatchStart = -1;
      int unsungBatchEnd = -1;
      float unsungBatchX = Float.MAX_VALUE;

      for (int i = 0; i < n; i++) {
        int[] range = clusters.get(i);
        int cStart = range[0];
        int cEnd = range[1];

        float x0 = layout.getPrimaryHorizontal(cStart);
        float x1 = (cEnd < rawEnd) ? layout.getPrimaryHorizontal(cEnd) : lineRight;
        float lo = Math.min(x0, x1);
        float hi = Math.max(x0, x1);

        if (hi <= solidRight) {
          if (unsungBatchStart >= 0) {
            canvas.drawText(text, unsungBatchStart, unsungBatchEnd, unsungBatchX, baseline, inactivePaint);
            unsungBatchStart = -1;
            unsungBatchX = Float.MAX_VALUE;
          }
          if (sungBatchStart < 0) {
            sungBatchStart = cStart;
            sungBatchX = lo;
          } else {
            sungBatchX = Math.min(sungBatchX, lo);
          }
          sungBatchEnd = cEnd;
        } else if (lo >= featherEnd) {
          if (sungBatchStart >= 0) {
            canvas.drawText(text, sungBatchStart, sungBatchEnd, sungBatchX, baseline - liftPx, activePaint);
            sungBatchStart = -1;
            sungBatchX = Float.MAX_VALUE;
          }
          if (unsungBatchStart < 0) {
            unsungBatchStart = cStart;
            unsungBatchX = lo;
          } else {
            unsungBatchX = Math.min(unsungBatchX, lo);
          }
          unsungBatchEnd = cEnd;
        } else {
          // Flush any pending batches before drawing feathered glyph
          if (sungBatchStart >= 0) {
            canvas.drawText(text, sungBatchStart, sungBatchEnd, sungBatchX, baseline - liftPx, activePaint);
            sungBatchStart = -1;
            sungBatchX = Float.MAX_VALUE;
          }
          if (unsungBatchStart >= 0) {
            canvas.drawText(text, unsungBatchStart, unsungBatchEnd, unsungBatchX, baseline, inactivePaint);
            unsungBatchStart = -1;
            unsungBatchX = Float.MAX_VALUE;
          }

          float cx = (lo + hi) * 0.5f;
          float t = Math.max(0f, Math.min(1f, (featherEnd - cx) / featherPx));
          float easeT = t * t * (3f - 2f * t);
          float charY = baseline - easeT * liftPx;

          // Keep blur radius constant (glowRadiusPx) and modulate alpha only so HWUI caches glyph masks cleanly
          int dynGlowAlpha = Math.round(baseGlowAlpha * easeT);
          if (dynGlowAlpha > 2) {
            sweepPaint.setShadowLayer(glowRadiusPx, 0f, 0f, Color.argb(dynGlowAlpha, glowR, glowG, glowB));
          } else {
            sweepPaint.clearShadowLayer();
          }
          canvas.drawText(text, cStart, cEnd, lo, charY, sweepPaint);
        }
      }

      if (sungBatchStart >= 0) {
        canvas.drawText(text, sungBatchStart, sungBatchEnd, sungBatchX, baseline - liftPx, activePaint);
      }
      if (unsungBatchStart >= 0) {
        canvas.drawText(text, unsungBatchStart, unsungBatchEnd, unsungBatchX, baseline, inactivePaint);
      }

      sweepPaint.setShader(null);
      sweepPaint.clearShadowLayer();
    }

    if (isPlaying && progress < MAX_SWEEP_PROGRESS) {
      scheduleNextFrame();
    }
  }
}
