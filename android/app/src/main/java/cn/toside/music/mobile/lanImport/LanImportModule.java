package cn.toside.music.mobile.lanImport;

import android.util.Log;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;
import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Enumeration;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class LanImportModule extends ReactContextBaseJavaModule {
  private static final String TAG = "LanImport";
  private static final String EVENT_NAME = "lan-import";
  private static final int PORT = 8765;
  private static final int MAX_SCRIPT_SIZE = 2 * 1024 * 1024;
  private static final String INDEX_HTML =
    "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>导入自定义源</title><style>body{font-family:sans-serif;padding:24px;max-width:520px;margin:auto;color:#222}h3{font-size:18px}input{width:100%;padding:10px;font-size:16px;box-sizing:border-box}button{margin-top:16px;padding:12px 22px;font-size:16px;background:#07c160;color:#fff;border:none;border-radius:6px}</style></head><body><h3>导入自定义源（.js）</h3><p>选择手机本地的 .js 自定义源文件，上传后将自动添加到车机应用。</p><form method=\"post\" action=\"/upload\" enctype=\"multipart/form-data\"><input type=\"file\" name=\"file\" accept=\".js,text/javascript\" required><p><button type=\"submit\">上传到车机</button></p></form></body></html>";
  private static final String SUCCESS_HTML =
    "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>导入成功</title><style>body{font-family:sans-serif;padding:24px;max-width:520px;margin:auto;text-align:center;color:#222}a{font-size:15px}</style></head><body><h3>导入成功，请返回车机查看</h3><p><a href=\"/\">继续上传其他源</a></p></body></html>";
  private static final String FAIL_HTML =
    "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>导入失败</title><style>body{font-family:sans-serif;padding:24px;max-width:520px;margin:auto;text-align:center;color:#222}</style></head><body><h3>未识别到有效的 .js 源文件</h3><p><a href=\"/\">返回重试</a></p></body></html>";

  private final ReactApplicationContext reactContext;
  private ServerSocket serverSocket;
  private Thread serverThread;

  public LanImportModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
  }

  @Override
  public String getName() {
    return "LanImportModule";
  }

  @ReactMethod
  public void addListener(String eventName) {
  }

  @ReactMethod
  public void removeListeners(Integer count) {
  }

  private String getLanIp() {
    try {
      Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
      while (interfaces != null && interfaces.hasMoreElements()) {
        NetworkInterface nif = interfaces.nextElement();
        if (nif.isUp() && !nif.isLoopback()) {
          Enumeration<InetAddress> addresses = nif.getInetAddresses();
          while (addresses.hasMoreElements()) {
            InetAddress addr = addresses.nextElement();
            if (!addr.isLoopbackAddress() && addr instanceof Inet4Address) {
              return addr.getHostAddress();
            }
          }
        }
      }
      return "127.0.0.1";
    } catch (Exception e) {
      Log.e(TAG, "get ip error: " + e.getMessage());
      return "127.0.0.1";
    }
  }

  @ReactMethod
  public synchronized void startServer(Promise promise) {
    if (this.serverSocket != null) {
      promise.resolve("http://" + getLanIp() + ":" + PORT + "/");
      return;
    }
    try {
      this.serverSocket = new ServerSocket(PORT);
      String url = "http://" + getLanIp() + ":" + PORT + "/";
      this.serverThread = new Thread(() -> {
        while (!Thread.currentThread().isInterrupted()) {
          try {
            handle(this.serverSocket.accept());
          } catch (Exception e) {
            return;
          }
        }
      }, "LanImportServer");
      this.serverThread.start();
      Log.d(TAG, "server started: " + url);
      promise.resolve(url);
    } catch (Exception e) {
      this.serverSocket = null;
      promise.reject("ERR_SERVER", e.getMessage());
    }
  }

  @ReactMethod
  public synchronized void stopServer() {
    try {
      if (this.serverThread != null) {
        this.serverThread.interrupt();
      }
      if (this.serverSocket != null) {
        this.serverSocket.close();
      }
    } catch (Exception ignored) {
    }
    this.serverSocket = null;
    this.serverThread = null;
  }

  private void handle(Socket socket) {
    try (Socket s = socket;
         BufferedInputStream in = new BufferedInputStream(s.getInputStream());
         OutputStream out = s.getOutputStream()) {
      String requestLine = readLine(in);
      if (requestLine == null) return;
      String[] parts = requestLine.split(" ");
      if (parts.length < 2) return;
      String method = parts[0];
      String path = parts[1];
      String contentType = "";
      int contentLength = 0;
      while (true) {
        String line = readLine(in);
        if (line == null || line.isEmpty()) break;
        String[] kv = line.split(":", 2);
        if (kv.length == 2) {
          String key = kv[0].trim().toLowerCase();
          if ("content-length".equals(key)) {
            try {
              contentLength = Integer.parseInt(kv[1].trim());
            } catch (NumberFormatException ignored) {
            }
          } else if ("content-type".equals(key)) {
            contentType = kv[1].trim();
          }
        }
      }
      byte[] body = contentLength > 0 ? readBody(in, Math.min(contentLength, MAX_SCRIPT_SIZE + 65536)) : new byte[0];
      if ("GET".equals(method) && ("/".equals(path) || "/index.html".equals(path))) {
        writeHtml(out, INDEX_HTML, 200);
      } else if ("POST".equals(method) && "/upload".equals(path)) {
        String[] parsed = parseJs(body, contentType);
        if (parsed != null) {
          WritableMap params = Arguments.createMap();
          params.putString("name", parsed[0]);
          params.putString("script", parsed[1]);
          this.reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
            .emit(EVENT_NAME, params);
          writeHtml(out, SUCCESS_HTML, 200);
        } else {
          writeHtml(out, FAIL_HTML, 200);
        }
      } else {
        writeHtml(out, "Not Found", 404);
      }
    } catch (Exception e) {
      Log.e(TAG, "handle error: " + e.getMessage());
    }
  }

  private String[] parseJs(byte[] body, String contentType) {
    if (body == null || body.length == 0 || contentType == null) return null;
    String boundary = null;
    for (String part : contentType.split(";")) {
      String trimmed = part.trim();
      if (trimmed.startsWith("boundary=")) {
        boundary = trimmed.substring(9).replace("\"", "");
      }
    }
    if (boundary == null) return null;
    String[] sections = new String(body, StandardCharsets.UTF_8).split(Pattern.quote("--" + boundary));
    Pattern filePattern = Pattern.compile("filename=\"([^\"]*)\"");
    for (String section : sections) {
      int sep = section.indexOf("\r\n\r\n");
      if (sep >= 0) {
        Matcher matcher = filePattern.matcher(section.substring(0, sep));
        if (matcher.find()) {
          String filename = matcher.group(1);
          if (filename != null && filename.toLowerCase().endsWith(".js")) {
            String script = section.substring(sep + 4);
            if (script.endsWith("\r\n")) {
              script = script.substring(0, script.length() - 2);
            }
            if (script.length() <= MAX_SCRIPT_SIZE) {
              return new String[]{filename, script};
            }
          }
        }
      }
    }
    return null;
  }

  private byte[] readBody(BufferedInputStream in, int length) throws IOException {
    byte[] buf = new byte[length];
    int offset = 0;
    while (offset < length) {
      int read = in.read(buf, offset, length - offset);
      if (read == -1) break;
      offset += read;
    }
    if (offset >= length) return buf;
    byte[] trimmed = new byte[offset];
    System.arraycopy(buf, 0, trimmed, 0, offset);
    return trimmed;
  }

  private String readLine(BufferedInputStream in) throws IOException {
    StringBuilder sb = new StringBuilder();
    int b;
    while (true) {
      b = in.read();
      if (b == -1 || b == '\n') break;
      if (b != '\r') sb.append((char) b);
    }
    if (sb.length() == 0 && b == -1) return null;
    return sb.toString();
  }

  private void writeHtml(OutputStream out, String html, int code) throws IOException {
    byte[] bytes = html.getBytes(StandardCharsets.UTF_8);
    String header = "HTTP/1.1 " + code + (code == 200 ? " OK" : " Not Found") +
      "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + bytes.length +
      "\r\nConnection: close\r\n\r\n";
    out.write(header.getBytes(StandardCharsets.UTF_8));
    out.write(bytes);
    out.flush();
  }
}
