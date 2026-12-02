package cn.toside.music.mobile.voice;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.widget.Toast;
import cn.toside.music.mobile.MainActivity;
import cn.toside.music.mobile.MainApplication;
import com.facebook.react.ReactInstanceManager;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactContext;
import com.facebook.react.bridge.WritableMap;

public class VoiceReceiver extends BroadcastReceiver {
  private static final String TAG = "VoiceCommand";

  public static final String ACTION_BYD_JUMP_TO = "com.byd.action.AUTOVOICE_JUMP_TO";
  public static final String ACTION_BYD_PLAY_DOWNLOAD = "com.byd.action.AUTOVOICE_PLAY_DOWNLOAD";
  public static final String ACTION_BYD_PLAY_FAVORITE = "com.byd.action.AUTOVOICE_PLAY_FAVORITE";
  public static final String ACTION_BYD_PLAY_LATELY = "com.byd.action.AUTOVOICE_PLAY_LATELY";
  public static final String ACTION_BYD_PLAY_RANDOM = "com.byd.action.AUTOVOICE_PLAY_RANDOM";
  public static final String ACTION_BYD_RECOMMEND = "com.byd.action.AUTOVOICE_RECOMMEND";
  public static final String ACTION_BYD_SEARCH = "com.byd.action.AUTOVOICE_SEARCH";
  public static final String ACTION_BYD_SEARCH_PLUS = "com.byd.action.AUTOVOICE_SEARCH_PLUS";
  public static final String ACTION_CAR_ACTIONS = "cn.kuwo.music.car.actions";
  public static final String ACTION_JUMP = "cn.kuwo.kwmusicauto.action.JUMP";
  public static final String ACTION_MEDIA_BUTTON = "cn.kuwo.kwmusicauto.action.MEDIA_BUTTON";
  public static final String ACTION_OPEN_FAVORITE_MUSIC = "cn.kuwo.kwmusicauto.action.OPEN_FAVORITE_MUSIC";
  public static final String ACTION_PAGE_OPERATION = "cn.kuwo.kwmusicauto.action.PAGE_OPERATION";
  public static final String ACTION_PLAY_ALBUM = "cn.kuwo.kwmusicauto.action.PLAY_ALBUM";
  public static final String ACTION_PLAY_ALL_MUSIC = "cn.kuwo.kwmusicauto.action.vip.PLAY_ALL_MUSIC";
  public static final String ACTION_PLAY_MUSIC = "cn.kuwo.kwmusicauto.action.PLAY_MUSIC";
  public static final String ACTION_PLAY_MUSIC_BY_TYPE = "cn.kuwo.kwmusicauto.action.PLAY_MUSIC_BY_TYPE";
  public static final String ACTION_PLAY_MUSIC_INDEX = "cn.kuwo.kwmusicauto.action.PLAY_MUSIC_INDEX";
  public static final String ACTION_RANDOM_PLAY = "cn.kuwo.kwmusicauto.action.RANDOM_PLAY_MUSIC";
  public static final String ACTION_SEARCH_AND_PLAY_BY_SONGLISTID = "cn.kuwo.kwmusicauto.action.SEARCH_AND_PLAY_MUSIC_BY_SONGLISTID";
  public static final String ACTION_SEARCH_MUSIC = "cn.kuwo.kwmusicauto.action.SEARCH_MUSIC";
  public static final String ACTION_STARTAPP = "cn.kuwo.kwmusicauto.action.STARTAPP";

  public static final String EXTRA_BYD_ARTIST = "EXTRA_ARTIST_SEARCH";
  public static final String EXTRA_BYD_KEYWORDS = "EXTRA_KEYWORDS_SEARCH";

  public static final String TYPE_CONTINUE_PLAY = "continuePlay";
  public static final String TYPE_OPEN_APP = "openApp";
  public static final String TYPE_PLAYER = "player";
  public static final String TYPE_PLAY_FAVORITE = "playFavorite";
  public static final String TYPE_SEARCH_PLAY = "searchPlay";

