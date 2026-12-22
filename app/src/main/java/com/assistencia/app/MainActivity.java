package com.assistencia.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.ServiceWorkerClientCompat;
import androidx.webkit.ServiceWorkerControllerCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import org.json.JSONArray;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends AppCompatActivity {

    private static final String TAG = "LojasCloudAPK";
    private static final String PREFS_NAME = "lc_android_updater";
    private static final String KEY_GITHUB_REPO = "github_repo";
    private static final String KEY_GITHUB_BRANCH = "github_branch";
    private static final String KEY_GITHUB_TOKEN = "github_token";
    private static final String KEY_API_URL = "api_url";

    private WebView webView;
    private ValueCallback<Uri[]> mUploadMessage;
    private String mCameraPhotoPath;
    private static final int INPUT_FILE_REQUEST_CODE = 1;
    private static final int PERMISSION_REQUEST_CODE = 1001;
    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private final Object btLock = new Object();
    private BluetoothSocket btSocket = null;
    private OutputStream btOutputStream = null;
    private String btConnectedName = null;
    private String btConnectedAddress = null;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            android.view.WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        getWindow().setStatusBarColor(Color.WHITE);
        getWindow().setNavigationBarColor(Color.WHITE);

        setContentView(R.layout.activity_main);

        View rootContainer = findViewById(R.id.main_root);
        if (rootContainer != null) {
            WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(getWindow(), rootContainer);
            if (insetsController != null) {
                insetsController.setAppearanceLightStatusBars(true);
                insetsController.setAppearanceLightNavigationBars(true);
            }
            ViewCompat.setOnApplyWindowInsetsListener(rootContainer, (v, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout()
                    | WindowInsetsCompat.Type.ime()
                );
                v.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(rootContainer);
        }

        webView = findViewById(R.id.webview);
        WebSettings settings = webView.getSettings();

        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setDatabaseEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);

        long apkInstallTime = getCurrentApkInstallTime();
        long savedInstallTime = getUpdaterPrefs().getLong("apk_install_time", 0L);
        if (apkInstallTime != 0L && apkInstallTime != savedInstallTime) {
            getUpdaterPrefs().edit().putLong("apk_install_time", apkInstallTime).apply();
            // Novo APK instalado (ex: via VS Code): limpa cache HTTP antigo e descarta OTA de instalação anterior
            webView.clearCache(true);
            if (hasLocalWebUpdate()) {
                long updateApkTime = readLocalUpdateApkInstallTime();
                if (updateApkTime != apkInstallTime) {
                    deleteRecursive(getWebUpdateDir());
                }
            }
        }

        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        // Intercepta também requisições de Service Workers antigos para que nunca sirvam layout antigo
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE)) {
                ServiceWorkerControllerCompat swController = ServiceWorkerControllerCompat.getInstance();
                if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_CACHE_MODE)) {
                    swController.getServiceWorkerWebSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
                }
                if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)) {
                    swController.setServiceWorkerClient(new ServiceWorkerClientCompat() {
                        @Nullable
                        @Override
                        public WebResourceResponse shouldInterceptRequest(@NonNull WebResourceRequest request) {
                            return interceptLocalRequest(request);
                        }
                    });
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "ServiceWorkerControllerCompat indisponível", t);
        }

        // Ponte JavaScript para o App Nativo
        webView.addJavascriptInterface(new WebAppInterface(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String urlStr = uri.toString();
                if (urlStr.contains("placa=1") || urlStr.contains("/placa/") || urlStr.contains("/cartao/")) {
                    openUrlInExternalBrowser(uri);
                    return true;
                }
                String host = uri.getHost();
                String baseHost = getEffectiveBaseUri().getHost();
                if (host != null && baseHost != null && !host.equalsIgnoreCase(baseHost)) {
                    // Links externos (WhatsApp, Mercado Pago, etc.) abrem fora se forem esquemas externos
                    String scheme = uri.getScheme();
                    if (scheme != null && !scheme.equals("http") && !scheme.equals("https")) {
                        openUrlInExternalBrowser(uri);
                        return true;
                    }
                }
                return false;
            }

            @Nullable
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse localResp = interceptLocalRequest(request);
                if (localResp != null) {
                    return localResp;
                }
                return super.shouldInterceptRequest(view, request);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView.HitTestResult hit = view.getHitTestResult();
                String hitUrl = hit != null ? hit.getExtra() : null;
                if (hitUrl != null && !hitUrl.trim().isEmpty()) {
                    openUrlInExternalBrowser(Uri.parse(hitUrl.trim()));
                    return false;
                }
                WebView tempWebView = new WebView(view.getContext());
                tempWebView.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView wv, WebResourceRequest req) {
                        Uri targetUri = req.getUrl();
                        String scheme = targetUri.getScheme();
                        if (scheme != null && (scheme.equals("http") || scheme.equals("https") || scheme.equals("whatsapp") || scheme.equals("tel") || scheme.equals("mailto"))) {
                            openUrlInExternalBrowser(targetUri);
                        }
                        wv.destroy();
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(tempWebView);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (mUploadMessage != null) mUploadMessage.onReceiveValue(null);
                mUploadMessage = filePathCallback;

                Intent takePictureIntent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                if (takePictureIntent.resolveActivity(getPackageManager()) != null) {
                    File photoFile = null;
                    try {
                        photoFile = createImageFile();
                    } catch (IOException ex) {
                        Log.e("CAMERA", "Erro", ex);
                    }

                    if (photoFile != null) {
                        mCameraPhotoPath = "file:" + photoFile.getAbsolutePath();
                        Uri photoURI = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".provider", photoFile);
                        takePictureIntent.putExtra(MediaStore.EXTRA_OUTPUT, photoURI);
                    } else {
                        takePictureIntent = null;
                    }
                }

                Intent contentSelectionIntent = new Intent(Intent.ACTION_GET_CONTENT);
                contentSelectionIntent.addCategory(Intent.CATEGORY_OPENABLE);
                contentSelectionIntent.setType("image/*");

                Intent chooserIntent = new Intent(Intent.ACTION_CHOOSER);
                chooserIntent.putExtra(Intent.EXTRA_INTENT, contentSelectionIntent);
                if (takePictureIntent != null) chooserIntent.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{takePictureIntent});

                startActivityForResult(chooserIntent, INPUT_FILE_REQUEST_CODE);
                return true;
            }
        });

        // Carrega a URL base configurada (os arquivos estáticos são interceptados de web-update/ quando houver atualização do GitHub)
        webView.loadUrl(getEffectiveBaseUrl());
        checkAndRequestPermissions();
    }

    private SharedPreferences getUpdaterPrefs() {
        return getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
    }

    private String normalizeGithubRepo(String raw) {
        if (raw == null) return "";
        String r = raw.trim()
            .replaceAll("(?i)^(?:https?://)?(?:www\\.)?github\\.com/", "")
            .replaceAll("(?i)\\.git$", "")
            .replaceAll("/+$", "");
        String[] parts = r.split("/");
        if (parts.length >= 2) {
            return parts[0] + "/" + parts[1];
        }
        return r;
    }

    private String normalizeBranch(String raw) {
        if (raw == null || raw.trim().isEmpty()) return "desktop-dist";
        return raw.trim().replaceAll("^/+|/+$", "");
    }

    private String getEffectiveRepo() {
        String saved = getUpdaterPrefs().getString(KEY_GITHUB_REPO, "");
        if (saved != null && !saved.trim().isEmpty()) return normalizeGithubRepo(saved);
        return normalizeGithubRepo(BuildConfig.LC_GITHUB_REPO);
    }

    private String getEffectiveBranch() {
        String saved = getUpdaterPrefs().getString(KEY_GITHUB_BRANCH, "");
        if (saved != null && !saved.trim().isEmpty()) return normalizeBranch(saved);
        return normalizeBranch(BuildConfig.LC_GITHUB_BRANCH);
    }

    private String getEffectiveToken() {
        String saved = getUpdaterPrefs().getString(KEY_GITHUB_TOKEN, "");
        if (saved != null && !saved.trim().isEmpty()) return saved.trim();
        return BuildConfig.LC_GITHUB_TOKEN != null ? BuildConfig.LC_GITHUB_TOKEN.trim() : "";
    }

    private String getEffectiveBaseUrl() {
        String saved = getUpdaterPrefs().getString(KEY_API_URL, "");
        String raw = (saved != null && !saved.trim().isEmpty()) ? saved.trim() : BuildConfig.LC_UPDATE_URL;
        if (raw == null || raw.trim().isEmpty()) {
            return "https://appassets.androidplatform.net/";
        }
        String u = raw.trim();
        if (!u.matches("(?i)^https?://.*")) {
            u = "https://" + u;
        }
        if (!u.endsWith("/")) {
            u = u + "/";
        }
        return u;
    }

    private Uri getEffectiveBaseUri() {
        return Uri.parse(getEffectiveBaseUrl());
    }

    private File getWebUpdateDir() {
        return new File(getFilesDir(), "web-update");
    }

    private boolean hasLocalWebUpdate() {
        File dir = getWebUpdateDir();
        return new File(dir, "index.html").exists();
    }

    private Map<String, String> noCacheHeaders() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
        headers.put("Pragma", "no-cache");
        headers.put("Expires", "0");
        headers.put("Access-Control-Allow-Origin", "*");
        return headers;
    }

    private String guessMimeType(String fileName) {
        String lower = fileName.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".json") || lower.endsWith(".webmanifest")) return "application/json";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".wasm")) return "application/wasm";
        return "application/octet-stream";
    }

    private long getCurrentApkInstallTime() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime;
        } catch (Exception e) {
            return 0L;
        }
    }

    private long readLocalUpdateApkInstallTime() {
        File metaFile = new File(getWebUpdateDir(), "_update.json");
        if (!metaFile.exists()) return 0L;
        try (FileInputStream fis = new FileInputStream(metaFile);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[1024];
            int r;
            while ((r = fis.read(buf)) != -1) baos.write(buf, 0, r);
            JSONObject obj = new JSONObject(new String(baos.toByteArray(), StandardCharsets.UTF_8));
            return obj.optLong("apkInstallTime", 0L);
        } catch (Exception e) {
            return 0L;
        }
    }

    private boolean isTextMime(String mime) {
        if (mime == null) return false;
        return mime.startsWith("text/")
            || mime.equals("application/javascript")
            || mime.equals("application/json")
            || mime.equals("image/svg+xml");
    }

    @Nullable
    private WebResourceResponse interceptLocalRequest(WebResourceRequest request) {
        try {
            String method = request.getMethod();
            if (method != null && !method.equalsIgnoreCase("GET") && !method.equalsIgnoreCase("HEAD")) {
                return null;
            }

            Uri reqUri = request.getUrl();
            String reqHost = reqUri.getHost();
            String baseHost = getEffectiveBaseUri().getHost();
            if (reqHost == null || baseHost == null || !reqHost.equalsIgnoreCase(baseHost)) {
                return null;
            }

            String path = reqUri.getPath();
            if (path == null) path = "/";

            // Nunca permite que Service Worker PWA seja instalado dentro do APK (evita cache preso de layout antigo)
            if (path.equals("/sw.js")) {
                String unregisterSw =
                    "self.addEventListener('install', function() { self.skipWaiting(); });\n" +
                    "self.addEventListener('activate', function(e) {\n" +
                    "  e.waitUntil(\n" +
                    "    (self.caches ? caches.keys().then(function(ks){ return Promise.all(ks.map(function(k){ return caches.delete(k); })); }) : Promise.resolve())\n" +
                    "      .then(function(){ return self.registration.unregister(); })\n" +
                    "  );\n" +
                    "});";
                return new WebResourceResponse(
                    "application/javascript",
                    "UTF-8",
                    200,
                    "OK",
                    noCacheHeaders(),
                    new ByteArrayInputStream(unregisterSw.getBytes(StandardCharsets.UTF_8))
                );
            }

            if (!hasLocalWebUpdate()) {
                return null;
            }

            // Rotas /api/* continuam indo direto para o servidor remoto
            if (path.startsWith("/api/")) {
                return null;
            }

            File updateDir = getWebUpdateDir();
            String rel = path.replaceAll("^/+", "");
            if (rel.contains("..")) {
                return null;
            }
            if (rel.isEmpty()) {
                rel = "index.html";
            }

            File target = new File(updateDir, rel);
            if (!target.exists() || target.isDirectory()) {
                if (!rel.contains(".")) {
                    target = new File(updateDir, "index.html");
                } else {
                    return null;
                }
            }

            String canonicalDir = updateDir.getCanonicalPath();
            String canonicalTarget = target.getCanonicalPath();
            if (!canonicalTarget.startsWith(canonicalDir) || !target.exists()) {
                return null;
            }

            String mime = guessMimeType(target.getName());
            return new WebResourceResponse(
                mime,
                isTextMime(mime) ? "UTF-8" : null,
                200,
                "OK",
                noCacheHeaders(),
                new FileInputStream(target)
            );
        } catch (Exception e) {
            Log.e(TAG, "Erro ao servir arquivo local atualizado", e);
            return null;
        }
    }

    private byte[] downloadBytes(String urlStr, String token) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(20000);
        conn.setReadTimeout(60000);
        conn.setUseCaches(false);
        conn.setRequestProperty("Cache-Control", "no-cache, no-store, max-age=0");
        conn.setRequestProperty("Pragma", "no-cache");
        conn.setRequestProperty("User-Agent", "LojasCloud-Android-APK");
        if (token != null && !token.isEmpty()) {
            conn.setRequestProperty("Authorization", "token " + token);
        }
        int status = conn.getResponseCode();
        if (status < 200 || status >= 300) {
            throw new IOException("HTTP " + status);
        }
        try (InputStream in = conn.getInputStream();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int len;
            while ((len = in.read(buf)) != -1) {
                out.write(buf, 0, len);
            }
            return out.toByteArray();
        } finally {
            conn.disconnect();
        }
    }

    private void deleteRecursive(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    private void dispatchUpdateResultToWeb(JSONObject payload) {
        final String json = payload.toString();
        runOnUiThread(() -> {
            if (webView == null) return;
            try {
                boolean ok = payload.optBoolean("ok", false);
                if (ok) {
                    webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
                    webView.clearCache(true);
                }
                String js =
                    "(function(){" +
                    "var res=" + json + ";" +
                    "var finish=function(){" +
                    "  if(typeof window.__onAndroidUpdateResult==='function'){window.__onAndroidUpdateResult(res);}" +
                    "  else if(res.ok){window.location.reload();}" +
                    "};" +
                    "if(res.ok){" +
                    "  var jobs=[];" +
                    "  if('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations){" +
                    "    jobs.push(navigator.serviceWorker.getRegistrations().then(function(rs){return Promise.all(rs.map(function(r){return r.unregister();}));}).catch(function(){}));" +
                    "  }" +
                    "  if(window.caches && caches.keys){" +
                    "    jobs.push(caches.keys().then(function(ks){return Promise.all(ks.map(function(k){return caches.delete(k);}));}).catch(function(){}));" +
                    "  }" +
                    "  Promise.all(jobs).then(finish, finish);" +
                    "}else{finish();}" +
                    "})();";
                webView.evaluateJavascript(js, null);
            } catch (Exception e) {
                Log.e(TAG, "Erro ao notificar WebView sobre atualização", e);
            }
        });
    }

    private void dispatchUpdateCheckToWeb(JSONObject payload) {
        final String json = payload.toString();
        runOnUiThread(() -> {
            if (webView == null) return;
            try {
                String js = "(function(){ if(typeof window.__onAndroidUpdateCheck==='function'){ window.__onAndroidUpdateCheck(" + json + "); } })();";
                webView.evaluateJavascript(js, null);
            } catch (Exception e) {
                Log.e(TAG, "Erro ao notificar WebView sobre verificação de versão", e);
            }
        });
    }

    private String sha256Hex(byte[] data) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(data);
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.US, "%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return String.valueOf(data != null ? data.length : 0);
        }
    }

    private void openUrlInExternalBrowser(Uri uri) {
        if (uri == null) return;
        try {
            Intent browserIntent = new Intent(Intent.ACTION_VIEW, uri);
            browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(browserIntent);
        } catch (Exception e) {
            Toast.makeText(MainActivity.this, "Não foi possível abrir o navegador.", Toast.LENGTH_SHORT).show();
        }
    }

    public class WebAppInterface {
        @JavascriptInterface
        public void openExternalBrowser(String url) {
            runOnUiThread(() -> {
                if (url == null || url.trim().isEmpty()) return;
                openUrlInExternalBrowser(Uri.parse(url.trim()));
            });
        }

        @JavascriptInterface
        public void shareFile(String base64Data, String fileName, String mimeType) {
            runOnUiThread(() -> saveAndShare(base64Data, fileName, mimeType));
        }

        @JavascriptInterface
        public void downloadPdf(String base64Data) {
            runOnUiThread(() -> saveAndShare(base64Data, "Recibo_" + System.currentTimeMillis() + ".pdf", "application/pdf"));
        }

        @JavascriptInterface
        public String getUpdateConfig() {
            try {
                JSONObject obj = new JSONObject();
                obj.put("isAndroid", true);
                obj.put("githubRepo", getEffectiveRepo());
                obj.put("githubBranch", getEffectiveBranch());
                obj.put("hasToken", !getEffectiveToken().isEmpty());
                obj.put("apiUrl", getEffectiveBaseUrl());
                obj.put("hasLocalUpdate", hasLocalWebUpdate());
                File metaFile = new File(getWebUpdateDir(), "_update.json");
                if (metaFile.exists()) {
                    try (FileInputStream fis = new FileInputStream(metaFile);
                         ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                        byte[] buf = new byte[2048];
                        int r;
                        while ((r = fis.read(buf)) != -1) {
                            baos.write(buf, 0, r);
                        }
                        obj.put("lastUpdate", new JSONObject(new String(baos.toByteArray(), StandardCharsets.UTF_8)));
                    } catch (Exception ignored) {}
                }
                return obj.toString();
            } catch (Exception e) {
                return "{\"isAndroid\":true}";
            }
        }

        @JavascriptInterface
        public void setUpdateConfig(String repo, String branch, String token, String apiUrl) {
            SharedPreferences.Editor ed = getUpdaterPrefs().edit();
            if (repo != null) ed.putString(KEY_GITHUB_REPO, normalizeGithubRepo(repo));
            if (branch != null) ed.putString(KEY_GITHUB_BRANCH, normalizeBranch(branch));
            if (token != null) {
                if ("__CLEAR__".equals(token)) {
                    ed.remove(KEY_GITHUB_TOKEN);
                } else if (!token.trim().isEmpty()) {
                    ed.putString(KEY_GITHUB_TOKEN, token.trim());
                }
            }
            if (apiUrl != null) {
                ed.putString(KEY_API_URL, apiUrl.trim());
            }
            ed.apply();
        }

        @JavascriptInterface
        public void reloadApp() {
            runOnUiThread(() -> {
                if (webView == null) return;
                if (hasLocalWebUpdate()) {
                    webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
                }
                webView.clearCache(true);
                webView.clearHistory();
                webView.loadUrl(getEffectiveBaseUrl());
            });
        }

        @JavascriptInterface
        public void clearLocalUpdateAndReload() {
            updateExecutor.execute(() -> {
                deleteRecursive(getWebUpdateDir());
                runOnUiThread(() -> {
                    if (webView == null) return;
                    webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
                    webView.clearCache(true);
                    webView.clearHistory();
                    String js =
                        "(function(){" +
                        "var jobs=[];" +
                        "if('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations){" +
                        "  jobs.push(navigator.serviceWorker.getRegistrations().then(function(rs){return Promise.all(rs.map(function(r){return r.unregister();}));}).catch(function(){}));" +
                        "}" +
                        "if(window.caches && caches.keys){" +
                        "  jobs.push(caches.keys().then(function(ks){return Promise.all(ks.map(function(k){return caches.delete(k);}));}).catch(function(){}));" +
                        "}" +
                        "Promise.all(jobs).then(function(){ window.location.replace('" + getEffectiveBaseUrl() + "'); }, function(){ window.location.reload(); });" +
                        "})();";
                    webView.evaluateJavascript(js, null);
                });
            });
        }

        @JavascriptInterface
        public void forceUpdateFromGithub(String repoInput, String branchInput, String tokenInput) {
            updateExecutor.execute(() -> {
                JSONObject result = new JSONObject();
                try {
                    String repo = (repoInput != null && !repoInput.trim().isEmpty())
                        ? normalizeGithubRepo(repoInput)
                        : getEffectiveRepo();
                    String branch = (branchInput != null && !branchInput.trim().isEmpty())
                        ? normalizeBranch(branchInput)
                        : getEffectiveBranch();
                    String token = (tokenInput != null && !tokenInput.trim().isEmpty())
                        ? tokenInput.trim()
                        : getEffectiveToken();

                    if (repo.isEmpty() || !repo.contains("/")) {
                        result.put("ok", false);
                        result.put("needsConfig", true);
                        result.put("error", "Repositório GitHub não configurado. Informe no formato usuario/repositorio.");
                        dispatchUpdateResultToWeb(result);
                        return;
                    }

                    // Salva repositório e branch para os próximos cliques em Forçar Atualização
                    SharedPreferences.Editor ed = getUpdaterPrefs().edit();
                    ed.putString(KEY_GITHUB_REPO, repo);
                    ed.putString(KEY_GITHUB_BRANCH, branch);
                    if (tokenInput != null && !tokenInput.trim().isEmpty()) {
                        ed.putString(KEY_GITHUB_TOKEN, tokenInput.trim());
                    }
                    ed.apply();

                    String rawBase = "https://raw.githubusercontent.com/" + repo + "/" + branch;
                    String swText;
                    try {
                        byte[] swBytes = downloadBytes(rawBase + "/sw.js?t=" + System.currentTimeMillis(), token);
                        swText = new String(swBytes, StandardCharsets.UTF_8);
                    } catch (IOException swErr) {
                        result.put("ok", false);
                        result.put("error", "Não foi possível baixar sw.js da branch '" + branch + "' em '" + repo + "' (" + swErr.getMessage() + "). Verifique se a Action do GitHub já publicou os arquivos nessa branch.");
                        dispatchUpdateResultToWeb(result);
                        return;
                    }

                    if (!swText.contains("precacheAndRoute")) {
                        result.put("ok", false);
                        result.put("error", "O arquivo sw.js encontrado na branch '" + branch + "' não contém a build compilada do sistema. Aponte para a branch de build (ex: desktop-dist).");
                        dispatchUpdateResultToWeb(result);
                        return;
                    }

                    Set<String> files = new LinkedHashSet<>();
                    files.add("index.html");
                    files.add("sw.js");

                    Matcher mUrl = Pattern.compile("url\\s*:\\s*[\"']([^\"']+)[\"']").matcher(swText);
                    while (mUrl.find()) {
                        files.add(mUrl.group(1));
                    }
                    Matcher mImp = Pattern.compile("importScripts\\(\\s*[\"']([^\"']+)[\"']\\s*\\)").matcher(swText);
                    while (mImp.find()) {
                        files.add(mImp.group(1));
                    }

                    // Garante também qualquer JS/CSS referenciado diretamente no index.html
                    try {
                        byte[] idxPreviewBytes = downloadBytes(rawBase + "/index.html?t=" + System.currentTimeMillis(), token);
                        String idxHtml = new String(idxPreviewBytes, StandardCharsets.UTF_8);
                        Matcher mHtmlAsset = Pattern.compile("(?:src|href)\\s*=\\s*[\"'](/[^\"']+|assets/[^\"']+)[\"']").matcher(idxHtml);
                        while (mHtmlAsset.find()) {
                            String assetPath = mHtmlAsset.group(1).replaceAll("^/+", "");
                            if (!assetPath.isEmpty() && !assetPath.startsWith("http") && !assetPath.startsWith("//")) {
                                files.add(assetPath);
                            }
                        }
                    } catch (Exception ignored) {}

                    Set<String> optional = new HashSet<>();
                    files.add("manifest.webmanifest");
                    optional.add("manifest.webmanifest");
                    files.add("icon.svg");
                    optional.add("icon.svg");
                    files.add("version.json");
                    optional.add("version.json");

                    File tmpDir = new File(getFilesDir(), "web-update-tmp");
                    File oldDir = new File(getFilesDir(), "web-update-old");
                    File finalDir = getWebUpdateDir();

                    deleteRecursive(tmpDir);
                    if (!tmpDir.mkdirs()) {
                        throw new IOException("Não foi possível criar pasta temporária de atualização.");
                    }

                    String tmpCanonical = tmpDir.getCanonicalPath();
                    int count = 0;
                    JSONObject remoteVersionMeta = null;

                    for (String rawRel : files) {
                        String rel = rawRel.replaceAll("^\\.?/+", "");
                        if (rel.isEmpty() || rel.contains("..") || rel.matches("^[a-zA-Z]+:.*")) {
                            continue;
                        }
                        File dest = new File(tmpDir, rel);
                        if (!dest.getCanonicalPath().startsWith(tmpCanonical)) {
                            continue;
                        }
                        byte[] data;
                        try {
                            data = downloadBytes(rawBase + "/" + rel + "?t=" + System.currentTimeMillis(), token);
                        } catch (IOException dlErr) {
                            if (optional.contains(rel)) continue;
                            throw new IOException("Falha ao baixar " + rel + " (" + dlErr.getMessage() + ")");
                        }

                        if (data.length == 0) {
                            throw new IOException("Arquivo vazio recebido do GitHub: " + rel);
                        }
                        if (rel.matches("(?i).*\\.(js|mjs|cjs|css)$")) {
                            String head = new String(data, 0, Math.min(data.length, 32), StandardCharsets.UTF_8).toLowerCase(Locale.ROOT);
                            if (head.contains("<!doctype")) {
                                throw new IOException("Resposta inválida ao baixar " + rel);
                            }
                        }
                        if ("version.json".equals(rel)) {
                            try {
                                remoteVersionMeta = new JSONObject(new String(data, StandardCharsets.UTF_8));
                            } catch (Exception ignored) {}
                        }

                        File parent = dest.getParentFile();
                        if (parent != null && !parent.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            parent.mkdirs();
                        }
                        try (FileOutputStream fos = new FileOutputStream(dest)) {
                            fos.write(data);
                        }
                        count++;
                    }

                    if (!new File(tmpDir, "index.html").exists()) {
                        throw new IOException("index.html não foi baixado.");
                    }

                    JSONObject meta = new JSONObject();
                    meta.put("repo", repo);
                    meta.put("branch", branch);
                    meta.put("source", rawBase);
                    meta.put("files", count);
                    meta.put("apkInstallTime", getCurrentApkInstallTime());
                    meta.put("swHash", sha256Hex(swText.getBytes(StandardCharsets.UTF_8)));
                    if (remoteVersionMeta != null) {
                        meta.put("remoteVersion", remoteVersionMeta.optString("version", ""));
                        meta.put("remoteBuildId", remoteVersionMeta.optString("buildId", ""));
                        meta.put("remoteBuiltAt", remoteVersionMeta.optString("builtAt", ""));
                    }
                    meta.put("updatedAt", new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).format(new Date()));
                    try (FileOutputStream fos = new FileOutputStream(new File(tmpDir, "_update.json"))) {
                        fos.write(meta.toString().getBytes(StandardCharsets.UTF_8));
                    }

                    deleteRecursive(oldDir);
                    boolean backedUp = false;
                    if (finalDir.exists()) {
                        backedUp = finalDir.renameTo(oldDir);
                        if (!backedUp) {
                            deleteRecursive(finalDir);
                        }
                    }
                    if (!tmpDir.renameTo(finalDir)) {
                        if (backedUp && oldDir.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            oldDir.renameTo(finalDir);
                        }
                        throw new IOException("Falha ao aplicar nova versão na pasta do aplicativo.");
                    }
                    deleteRecursive(oldDir);

                    result.put("ok", true);
                    result.put("files", count);
                    result.put("repo", repo);
                    result.put("branch", branch);
                    if (remoteVersionMeta != null && !remoteVersionMeta.optString("version", "").isEmpty()) {
                        result.put("version", remoteVersionMeta.optString("version", ""));
                    }
                    dispatchUpdateResultToWeb(result);
                } catch (Exception e) {
                    Log.e(TAG, "Erro na atualização OTA Android", e);
                    try {
                        result.put("ok", false);
                        result.put("error", e.getMessage() != null ? e.getMessage() : "Erro desconhecido ao atualizar");
                    } catch (Exception ignored) {}
                    dispatchUpdateResultToWeb(result);
                }
            });
        }

        @JavascriptInterface
        public void checkGithubUpdate(String repoInput, String branchInput, String tokenInput, String currentVersion, String currentBuildId) {
            updateExecutor.execute(() -> {
                JSONObject result = new JSONObject();
                try {
                    String repo = (repoInput != null && !repoInput.trim().isEmpty())
                        ? normalizeGithubRepo(repoInput)
                        : getEffectiveRepo();
                    String branch = (branchInput != null && !branchInput.trim().isEmpty())
                        ? normalizeBranch(branchInput)
                        : getEffectiveBranch();
                    String token = (tokenInput != null && !tokenInput.trim().isEmpty())
                        ? tokenInput.trim()
                        : getEffectiveToken();

                    if (repo.isEmpty() || !repo.contains("/")) {
                        result.put("ok", false);
                        result.put("hasUpdate", false);
                        result.put("needsConfig", true);
                        dispatchUpdateCheckToWeb(result);
                        return;
                    }

                    String rawBase = "https://raw.githubusercontent.com/" + repo + "/" + branch;
                    String curVer = currentVersion != null ? currentVersion.trim() : "";
                    String curId = currentBuildId != null ? currentBuildId.trim() : "";

                    try {
                        byte[] verBytes = downloadBytes(rawBase + "/version.json?t=" + System.currentTimeMillis(), token);
                        JSONObject remoteMeta = new JSONObject(new String(verBytes, StandardCharsets.UTF_8));
                        String remoteVersion = remoteMeta.optString("version", "").trim();
                        String remoteBuildId = remoteMeta.optString("buildId", "").trim();
                        String remoteBuiltAt = remoteMeta.optString("builtAt", "").trim();

                        boolean hasUpdate = (!remoteVersion.isEmpty() && !remoteVersion.equals(curVer))
                            || (!remoteBuildId.isEmpty() && !curId.isEmpty() && !remoteBuildId.equals(curId));

                        result.put("ok", true);
                        result.put("hasUpdate", hasUpdate);
                        result.put("remoteVersion", remoteVersion);
                        result.put("remoteBuildId", remoteBuildId);
                        result.put("remoteBuiltAt", remoteBuiltAt);
                        result.put("repo", repo);
                        result.put("branch", branch);
                        dispatchUpdateCheckToWeb(result);
                        return;
                    } catch (Exception ignored) {
                        // Fallback caso a branch ainda não tenha version.json publicado
                    }

                    byte[] swBytes = downloadBytes(rawBase + "/sw.js?t=" + System.currentTimeMillis(), token);
                    String swText = new String(swBytes, StandardCharsets.UTF_8);
                    if (!swText.contains("precacheAndRoute")) {
                        result.put("ok", false);
                        result.put("hasUpdate", false);
                        dispatchUpdateCheckToWeb(result);
                        return;
                    }

                    String remoteSwHash = sha256Hex(swBytes);
                    String localSwHash = "";
                    File localSwFile = new File(getWebUpdateDir(), "sw.js");
                    if (localSwFile.exists()) {
                        try (FileInputStream fis = new FileInputStream(localSwFile);
                             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                            byte[] buf = new byte[4096];
                            int r;
                            while ((r = fis.read(buf)) != -1) baos.write(buf, 0, r);
                            localSwHash = sha256Hex(baos.toByteArray());
                        } catch (Exception ignored) {}
                    }

                    boolean hasUpdate = localSwHash.isEmpty() || !remoteSwHash.equals(localSwHash);
                    result.put("ok", true);
                    result.put("hasUpdate", hasUpdate);
                    result.put("remoteVersion", hasUpdate ? "Nova" : curVer);
                    result.put("repo", repo);
                    result.put("branch", branch);
                    dispatchUpdateCheckToWeb(result);
                } catch (Exception e) {
                    try {
                        result.put("ok", false);
                        result.put("hasUpdate", false);
                        result.put("error", e.getMessage() != null ? e.getMessage() : "Erro ao verificar atualização");
                    } catch (Exception ignored) {}
                    dispatchUpdateCheckToWeb(result);
                }
            });
        }

        @JavascriptInterface
        public boolean isBluetoothPrinterSupported() {
            return getBluetoothAdapterSafe() != null;
        }

        @JavascriptInterface
        public String getPairedBluetoothDevices() {
            JSONObject resp = new JSONObject();
            JSONArray devicesArr = new JSONArray();
            try {
                BluetoothAdapter adapter = getBluetoothAdapterSafe();
                if (adapter == null) {
                    resp.put("ok", false);
                    resp.put("error", "Bluetooth indisponível neste aparelho.");
                    resp.put("devices", devicesArr);
                    return resp.toString();
                }
                if (!hasBluetoothConnectPermission()) {
                    requestBluetoothPermissionsIfNeeded();
                    resp.put("ok", false);
                    resp.put("error", "Permissão de Bluetooth necessária. Aceite a permissão e tente novamente.");
                    resp.put("devices", devicesArr);
                    return resp.toString();
                }
                if (!adapter.isEnabled()) {
                    resp.put("ok", false);
                    resp.put("error", "Ative o Bluetooth do celular para listar a impressora MPT23086.");
                    resp.put("devices", devicesArr);
                    return resp.toString();
                }
                @SuppressLint("MissingPermission")
                Set<BluetoothDevice> bonded = adapter.getBondedDevices();
                if (bonded != null) {
                    for (BluetoothDevice d : bonded) {
                        @SuppressLint("MissingPermission")
                        String dName = d.getName();
                        JSONObject item = new JSONObject();
                        item.put("name", dName != null ? dName : "Dispositivo Bluetooth");
                        item.put("address", d.getAddress());
                        devicesArr.put(item);
                    }
                }
                resp.put("ok", true);
                resp.put("devices", devicesArr);
                return resp.toString();
            } catch (Exception e) {
                try {
                    resp.put("ok", false);
                    resp.put("error", e.getMessage() != null ? e.getMessage() : "Erro ao listar dispositivos Bluetooth.");
                    resp.put("devices", devicesArr);
                } catch (Exception ignored) {}
                return resp.toString();
            }
        }

        @JavascriptInterface
        public String connectBluetoothPrinter(String addressOrName) {
            JSONObject resp = new JSONObject();
            synchronized (btLock) {
                try {
                    BluetoothAdapter adapter = getBluetoothAdapterSafe();
                    if (adapter == null) {
                        resp.put("ok", false);
                        resp.put("error", "Bluetooth indisponível neste aparelho.");
                        return resp.toString();
                    }
                    if (!hasBluetoothConnectPermission()) {
                        requestBluetoothPermissionsIfNeeded();
                        resp.put("ok", false);
                        resp.put("error", "Permissão de Bluetooth necessária. Aceite a solicitação e toque em Conectar novamente.");
                        return resp.toString();
                    }
                    if (!adapter.isEnabled()) {
                        resp.put("ok", false);
                        resp.put("error", "Ative o Bluetooth do aparelho antes de conectar.");
                        return resp.toString();
                    }

                    BluetoothDevice targetDevice = findPairedPrinterDevice(adapter, addressOrName);
                    if (targetDevice == null) {
                        resp.put("ok", false);
                        resp.put("error", "Impressora \"" + (addressOrName != null ? addressOrName : "MPT23086") + "\" não encontrada nos pareados. Pareie no Bluetooth do Android (PIN 0000 ou 1234).");
                        return resp.toString();
                    }

                    @SuppressLint("MissingPermission")
                    String targetName = targetDevice.getName();
                    String targetAddr = targetDevice.getAddress();

                    // Reaproveita conexão ativa com o mesmo aparelho
                    if (btSocket != null && btSocket.isConnected() && btOutputStream != null && targetAddr.equalsIgnoreCase(btConnectedAddress)) {
                        resp.put("ok", true);
                        resp.put("name", targetName != null ? targetName : btConnectedName);
                        resp.put("address", targetAddr);
                        return resp.toString();
                    }

                    closeBluetoothSocketInternal();

                    try {
                        @SuppressLint("MissingPermission")
                        boolean ignored = adapter.cancelDiscovery();
                    } catch (Throwable ignored) {}

                    BluetoothSocket socket = null;
                    Exception lastEx = null;
                    try {
                        @SuppressLint("MissingPermission")
                        BluetoothSocket standardSocket = targetDevice.createRfcommSocketToServiceRecord(SPP_UUID);
                        standardSocket.connect();
                        socket = standardSocket;
                    } catch (Exception e1) {
                        lastEx = e1;
                        try {
                            // Fallback via reflexão (comum em clones MPT-2 / GZP firmware 6020)
                            @SuppressLint("MissingPermission")
                            BluetoothSocket fallbackSocket = (BluetoothSocket) targetDevice.getClass()
                                .getMethod("createRfcommSocket", int.class)
                                .invoke(targetDevice, 1);
                            if (fallbackSocket != null) {
                                fallbackSocket.connect();
                                socket = fallbackSocket;
                            }
                        } catch (Exception e2) {
                            lastEx = e2;
                        }
                    }

                    if (socket == null || !socket.isConnected()) {
                        String msg = lastEx != null && lastEx.getMessage() != null ? lastEx.getMessage() : "Falha ao abrir canal SPP.";
                        resp.put("ok", false);
                        resp.put("error", "Não foi possível conectar em " + (targetName != null ? targetName : targetAddr) + ": " + msg);
                        return resp.toString();
                    }

                    btSocket = socket;
                    btOutputStream = socket.getOutputStream();
                    btConnectedName = targetName != null ? targetName : "MPT-11_3086";
                    btConnectedAddress = targetAddr;

                    resp.put("ok", true);
                    resp.put("name", btConnectedName);
                    resp.put("address", btConnectedAddress);
                    return resp.toString();
                } catch (Exception e) {
                    closeBluetoothSocketInternal();
                    try {
                        resp.put("ok", false);
                        resp.put("error", e.getMessage() != null ? e.getMessage() : "Erro ao conectar na impressora Bluetooth.");
                    } catch (Exception ignored) {}
                    return resp.toString();
                }
            }
        }

        @JavascriptInterface
        public String printEscPosBase64(String base64Payload) {
            JSONObject resp = new JSONObject();
            synchronized (btLock) {
                try {
                    if (btSocket == null || !btSocket.isConnected() || btOutputStream == null) {
                        resp.put("ok", false);
                        resp.put("error", "Impressora Bluetooth não conectada.");
                        return resp.toString();
                    }
                    if (base64Payload == null || base64Payload.isEmpty()) {
                        resp.put("ok", false);
                        resp.put("error", "Conteúdo de impressão vazio.");
                        return resp.toString();
                    }
                    byte[] data = Base64.decode(base64Payload, Base64.DEFAULT);
                    // Envio em blocos de 256 bytes para estabilidade no buffer da MPT-2-GZP v6020
                    int chunk = 256;
                    for (int i = 0; i < data.length; i += chunk) {
                        int len = Math.min(chunk, data.length - i);
                        btOutputStream.write(data, i, len);
                        btOutputStream.flush();
                        if (i + chunk < data.length) {
                            try { Thread.sleep(15); } catch (InterruptedException ignored) {}
                        }
                    }
                    resp.put("ok", true);
                    resp.put("bytes", data.length);
                    return resp.toString();
                } catch (Exception e) {
                    closeBluetoothSocketInternal();
                    try {
                        resp.put("ok", false);
                        resp.put("error", "Falha ao enviar para a impressora: " + (e.getMessage() != null ? e.getMessage() : "erro de escrita"));
                    } catch (Exception ignored) {}
                    return resp.toString();
                }
            }
        }

        @JavascriptInterface
        public String getBluetoothPrinterStatus() {
            JSONObject resp = new JSONObject();
            synchronized (btLock) {
                try {
                    boolean connected = btSocket != null && btSocket.isConnected() && btOutputStream != null;
                    resp.put("connected", connected);
                    resp.put("name", connected && btConnectedName != null ? btConnectedName : "");
                    resp.put("address", connected && btConnectedAddress != null ? btConnectedAddress : "");
                } catch (Exception ignored) {}
                return resp.toString();
            }
        }

        @JavascriptInterface
        public void disconnectBluetoothPrinter() {
            synchronized (btLock) {
                closeBluetoothSocketInternal();
            }
        }

        @JavascriptInterface
        public void openBluetoothSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(android.provider.Settings.ACTION_BLUETOOTH_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Throwable t) {
                    Toast.makeText(MainActivity.this, "Abra as Configurações > Bluetooth do aparelho.", Toast.LENGTH_SHORT).show();
                }
            });
        }
    }

    private BluetoothAdapter getBluetoothAdapterSafe() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                BluetoothManager bm = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
                if (bm != null && bm.getAdapter() != null) {
                    return bm.getAdapter();
                }
            }
            return BluetoothAdapter.getDefaultAdapter();
        } catch (Throwable t) {
            return null;
        }
    }

    private boolean hasBluetoothConnectPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private void requestBluetoothPermissionsIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            runOnUiThread(() -> {
                try {
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[]{Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN},
                        PERMISSION_REQUEST_CODE
                    );
                } catch (Throwable ignored) {}
            });
        }
    }

    @SuppressLint("MissingPermission")
    private BluetoothDevice findPairedPrinterDevice(BluetoothAdapter adapter, String addressOrName) {
        Set<BluetoothDevice> bonded = adapter.getBondedDevices();
        if (bonded == null || bonded.isEmpty()) return null;

        String query = addressOrName != null ? addressOrName.trim() : "";
        String queryLower = query.toLowerCase(Locale.ROOT);

        // 1. Match exato por endereço MAC
        for (BluetoothDevice d : bonded) {
            if (d.getAddress() != null && d.getAddress().equalsIgnoreCase(query)) {
                return d;
            }
        }
        // 2. Match exato por nome
        for (BluetoothDevice d : bonded) {
            String n = d.getName();
            if (n != null && !query.isEmpty() && n.equalsIgnoreCase(query)) {
                return d;
            }
        }
        // 3. Match parcial pelo termo pesquisado ou família MPT-2-GZP
        for (BluetoothDevice d : bonded) {
            String n = d.getName() != null ? d.getName().toLowerCase(Locale.ROOT) : "";
            if (!queryLower.isEmpty() && n.contains(queryLower)) {
                return d;
            }
            if (
                n.contains("mpt-11")
                || n.contains("mpt11")
                || n.contains("3086")
                || n.contains("mpt23086")
                || n.contains("mpt-2")
                || n.contains("mpt2")
                || n.contains("mpt-ii")
                || n.contains("mini printer")
                || n.contains("gzp")
            ) {
                return d;
            }
        }
        return null;
    }

    private void closeBluetoothSocketInternal() {
        try {
            if (btOutputStream != null) {
                btOutputStream.close();
            }
        } catch (Throwable ignored) {}
        try {
            if (btSocket != null) {
                btSocket.close();
            }
        } catch (Throwable ignored) {}
        btOutputStream = null;
        btSocket = null;
        btConnectedName = null;
        btConnectedAddress = null;
    }

    private void saveAndShare(String base64Data, String fileName, String mimeType) {
        try {
            byte[] decodedBytes = Base64.decode(base64Data, Base64.DEFAULT);
            File file = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), fileName);
            FileOutputStream fos = new FileOutputStream(file);
            fos.write(decodedBytes);
            fos.close();

            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".provider", file);

            // Usamos ACTION_SEND para que o WhatsApp e outros apps apareçam como opção direta
            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mimeType);
            shareIntent.putExtra(Intent.EXTRA_STREAM, uri);
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            startActivity(Intent.createChooser(shareIntent, "Enviar Recibo via..."));
        } catch (Exception e) {
            Toast.makeText(this, "Erro ao processar arquivo: " + e.getMessage(), Toast.LENGTH_SHORT).show();
            Log.e("SHARE", "Erro", e);
        }
    }

    private File createImageFile() throws IOException {
        String timeStamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.getDefault()).format(new Date());
        File storageDir = getExternalFilesDir(Environment.DIRECTORY_PICTURES);
        return File.createTempFile("JPEG_" + timeStamp + "_", ".jpg", storageDir);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, @Nullable Intent data) {
        if (requestCode != INPUT_FILE_REQUEST_CODE || mUploadMessage == null) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        Uri[] results = null;
        if (resultCode == Activity.RESULT_OK) {
            if (data == null || data.getData() == null) {
                if (mCameraPhotoPath != null) results = new Uri[]{Uri.parse(mCameraPhotoPath)};
            } else {
                results = new Uri[]{data.getData()};
            }
        }
        mUploadMessage.onReceiveValue(results);
        mUploadMessage = null;
    }

    private void checkAndRequestPermissions() {
        List<String> needed = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            needed.add(Manifest.permission.CAMERA);
            needed.add(Manifest.permission.READ_MEDIA_IMAGES);
        } else {
            needed.add(Manifest.permission.CAMERA);
            needed.add(Manifest.permission.READ_EXTERNAL_STORAGE);
            needed.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            needed.add(Manifest.permission.BLUETOOTH_CONNECT);
            needed.add(Manifest.permission.BLUETOOTH_SCAN);
        }
        List<String> toRequest = new ArrayList<>();
        for (String permission : needed) {
            if (ContextCompat.checkSelfPermission(this, permission) != PackageManager.PERMISSION_GRANTED) {
                toRequest.add(permission);
            }
        }
        if (!toRequest.isEmpty()) {
            ActivityCompat.requestPermissions(this, toRequest.toArray(new String[0]), PERMISSION_REQUEST_CODE);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        synchronized (btLock) {
            closeBluetoothSocketInternal();
        }
        updateExecutor.shutdownNow();
        super.onDestroy();
    }
}
