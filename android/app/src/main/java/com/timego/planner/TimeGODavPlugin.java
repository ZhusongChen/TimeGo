package com.timego.planner;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

@CapacitorPlugin(name = "TimeGODav")
public class TimeGODavPlugin extends Plugin {
    private static final int MAX_SIZE = 16 * 1024 * 1024;
    private static final String ROOT = "https://dav.jianguoyun.com/dav/TimeGO/";
    private final OkHttpClient client = new OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .callTimeout(30, TimeUnit.SECONDS)
        .build();

    @PluginMethod
    public void request(PluginCall call) {
        String method = call.getString("method", "");
        String name = call.getString("name", "");
        String authorization = call.getString("authorization", "");
        byte[] payload = call.getString("body", "").getBytes(StandardCharsets.UTF_8);
        boolean fileMethod = method.equals("GET") || method.equals("PUT");
        boolean validTarget = fileMethod ? name.matches("device-[a-f0-9]{32}\\.json") : name.isEmpty() && (method.equals("MKCOL") || method.equals("PROPFIND"));
        if (!validTarget || !authorization.matches("Basic [A-Za-z0-9+/=]{1,4096}") || payload.length > MAX_SIZE) {
            call.reject("同步请求参数无效。");
            return;
        }

        Request.Builder request = new Request.Builder().url(ROOT + name).header("Authorization", authorization);
        if (method.equals("PROPFIND")) request.header("Depth", "1");
        MediaType type = MediaType.get(method.equals("PROPFIND") ? "application/xml; charset=utf-8" : "application/json; charset=utf-8");
        RequestBody body = payload.length > 0 ? RequestBody.create(payload, type) : null;
        if (method.equals("PUT") && body == null) {
            call.reject("同步文件不能为空。");
            return;
        }

        client.newCall(request.method(method, body).build()).enqueue(new Callback() {
            @Override
            public void onFailure(Call request, IOException error) {
                call.reject("无法连接坚果云，请检查网络后重试。");
            }

            @Override
            public void onResponse(Call request, Response response) {
                try (response; InputStream stream = response.body().byteStream()) {
                    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                    byte[] chunk = new byte[8192];
                    int length;
                    while ((length = stream.read(chunk)) != -1) {
                        if (buffer.size() + length > MAX_SIZE) {
                            call.reject("同步文件超过读取大小限制。");
                            return;
                        }
                        buffer.write(chunk, 0, length);
                    }
                    JSObject result = new JSObject();
                    result.put("status", response.code());
                    result.put("body", new String(buffer.toByteArray(), StandardCharsets.UTF_8));
                    result.put("etag", response.header("ETag", ""));
                    call.resolve(result);
                } catch (IOException error) {
                    call.reject("无法读取坚果云同步文件。");
                }
            }
        });
    }
}