  private void dispatch(Context context, String type, String keyword, String artist, String playerAction) {
    Log.d(TAG, "dispatch: type=" + type + " keyword=" + keyword + " artist=" + artist + " cmd=" + playerAction);
    String safeKeyword = keyword == null ? null : truncate(keyword, 200);
    String safeArtist = artist == null ? null : truncate(artist, 200);
    if (TYPE_SEARCH_PLAY.equals(type) || TYPE_PLAYER.equals(type) || TYPE_CONTINUE_PLAY.equals(type) || TYPE_PLAY_FAVORITE.equals(type)) {
      VoicePendingStore.save(context, type, safeKeyword, safeArtist, playerAction);
    }
    ReactContext reactContext = getReactContext(context);
    if (reactContext == null || !reactContext.hasActiveReactInstance()) {
      launchApp(context);
      return;
    }
    WritableMap params = Arguments.createMap();
    params.putString("type", type);
    if (safeKeyword != null) params.putString("keyword", safeKeyword);
    if (safeArtist != null) params.putString("artist", safeArtist);
    if (playerAction != null) params.putString("playerAction", playerAction);
    VoiceEvent.send(reactContext, params);
  }

  private void dispatchKeywordFallback(Context context, String artist) {
    String trimmed = trimSinger(artist);
    if (trimmed == null || trimmed.isEmpty()) {
      dispatch(context, TYPE_OPEN_APP, null, null, null);
    } else {
      dispatch(context, TYPE_SEARCH_PLAY, stripPlayPrefix(trimmed), null, null);
    }
  }

  private String extractQuery(Bundle bundle) {
    if (bundle == null) return null;
    String[] keys = {"keyword", "query", "songname", "songName", "song", "name", "value", "content", "key", "search", "title", "word", "searchKey"};
    for (String key : keys) {
      if (bundle.containsKey(key)) {
        Object val = bundle.get(key);
        if (val != null) {
          String trimmed = val.toString().trim();
          if (!trimmed.isEmpty()) return stripPlayPrefix(trimmed);
        }
      }
    }
    for (String key : bundle.keySet()) {
      if (!isSystemExtra(key)) {
        Object val = bundle.get(key);
        if (val instanceof String) {
          String trimmed = ((String) val).trim();
          if (!trimmed.isEmpty() && !isSystemValue(trimmed)) {
            return stripPlayPrefix(trimmed);
          }
        }
      }
    }
    return null;
  }

  private String extractSinger(Bundle bundle) {
    if (bundle == null) return null;
    String[] keys = {"singer", "singerName", "singername", "singer_name", "singers", "artist", "artistName", "artist_name", "artists", "albumArtist", "album_artist"};
    for (String key : keys) {
      if (bundle.containsKey(key)) {
        Object val = bundle.get(key);
        if (val != null) {
          String trimmed = val.toString().trim();
          if (!trimmed.isEmpty()) return trimmed;
        }
      }
    }
    return null;
  }

  private ReactContext getReactContext(Context context) {
    try {
      ReactInstanceManager manager = ((MainApplication) context.getApplicationContext())
        .getReactNativeHost()
        .getReactInstanceManager();
      return manager == null ? null : manager.getCurrentReactContext();
    } catch (Exception e) {
      return null;
    }
  }

  private boolean isSystemExtra(String key) {
    return Intent.EXTRA_TEXT.equals(key) || key.startsWith("android.");
  }

  private boolean isSystemValue(String value) {
    return value.startsWith("cn.kuwo") || value.startsWith("com.kuwo") || value.startsWith("http");
  }

  private void launchApp(Context context) {
    try {
      Intent intent = new Intent(context, MainActivity.class);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
      context.startActivity(intent);
    } catch (Exception e) {
      Log.w(TAG, "launchApp failed", e);
    }
  }

  private void showToast(final Context context, final String message) {
    try {
      new Handler(Looper.getMainLooper()).post(() ->
        Toast.makeText(context.getApplicationContext(), message, Toast.LENGTH_LONG).show()
      );
    } catch (Exception e) {
      Log.w(TAG, "toast failed", e);
    }
  }

