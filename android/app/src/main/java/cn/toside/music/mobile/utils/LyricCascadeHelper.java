package cn.toside.music.mobile.utils;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.LinearInterpolator;
import android.widget.ScrollView;
import androidx.annotation.NonNull;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.UIManagerModule;
import java.util.ArrayList;
import java.util.WeakHashMap;

/**
 * Atomic UI-thread lyric scroll + Codex 700ms staggered cascading wave engine.
 *
 * Eliminates the 1-frame whole-panel vertical twitch caused by executing React Native
 * ScrollView.scrollTo (UIManager queue) and Animated.Value.setValue (NativeAnimated queue)
 * on separate VSync frames.
 *
 * Inside a single UIManager UIBlock on the Android main thread:
 * 1. Reads the exact live native sv.getScrollY() and targetRow.getTop().
 * 2. Compensates each visible row's translationY by (existingTy + deltaY) in the EXACT same
 *    frame as sv.scrollTo(0, targetY), yielding 0.000px visual discontinuity.
 * 3. Runs a single native 60fps ValueAnimator evaluating the exact 20-knot Codex LYRIC_STEP_CURVE
 *    with +48ms per-slot stagger down to translationY = 0.
 */
public final class LyricCascadeHelper {
  private static final float DURATION_MS = 700f;
  private static final float STAGGER_STEP_MS = 48f;
  private static final int MAX_STAGGER_SLOTS = 9;
  private static final long SETTLE_CANCEL_MS = 110L;

  // Exact 20-knot Codex LYRIC_STEP_CURVE (700ms)
  private static final float[] KNOT_MS = new float[] {
    0f, 16.7f, 33.3f, 50f, 66.7f, 116.7f, 133.3f, 150f, 183.3f, 216.7f,
    233.3f, 266.7f, 300f, 333.3f, 366.7f, 400f, 450f, 500f, 550f, 700f,
  };
  private static final float[] KNOT_VAL = new float[] {
    0f, 0.0294f, 0.0739f, 0.1287f, 0.1892f, 0.3904f, 0.4524f, 0.5108f, 0.6176f, 0.7075f,
    0.748f, 0.8131f, 0.8646f, 0.904f, 0.9335f, 0.9548f, 0.9762f, 0.9884f, 0.9952f, 1f,
  };

  // UI-thread only map of active animators keyed weakly by linesBox ViewGroup
  private static final WeakHashMap<ViewGroup, ValueAnimator> activeAnimators = new WeakHashMap<>();

  private static final class RowTrack {
    final View view;
    final float startTy;
    final float delayMs;

    RowTrack(View view, float startTy, float delayMs) {
      this.view = view;
      this.startTy = startTy;
      this.delayMs = delayMs;
    }
  }

  private LyricCascadeHelper() {}

  private static float evalLyricStepCurve(float tMs) {
    if (tMs <= 0f) return 0f;
    if (tMs >= DURATION_MS) return 1f;
    int lo = 0;
    int hi = KNOT_MS.length - 1;
    while (lo + 1 < hi) {
      int mid = (lo + hi) >>> 1;
      if (KNOT_MS[mid] <= tMs) lo = mid;
      else hi = mid;
    }
    float span = KNOT_MS[hi] - KNOT_MS[lo];
    if (span <= 0.0001f) return KNOT_VAL[hi];
    float frac = (tMs - KNOT_MS[lo]) / span;
    return KNOT_VAL[lo] + frac * (KNOT_VAL[hi] - KNOT_VAL[lo]);
  }

  private static void stopAnimatorFor(@NonNull ViewGroup linesBox) {
    ValueAnimator prev = activeAnimators.remove(linesBox);
    if (prev != null) {
      prev.cancel();
    }
  }

  private static int computeTopRelativeTo(@NonNull View child, @NonNull View ancestor) {
    int top = 0;
    View cur = child;
    int guard = 0;
    while (cur != null && cur != ancestor && guard++ < 16) {
      top += cur.getTop();
      ViewParent p = cur.getParent();
      cur = (p instanceof View) ? (View) p : null;
    }
    return top;
  }

