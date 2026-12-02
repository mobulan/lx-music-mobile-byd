package cn.toside.music.mobile.userApi;

import android.os.Bundle;
import android.os.Handler;
import android.os.Message;
import android.util.Log;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableMap;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

public class UserApiModule extends ReactContextBaseJavaModule {
  private static class Entry {
    UtilsEvent event;
    JavaScriptThread thread;
  }

  private final Map<String, Entry> entries = new HashMap<>();
  private final ReactApplicationContext reactContext;
  private int listenerCount = 0;

  UserApiModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
  }

  @Override
  public String getName() {
    return "UserApiModule";
  }

  private Entry getOrCreateEntry(String apiId) {
    Entry entry = this.entries.get(apiId);
    if (entry != null) return entry;
    Entry created = new Entry();
    created.event = new UtilsEvent(this.reactContext);
    this.entries.put(apiId, created);
    return created;
  }

  private void startScript(String apiId, ReadableMap data) {
    final Entry entry = getOrCreateEntry(apiId);
    if (entry.thread != null) {
      destroyApi(apiId);
    }
    Bundle info = Arguments.toBundle(data);
    JavaScriptThread thread = new JavaScriptThread(this.reactContext, info, apiId);
    entry.thread = thread;
    thread.prepareHandler(new JsHandler(this.reactContext.getMainLooper(), entry.event, apiId));
    thread.getHandler().sendEmptyMessage(HandlerWhat.INIT);
    thread.setUncaughtExceptionHandler((t, ex) -> {
      JavaScriptThread currentThread = entry.thread;
      Handler jsHandler = currentThread != null ? currentThread.getHandler() : null;
      if (jsHandler == null) return;
      Message message = jsHandler.obtainMessage();
      message.what = HandlerWhat.LOG;
      message.obj = new Object[]{"error", "Uncaught exception in JavaScriptThread: " + ex.getMessage()};
      jsHandler.sendMessage(message);
      Log.e("JavaScriptThread", "Uncaught exception: " + ex.getMessage());
    });
    Log.d("UserApi", "loadScript apiId=" + apiId + " thread=" + Thread.currentThread().getId());
  }

  @ReactMethod
  public void addListener(String eventName) {
    this.listenerCount += 1;
  }

  @ReactMethod
  public void removeListeners(Integer count) {
    this.listenerCount -= count;
    if (this.listenerCount < 0) {
      this.listenerCount = 0;
    }
  }

  @ReactMethod
  public void loadScript(ReadableMap data) {
    startScript("default", data);
  }

  @ReactMethod
  public void loadScriptTo(String apiId, ReadableMap data) {
    if (apiId == null || apiId.isEmpty()) apiId = "default";
    startScript(apiId, data);
  }

  @ReactMethod
  public boolean sendAction(String action, String info) {
    return sendActionTo("default", action, info);
  }

  @ReactMethod
  public boolean sendActionTo(String apiId, String action, String info) {
    if (apiId == null) apiId = "default";
    Entry entry = this.entries.get(apiId);
    if (entry == null || entry.thread == null) return false;
    Handler jsHandler = entry.thread.getHandler();
    if (jsHandler == null) return false;
    Message message = jsHandler.obtainMessage();
    message.what = HandlerWhat.ACTION;
    message.obj = new Object[]{action, info};
    jsHandler.sendMessage(message);
    return true;
  }

  @ReactMethod
  public void destroy() {
    destroyApi("default");
  }

  @ReactMethod
  public void destroyApi(String apiId) {
    if (apiId == null) apiId = "default";
    Entry entry = this.entries.get(apiId);
    if (entry == null || entry.thread == null) return;
    Handler jsHandler = entry.thread.getHandler();
    if (jsHandler != null) {
      jsHandler.sendEmptyMessage(HandlerWhat.DESTROY);
    }
    entry.thread.stopThread();
    entry.thread = null;
  }

  @ReactMethod
  public void destroyAll() {
    for (String apiId : new ArrayList<>(this.entries.keySet())) {
      destroyApi(apiId);
    }
    this.entries.clear();
  }
}
