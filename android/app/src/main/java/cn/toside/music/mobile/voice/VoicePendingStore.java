package cn.toside.music.mobile.voice;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;

public final class VoicePendingStore {
  private static final String PREF_NAME = "voice_pending";
  private static final String KEY = "command";
  private static final String KEY_TS = "command_ts";
  private static final long PENDING_TTL_MS = 60_000L;
  private static String sPending;
  private static long sPendingTs;

  private VoicePendingStore() {
  }

  private static SharedPreferences prefs(Context context) {
    return context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
  }

  public static synchronized void clear(Context context) {
    sPending = null;
    sPendingTs = 0L;
    prefs(context).edit().remove(KEY).remove(KEY_TS).apply();
  }

  public static synchronized String consume(Context context) {
    String cmd = sPending;
    long ts = sPendingTs;
    if (cmd == null) {
      SharedPreferences sp = prefs(context);
      cmd = sp.getString(KEY, null);
      ts = sp.getLong(KEY_TS, 0L);
    }
    sPending = null;
    sPendingTs = 0L;
    if (cmd != null) {
      prefs(context).edit().remove(KEY).remove(KEY_TS).apply();
      if (ts > 0L && (System.currentTimeMillis() - ts) > PENDING_TTL_MS) {
        return null;
      }
    }
    return cmd;
  }

  public static synchronized void save(Context context, String type, String keyword, String artist, String playerAction) {
    try {
      JSONObject json = new JSONObject();
      json.put("type", type);
      if (keyword != null) json.put("keyword", keyword);
      if (artist != null) json.put("artist", artist);
      if (playerAction != null) json.put("playerAction", playerAction);
      String serialized = json.toString();
      long now = System.currentTimeMillis();
      sPending = serialized;
      sPendingTs = now;
      prefs(context).edit().putString(KEY, serialized).putLong(KEY_TS, now).apply();
    } catch (Exception ignored) {
    }
  }
}