  public static void cascadeScrollToLine(
      @NonNull ReactApplicationContext reactContext,
      final int scrollViewTag,
      final int linesBoxTag,
      final int targetIndex,
      final float anchorRatio,
      final boolean animate
  ) {
    UIManagerModule uiManager = reactContext.getNativeModule(UIManagerModule.class);
    if (uiManager == null) return;

    uiManager.addUIBlock(nativeViewHierarchyManager -> {
      try {
        View svRaw = nativeViewHierarchyManager.resolveView(scrollViewTag);
        View boxRaw = nativeViewHierarchyManager.resolveView(linesBoxTag);
        if (!(svRaw instanceof ScrollView) || !(boxRaw instanceof ViewGroup)) return;

        ScrollView sv = (ScrollView) svRaw;
        ViewGroup linesBox = (ViewGroup) boxRaw;
        if (!sv.isAttachedToWindow() || !linesBox.isAttachedToWindow()) return;

        int childCount = linesBox.getChildCount();
        if (targetIndex < 0 || targetIndex >= childCount) return;

        int viewportH = sv.getHeight();
        View content = sv.getChildCount() > 0 ? sv.getChildAt(0) : null;
        if (viewportH <= 0 || content == null) return;

        View targetRow = linesBox.getChildAt(targetIndex);
        if (targetRow == null) return;

        linesBox.setClipChildren(false);
        if (content instanceof ViewGroup) {
          ((ViewGroup) content).setClipChildren(false);
        }

        int boxTop = computeTopRelativeTo(linesBox, content);
        int exactRowTop = boxTop + targetRow.getTop();
        int maxScrollY = Math.max(0, content.getHeight() - viewportH);
        float clampedRatio = Float.isFinite(anchorRatio) ? Math.max(0f, Math.min(0.6f, anchorRatio)) : 0.22f;
        int targetYPx = Math.max(0, Math.min(maxScrollY, exactRowTop - Math.round(viewportH * clampedRatio)));

        int currentScrollY = sv.getScrollY();
        float deltaYPx = targetYPx - currentScrollY;

        stopAnimatorFor(linesBox);

        if (!animate || Math.abs(deltaYPx) < 1.5f) {
          for (int i = 0; i < childCount; i++) {
            View child = linesBox.getChildAt(i);
            if (child != null && child.getTranslationY() != 0f) {
              child.setTranslationY(0f);
            }
          }
          if (targetYPx != currentScrollY) {
            sv.scrollTo(0, targetYPx);
          }
          return;
        }

        // Clamp visual wave amplitude on huge distant seeks so rows glide cleanly across ~1 viewport
        float maxVisualAmp = viewportH * 0.88f;
        float visualDelta = Math.max(-maxVisualAmp, Math.min(maxVisualAmp, deltaYPx));
        boolean movingForward = deltaYPx >= 0f;

        final ArrayList<RowTrack> tracks = new ArrayList<>();
        float maxDelayMs = 0f;

        // Atomic same-frame compensation: every visible row holds its exact screen pixel position
        // when sv.scrollTo(0, targetYPx) commits right below.
        for (int i = 0; i < childCount; i++) {
          View child = linesBox.getChildAt(i);
          if (child == null) continue;
          int rel = i - targetIndex;
          float existingTy = child.getTranslationY();
          boolean inWindow = rel >= -6 && rel <= 14;

          if (!inWindow) {
            if (existingTy != 0f) child.setTranslationY(0f);
            continue;
          }

          float startTy = existingTy + visualDelta;
          if (Math.abs(startTy) < 0.5f) {
            if (existingTy != 0f) child.setTranslationY(0f);
            continue;
          }

          int slot = movingForward
              ? Math.min(MAX_STAGGER_SLOTS, Math.max(0, rel + 1))
              : Math.min(MAX_STAGGER_SLOTS, Math.max(0, -rel + 1));
          float delayMs = slot * STAGGER_STEP_MS;
          if (delayMs > maxDelayMs) maxDelayMs = delayMs;

          child.setTranslationY(startTy);
          tracks.add(new RowTrack(child, startTy, delayMs));
        }

        // Commit native ScrollView offset in the EXACT SAME UI-thread frame (0.000px jitter!)
        sv.scrollTo(0, targetYPx);

        if (tracks.isEmpty()) return;

        final float totalMs = DURATION_MS + maxDelayMs;
        final ValueAnimator animator = ValueAnimator.ofFloat(0f, totalMs);
        animator.setDuration((long) Math.ceil(totalMs));
        animator.setInterpolator(new LinearInterpolator());

        final boolean[] cancelled = new boolean[] { false };

        animator.addUpdateListener(anim -> {
          if (!linesBox.isAttachedToWindow()) {
            anim.cancel();
            return;
          }
          float elapsedMs = (Float) anim.getAnimatedValue();
          int n = tracks.size();
          for (int i = 0; i < n; i++) {
            RowTrack tr = tracks.get(i);
            float p = evalLyricStepCurve(elapsedMs - tr.delayMs);
            tr.view.setTranslationY(tr.startTy * (1f - p));
          }
        });

        animator.addListener(new AnimatorListenerAdapter() {
          @Override
          public void onAnimationCancel(Animator animation) {
            cancelled[0] = true;
            if (activeAnimators.get(linesBox) == animation) {
              activeAnimators.remove(linesBox);
            }
          }

          @Override
          public void onAnimationEnd(Animator animation) {
            if (activeAnimators.get(linesBox) == animation) {
              activeAnimators.remove(linesBox);
            }
            if (!cancelled[0]) {
              int n = tracks.size();
              for (int i = 0; i < n; i++) {
                tracks.get(i).view.setTranslationY(0f);
              }
            }
          }
        });

        activeAnimators.put(linesBox, animator);
        animator.start();
      } catch (Throwable ignored) {
      }
    });
  }

