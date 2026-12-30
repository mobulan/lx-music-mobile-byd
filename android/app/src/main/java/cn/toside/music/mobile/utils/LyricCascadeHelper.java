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
 * Continuous zero-jump native UI-thread lyric scroll + Codex 700ms staggered cascading wave engine.
 *
 * Key invariant (zero 1-frame flicker or bottom-row culling):
 * Instead of teleporting sv.scrollTo(targetY) at t=0 and compensating with translationY = +deltaY
 * (which causes 1-frame Android ScrollView + RenderEffect culling/double-render artifacts),
 * scrollY itself animates smoothly from S0 to S1 = S0 + D via the exact Codex 20-knot curve p(t),
 * while each visible row applies ONLY the smooth relative stagger lag:
 *
 *   scrollY(t) = S0 + D * p(t)
 *   ty_i(t)    = existingTy_i * (1 - p_i(t)) + D * (p(t) - p_i(t))
 *
 * Proof of exact screen trajectory:
 *   screenY_i(t) = top_i - scrollY(t) + ty_i(t)
 *                = top_i - S0 - D * p_i(t) + existingTy_i * (1 - p_i(t))
 *
 * At t = 0: scrollY(0) = S0 (0px jump!), ty_i(0) = existingTy_i (0px jump!).
 * At t = end: scrollY = S1, ty_i = 0.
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
    final float existingTy;
    final float delayMs;

    RowTrack(View view, float existingTy, float delayMs) {
      this.view = view;
      this.existingTy = existingTy;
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

        final ScrollView sv = (ScrollView) svRaw;
        final ViewGroup linesBox = (ViewGroup) boxRaw;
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
        final int targetYPx = Math.max(0, Math.min(maxScrollY, exactRowTop - Math.round(viewportH * clampedRatio)));

        final int startScrollY = sv.getScrollY();
        final float deltaYPx = targetYPx - startScrollY;

        stopAnimatorFor(linesBox);

        if (!animate || Math.abs(deltaYPx) < 1.5f) {
          for (int i = 0; i < childCount; i++) {
            View child = linesBox.getChildAt(i);
            if (child != null && child.getTranslationY() != 0f) {
              child.setTranslationY(0f);
            }
          }
          if (targetYPx != startScrollY) {
            sv.scrollTo(0, targetYPx);
          }
          return;
        }

        // Clamp stagger lag amplitude on huge distant seeks so rows never stretch wildly across screens
        final float maxLagDelta = viewportH * 0.65f;
        final float lagDelta = Math.max(-maxLagDelta, Math.min(maxLagDelta, deltaYPx));
        boolean movingForward = deltaYPx >= 0f;

        final ArrayList<RowTrack> tracks = new ArrayList<>();
        float maxDelayMs = 0f;

        // Track visible/near-viewport rows without jumping their translationY at t=0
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

          int slot = movingForward
              ? Math.min(MAX_STAGGER_SLOTS, Math.max(0, rel + 1))
              : Math.min(MAX_STAGGER_SLOTS, Math.max(0, -rel + 1));
          float delayMs = slot * STAGGER_STEP_MS;
          if (delayMs > maxDelayMs) maxDelayMs = delayMs;

          tracks.add(new RowTrack(child, existingTy, delayMs));
        }

        final float totalMs = DURATION_MS + maxDelayMs;
        final ValueAnimator animator = ValueAnimator.ofFloat(0f, totalMs);
        animator.setDuration((long) Math.ceil(totalMs));
        animator.setInterpolator(new LinearInterpolator());

        final boolean[] cancelled = new boolean[] { false };

        animator.addUpdateListener(anim -> {
          if (!sv.isAttachedToWindow() || !linesBox.isAttachedToWindow()) {
            anim.cancel();
            return;
          }
          float elapsedMs = (Float) anim.getAnimatedValue();
          float pScroll = evalLyricStepCurve(elapsedMs);
          int curScrollY = startScrollY + Math.round(deltaYPx * pScroll);
          if (sv.getScrollY() != curScrollY) {
            sv.scrollTo(0, curScrollY);
          }

          int n = tracks.size();
          for (int i = 0; i < n; i++) {
            RowTrack tr = tracks.get(i);
            float pRow = evalLyricStepCurve(elapsedMs - tr.delayMs);
            float ty = tr.existingTy * (1f - pRow) + lagDelta * (pScroll - pRow);
            tr.view.setTranslationY(ty);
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
              if (sv.isAttachedToWindow() && sv.getScrollY() != targetYPx) {
                sv.scrollTo(0, targetYPx);
              }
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
            tr.view.setTranslationY(tr.existingTy * (1f - p));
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