  private String stripPlayPrefix(String str) {
    String trimmed = str.trim();
    String[] cnPrefixes = {"播放", "来一首", "来首", "放一首", "放首", "播放一下", "给我播放", "想听", "我想听", "听听", "来听"};
    for (String prefix : cnPrefixes) {
      if (trimmed.startsWith(prefix)) {
        return trimmed.substring(prefix.length()).trim();
      }
    }
    String[] enPrefixes = {"play ", "play:", "song ", "search "};
    String lower = trimmed.toLowerCase();
    for (String prefix : enPrefixes) {
      if (lower.startsWith(prefix)) {
        return trimmed.substring(prefix.length()).trim();
      }
    }
    return trimmed;
  }

  private String trimSinger(String str) {
    if (str == null) return null;
    String trimmed = str.trim();
    return trimmed.isEmpty() ? null : trimmed;
  }

  private String truncate(String str, int maxLen) {
    return str.length() > maxLen ? str.substring(0, maxLen) : str;
  }

  @Override
  public void onReceive(Context context, Intent intent) {
    if (intent == null) return;
    VoiceRegistrar.register(context);
    String action = intent.getAction();
    Log.d(TAG, "receive action=" + action);
    Bundle extras = intent.getExtras();
    if (VoiceSettings.isTipEnabled(context)) {
      showToast(context, "语音指令已到: " + (action == null ? "(无action)" : action));
    }
    if (action == null) return;

    if (ACTION_STARTAPP.equals(action)) {
      dispatch(context, TYPE_OPEN_APP, null, null, null);
      return;
    }
    if (ACTION_BYD_SEARCH.equals(action) || ACTION_BYD_SEARCH_PLUS.equals(action)) {
      String kw = extras == null ? null : extras.getString(EXTRA_BYD_KEYWORDS);
      String artist = extras == null ? null : extras.getString(EXTRA_BYD_ARTIST);
      if (kw == null || kw.trim().isEmpty()) {
        dispatchKeywordFallback(context, artist);
        return;
      }
      String stripped = stripPlayPrefix(kw.trim());
      if (stripped.isEmpty()) {
        dispatchKeywordFallback(context, artist);
      } else {
        dispatch(context, TYPE_SEARCH_PLAY, stripped, trimSinger(artist), null);
      }
      return;
    }
    if (ACTION_BYD_PLAY_FAVORITE.equals(action)) {
      dispatch(context, TYPE_PLAY_FAVORITE, null, null, null);
      return;
    }
    if (ACTION_BYD_PLAY_RANDOM.equals(action)
      || ACTION_BYD_PLAY_LATELY.equals(action)
      || ACTION_BYD_PLAY_DOWNLOAD.equals(action)
      || ACTION_BYD_RECOMMEND.equals(action)
      || ACTION_BYD_JUMP_TO.equals(action)
      || ACTION_OPEN_FAVORITE_MUSIC.equals(action)
      || ACTION_PLAY_ALL_MUSIC.equals(action)
      || ACTION_CAR_ACTIONS.equals(action)
      || ACTION_RANDOM_PLAY.equals(action)) {
      dispatch(context, TYPE_CONTINUE_PLAY, null, null, null);
      return;
    }
    if (ACTION_SEARCH_MUSIC.equals(action)
      || ACTION_PLAY_MUSIC.equals(action)
      || ACTION_SEARCH_AND_PLAY_BY_SONGLISTID.equals(action)
      || ACTION_PLAY_MUSIC_INDEX.equals(action)
      || ACTION_PLAY_MUSIC_BY_TYPE.equals(action)
      || ACTION_PLAY_ALBUM.equals(action)) {
      String query = extractQuery(extras);
      if (query == null || query.isEmpty()) {
        dispatchKeywordFallback(context, extractSinger(extras));
      } else {
        dispatch(context, TYPE_SEARCH_PLAY, query, extractSinger(extras), null);
      }
      return;
    }
    if (ACTION_JUMP.equals(action) || ACTION_PAGE_OPERATION.equals(action)) {
      dispatch(context, TYPE_OPEN_APP, null, null, null);
      return;
    }
    if (ACTION_MEDIA_BUTTON.equals(action)) {
      String cmd = intent.getStringExtra("EXTRA");
      if (cmd != null && !cmd.trim().isEmpty()) {
        dispatch(context, TYPE_PLAYER, null, null, cmd.trim());
      }
    }
  }
}