  public static void cancelCascade(
      @NonNull ReactApplicationContext reactContext,
      final int linesBoxTag,
      final boolean immediate
  ) {
    UIManagerModule uiManager = reactContext.getNativeModule(UIManagerModule.class);
    if (uiManager == null) return;

    uiManager.addUIBlock(nativeViewHierarchyManager -> {
      try {
        View boxRaw = nativeViewHierarchyManager.resolveView(linesBoxTag);
        if (!(boxRaw instanceof ViewGroup)) return;
        ViewGroup linesBox = (ViewGroup) boxRaw;

        stopAnimatorFor(linesBox);

        int childCount = linesBox.getChildCount();
        final ArrayList<RowTrack> residual = new ArrayList<>();
        for (int i = 0; i < childCount; i++) {
          View child = linesBox.getChildAt(i);
          if (child == null) continue;
          float ty = child.getTranslationY();
          if (Math.abs(ty) > 0.5f) {
            if (immediate || !linesBox.isAttachedToWindow()) {
              child.setTranslationY(0f);
            } else {
              residual.add(new RowTrack(child, ty, 0f));
            }
          } else if (ty != 0f) {
            child.setTranslationY(0f);
          }
        }

        if (residual.isEmpty()) return;

        // Smooth 110ms settle so grabbing lyrics mid-wave never snaps under the finger
        final ValueAnimator settle = ValueAnimator.ofFloat(0f, 1f);
        settle.setDuration(SETTLE_CANCEL_MS);
        settle.setInterpolator(new DecelerateInterpolator(2.0f));
        final boolean[] cancelled = new boolean[] { false };

        settle.addUpdateListener(anim -> {
          if (!linesBox.isAttachedToWindow()) {
            anim.cancel();
            return;
          }
          float p = (Float) anim.getAnimatedValue();
          int n = residual.size();
          for (int i = 0; i < n; i++) {
            RowTrack tr = residual.get(i);
            tr.view.setTranslationY(tr.startTy * (1f - p));
          }
        });
        settle.addListener(new AnimatorListenerAdapter() {
          @Override
          public void onAnimationCancel(Animator animation) {
            cancelled[0] = true;
            if (activeAnimators.get(linesBox) == animation) {
              activeAnimators.remove(linesBox);
            }
          }

          @Override
          public void onAnimationEnd(Animator animation) {
            if (activeAnimators.get(linesBox) == animation) {
              activeAnimators.remove(linesBox);
            }
            if (!cancelled[0]) {
              int n = residual.size();
              for (int i = 0; i < n; i++) {
                residual.get(i).view.setTranslationY(0f);
              }
            }
          }
        });

        activeAnimators.put(linesBox, settle);
        settle.start();
      } catch (Throwable ignored) {
      }
    });
  }
}
