package app.quraan;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsetsController;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedDispatcher;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

// The app is the website in a full-screen WebView. Online it shows the live site (updates need no
// reinstall). Offline it serves the copy of the site bundled in the APK (assets/web) and answers /api/* with
// the same Go API running on the phone (lib/libquraanapi.so), so reading, search and every tool keep working;
// only recitation audio needs the internet. The page stays on the site's origin either way, so bookmarks,
// highlights and notes are the same online and offline. Printed-mushaf page fonts and tafsirs fetched online
// are kept on disk for offline use, or all downloaded at once from the site's settings (QuraanOffline);
// tafsir al-Muyassar is bundled whole.
public class MainActivity extends Activity {
    private WebView web;
    private View offline;
    private String host, home;
    private volatile boolean local;      // this page load is served from the APK
    private volatile boolean siteDown;   // the live site failed to load though the phone seemed online: until the reader comes back to the app
    private volatile boolean keepScreenOn; // reader's "keep screen on" toggle
    private final AtomicInteger wakeLocks = new AtomicInteger(); // active offline/audio downloads
    private final Offline offlineJobs = new Offline();
    private final AudioFiles audioJobs = new AudioFiles();
    private File extDir;
    private String ua;

    private static final int ASK_MIC = 2, SAVE_TEXT = 3, OPEN_TEXT = 4, ASK_PLACE = 5, ASK_CALLS = 6;
    private String textToSave;
    private android.webkit.ValueCallback<Uri[]> opening; // the page's file field, waiting for the reader's choice
    private android.webkit.GeolocationPermissions.Callback placeAsked; // the page's request for the place, waiting for the reader's answer
    private PermissionRequest micRequest; // the page's request, waiting for the reader's answer

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        boolean yes = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (code == ASK_PLACE && placeAsked != null) {
            placeAsked.invoke(home, yes, false);
            placeAsked = null;
        }
        // refused for good, Android asks nothing any more: only its settings can allow it
        if (code == ASK_CALLS) {
            if (!yes && !shouldShowRequestPermissionRationale(names.length > 0 ? names[0] : "")) openNoticeSettings();
            prayerState();
        }
        if (code != ASK_MIC || micRequest == null) return;
        if (yes) micRequest.grant(micRequest.getResources());
        else micRequest.deny();
        micRequest = null;
    }

    private void prayerState() { web.evaluateJavascript("dispatchEvent(new Event('prayer-state'))", null); }

    private void openNoticeSettings() {
        try {
            startActivity(Build.VERSION.SDK_INT >= 26
                ? new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName())
                : new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        } catch (Exception ignored) { }
    }

    // the call to prayer (adhan.ts)
    private class Prayers {
        @JavascriptInterface
        public void schedule(String json) { PrayerAlarms.schedule(getApplicationContext(), json); }

        @JavascriptInterface
        public String state() {
            return "{\"notify\":" + getSystemService(android.app.NotificationManager.class).areNotificationsEnabled() + ",\"exact\":" + PrayerAlarms.exact(MainActivity.this) + "}";
        }

        @JavascriptInterface
        public void ask() {
            runOnUiThread(() -> {
                if (!getSystemService(android.app.NotificationManager.class).areNotificationsEnabled()) {
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                        requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, ASK_CALLS);
                    else openNoticeSettings();
                } else if (Build.VERSION.SDK_INT >= 31 && !PrayerAlarms.exact(MainActivity.this)) {
                    try { startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { }
                }
            });
        }

        @JavascriptInterface
        public void stop() { PrayerAlarms.stop(getApplicationContext()); }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        host = getString(R.string.site_host);
        home = "https://" + host + "/";
        extDir = new File(getFilesDir(), "ext");
        extDir.mkdirs();
        applyRotation(getSharedPreferences("screen", MODE_PRIVATE).getString("rotation", "auto"));

        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        offline = offlineView();
        offline.setVisibility(View.GONE);
        root.addView(offline, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        // Android 11+: draw under the bars like 15 does, so the padding below keeps the site clear of them and the reader
        // can hide them without the page changing size
        if (android.os.Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        // the bars take the colour the site last asked for (its page colour), so a light page opens with light bars
        int bars = getSharedPreferences("screen", MODE_PRIVATE).getInt("bars", Color.parseColor("#ECE6D8"));
        applyBars(bars);
        web.setBackgroundColor(bars); // and so does the page before its first paint, which was white
        // Android 15+ draws apps edge to edge: keep the site clear of the status bar, the navigation bar and
        // camera cutouts (in both orientations), with the bars' area painted in the page background
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int l, t, r, b;
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                l = i.left; t = i.top; r = i.right; b = i.bottom;
            } else {
                l = insets.getSystemWindowInsetLeft(); t = insets.getSystemWindowInsetTop();
                r = insets.getSystemWindowInsetRight(); b = insets.getSystemWindowInsetBottom();
            }
            if (immersive && android.os.Build.VERSION.SDK_INT >= 30) {
                // reading on a phone: the page takes the whole screen, and the system bars come and go over it with the
                // site's own bars (which leave room for them), so showing them never resizes the page. Only the side
                // insets (landscape cutouts) and the keyboard still push it in.
                android.graphics.Insets room = insets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars());
                android.graphics.Insets cut = insets.getInsets(WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                float d = getResources().getDisplayMetrics().density;
                int top = Math.round(Math.max(room.top, cut.top) / d), bottom = Math.round(room.bottom / d);
                boolean moved = top != barTop || bottom != barBottom;
                barTop = top;
                barBottom = bottom;
                // the screen turned, or the phone changed the kind of its bars: the page asks for them again
                if (moved) web.evaluateJavascript("dispatchEvent(new Event('system-bars'))", null);
                v.setPadding(Math.max(room.left, cut.left), 0, Math.max(room.right, cut.right), ime.bottom);
            } else v.setPadding(l, t, r, b);
            return insets;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // word-by-word recitation plays on tap
        s.setTextZoom(100); // the site has its own text size control (ignore the phone's font scale)
        s.setUseWideViewPort(true); // honour the site's <meta name="viewport"> like a browser does
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        // QuraanApp/1: the site hides its "download the app" button; QuraanBuild/<versionCode>: the site compares
        // it with the newest version published from its dashboard and asks to update (apps before 1.8 send none)
        s.setUserAgentString(s.getUserAgentString() + " QuraanApp/1 QuraanBuild/" + versionCode());
        ua = s.getUserAgentString();
        web.addJavascriptInterface(offlineJobs, "QuraanOffline");
        web.addJavascriptInterface(audioJobs, "QuraanAudio");
        web.addJavascriptInterface(new Screen(), "QuraanScreen");
        web.addJavascriptInterface(new Prayers(), "QuraanPrayer");
        web.setWebChromeClient(new WebChromeClient() {
            // where the phone is, for the prayer times and the qibla: only our own page
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, android.webkit.GeolocationPermissions.Callback answer) {
                if (!host.equals(Uri.parse(origin).getHost())) { answer.invoke(origin, false, false); return; }
                if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) { answer.invoke(origin, true, false); return; }
                if (placeAsked != null) placeAsked.invoke(home, false, false);
                placeAsked = answer;
                requestPermissions(new String[] { Manifest.permission.ACCESS_COARSE_LOCATION }, ASK_PLACE);
            }

            // the site asks for the microphone (reciting by voice): only our own page, and only the microphone
            @Override
            public void onPermissionRequest(PermissionRequest r) {
                boolean mic = host.equals(r.getOrigin().getHost());
                for (String what : r.getResources()) mic &= PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(what);
                if (!mic) { r.deny(); return; }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { r.grant(r.getResources()); return; }
                if (micRequest != null) micRequest.deny();
                micRequest = r;
                requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, ASK_MIC);
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest r) { if (micRequest == r) micRequest = null; }

            // a file field in the page: a backup to put back
            @Override
            public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<Uri[]> done, FileChooserParams p) {
                if (opening != null) opening.onReceiveValue(null);
                opening = done;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), OPEN_TEXT);
                    return true;
                } catch (Exception e) { opening = null; return false; }
            }
        });
        // the WebView can't save files: hand downloads (an APK update) to the browser
        web.setDownloadListener((url, agent, disposition, mime, length) -> {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) { }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                // ?open=browser: a page of our own site to open in the phone's browser (the update notice
                // sends people to the site, where the APK can be downloaded)
                if (host.equals(u.getHost()) && "browser".equals(u.getQueryParameter("open"))) {
                    Uri.Builder b = u.buildUpon().clearQuery();
                    for (String k : u.getQueryParameterNames()) if (!"open".equals(k)) for (String x : u.getQueryParameters(k)) b.appendQueryParameter(k, x);
                    try { startActivity(new Intent(Intent.ACTION_VIEW, b.build())); } catch (Exception ignored) { }
                    return true;
                }
                if (host.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true; // other sites open in the browser
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                try { return intercept(r); } catch (Exception e) { return null; }
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                if (!local) useCopy(v); // the live site is unreachable
                else offline.setVisibility(View.VISIBLE);
            }

            // the site answered, but with an error page (its server is failing, or its plan ran out). A 404 for some
            // other address is only a wrong link
            @Override
            public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
                if (!r.isForMainFrame() || local) return;
                if (e.getStatusCode() == 404 && !"/".equals(r.getUrl().getPath())) return;
                useCopy(v);
            }

            private void useCopy(WebView v) { siteDown = true; v.post(v::reload); }
        });

        // from Android 16 the system no longer calls onBackPressed for an app that targets it: back closed the whole app
        if (Build.VERSION.SDK_INT >= 36) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::onBackPressed);
        }

        if (!online()) new Thread(this::apiPort).start(); // start the offline API before the page asks
        // what was open comes back; when it can't be brought back (null), open the site rather than an empty page
        WebBackForwardList back = saved == null ? null : web.restoreState(saved);
        if (back == null || back.getSize() == 0) web.loadUrl(deepLink(getIntent()));

        // read the bundled tafsir once the page has had time to open, so its first use doesn't wait for the file
        final long started = System.currentTimeMillis();
        Thread t = new Thread(() -> {
            try { Thread.sleep(4000); muyassar(); } catch (Exception ignored) { }
            dropHalves(started);
        });
        t.setDaemon(true);
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    // ---------- offline serving ----------

    private WebResourceResponse intercept(WebResourceRequest r) throws Exception {
        Uri u = r.getUrl();
        String h = u.getHost(), path = u.getPath() == null ? "/" : u.getPath();
        if (host.equals(h)) {
            if (r.isForMainFrame()) local = siteDown || !online();
            // a contest is with others: never the API on the phone, even when this page came from the APK
            if (path.startsWith("/api/contest/")) return online() ? null : respond(503, "application/json", bytes("{\"error\":\"المسابقة تحتاج إلى الإنترنت\"}"), "no-store");
            if (path.startsWith("/api/")) return local || !online() ? localApi(r) : null;
            // the 1441 print's page fonts and the two books are in the APK (scripts/build-apk.sh): from there online too, so
            // that they are there when the connection is lost
            if (path.startsWith("/fonts/m1441/") || path.startsWith("/books/")) {
                WebResourceResponse p = packed(path);
                if (p != null) return p;
            }
            if (path.startsWith("/fonts/m1441/")) return kept(u, "font/woff2");
            return local ? asset(path) : null;
        }
        if (!"GET".equals(r.getMethod())) return null;
        if ("api.quran.com".equals(h) && path.startsWith("/api/v4/tafsirs/")) {
            WebResourceResponse b = bundledTafsir(path);
            if (b == null) b = downloadedTafsir(path);
            return b != null ? b : kept(u, "application/json");
        }
        if ("verses.quran.foundation".equals(h) && path.startsWith("/fonts/")) return kept(u, "font/woff2");
        File au = audioFile(h, path);
        if (au != null && au.exists()) {
            FileInputStream in = new FileInputStream(au);
            // a whole surah's file is asked for from the byte its verse begins at (fetchPart in player.ts)
            String from = u.getQueryParameter("from");
            if (from != null && from.matches("[0-9]{1,12}")) {
                in.getChannel().position(Long.parseLong(from));
                return respond(206, "audio/mpeg", in, "no-store");
            }
            return respond(200, "audio/mpeg", in, "public, max-age=31536000");
        }
        return null;
    }

    // a file of the site that is in the APK, or null
    private WebResourceResponse packed(String path) {
        if (path.contains("..")) return null;
        try {
            return respond(200, mime(path), getAssets().open("web" + path), "public, max-age=2592000");
        } catch (IOException e) { return null; }
    }

    // the site's files from assets/web; unknown paths are app routes, answered with index.html
    private WebResourceResponse asset(String path) {
        String p = path.replaceAll("^/+", "");
        InputStream in = null;
        if (!p.isEmpty() && !p.contains("..")) try { in = getAssets().open("web/" + p); } catch (Exception ignored) { }
        if (in == null) {
            try { in = getAssets().open("web/index.html"); } catch (Exception e) { return null; }
            p = "index.html";
        }
        return respond(200, mime(p), in, p.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache");
    }

    private WebResourceResponse localApi(WebResourceRequest r) throws Exception {
        Uri u = r.getUrl();
        String q = u.getEncodedQuery();
        for (int tries = 0; tries < 2; tries++) {
            int port = apiPort();
            if (port <= 0) break;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:" + port + u.getEncodedPath() + (q == null ? "" : "?" + q)).openConnection();
                c.setRequestMethod(r.getMethod());
                int code = c.getResponseCode();
                InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                String type = c.getContentType() == null ? "application/json" : c.getContentType().split(";")[0];
                return respond(code, type, in == null ? bytes("") : in, "no-store");
            } catch (IOException e) { apiLost(port); } // it does not answer: once more, with a new one
        }
        return respond(503, "application/json", bytes("{\"error\":\"offline api unavailable\"}"), "no-store");
    }

    private Process api;
    private int port;

    // starts the Go API (it exits by itself when the app's process, which holds its stdin, dies), and again if it has
    // died: Android 12+ may end an app's own processes while the app is in the background
    private synchronized int apiPort() {
        if (port > 0 && apiAlive()) return port;
        port = 0;
        if (isDestroyed()) return 0;
        if (api != null) api.destroy();
        try {
            File bin = new File(getApplicationInfo().nativeLibraryDir, "libquraanapi.so");
            api = new ProcessBuilder(bin.getAbsolutePath()).redirectErrorStream(true).start();
            BufferedReader out = new BufferedReader(new InputStreamReader(api.getInputStream()));
            String line;
            while ((line = out.readLine()) != null) {
                if (line.matches("\\d+")) { port = Integer.parseInt(line); break; }
            }
            Thread drain = new Thread(() -> { try { while (out.readLine() != null) { } } catch (Exception ignored) { } });
            drain.setDaemon(true);
            drain.start();
        } catch (Exception e) {
            port = 0;
        }
        return port;
    }

    private boolean apiAlive() {
        if (api == null) return false;
        try { api.exitValue(); return false; } catch (IllegalThreadStateException running) { return true; } // isAlive() needs Android 8
    }

    // the one on this port does not answer. Several requests may find that out together: only the first ends it
    private synchronized void apiLost(int p) {
        if (p != port) return;
        port = 0;
        if (api != null) api.destroy();
    }

    private JSONObject muyassar;
    private final Object muyassarLock = new Object(); // its own lock: reading the file must not hold up apiPort(), which the pages wait for

    private JSONObject muyassar() throws Exception {
        synchronized (muyassarLock) {
            if (muyassar == null) {
                try (InputStream in = getAssets().open("tafsir-16.json")) { muyassar = new JSONObject(new String(readAll(in), StandardCharsets.UTF_8)); }
            }
            return muyassar;
        }
    }

    // tafsir al-Muyassar (id 16) ships in assets/tafsir-16.json: {"s:a": "text"}
    private WebResourceResponse bundledTafsir(String path) throws Exception {
        String[] seg = path.split("/"); // /api/v4/tafsirs/16/by_ayah/2:255
        if (seg.length != 7 || !"16".equals(seg[4]) || !"by_ayah".equals(seg[5])) return null;
        JSONObject all = muyassar();
        String key = seg[6];
        if (!all.has(key)) return null;
        JSONObject t = new JSONObject().put("text", all.getString(key)).put("verses", new JSONObject().put(key, new JSONObject()));
        return respond(200, "application/json", bytes(new JSONObject().put("tafsir", t).toString()), "no-store");
    }

    // files from other sites that never change for a given URL: served from disk once fetched
    private WebResourceResponse kept(Uri u, String type) throws Exception {
        File f = keptFile(u.toString());
        if (!f.exists() && (!online() || save(u.toString(), f) < 0)) return null;
        return respond(200, type, new FileInputStream(f), "public, max-age=31536000");
    }

    private File keptFile(String url) throws Exception { return new File(extDir, sha1(url)); }

    // downloads url into f (atomically); returns its size, or -1 if the server did not answer 200
    private long save(String url, File f) throws Exception {
        HttpURLConnection c = open(url);
        if (c.getResponseCode() != 200) return -1;
        File tmp = new File(f.getPath() + "." + Thread.currentThread().getId() + ".tmp");
        long n = 0;
        try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(tmp)) {
            byte[] buf = new byte[16384];
            for (int k; (k = in.read(buf)) > 0; n += k) o.write(buf, 0, k);
        } catch (Exception e) { tmp.delete(); throw e; } // cut in the middle: half a file is of no use
        if (!tmp.renameTo(f)) { tmp.delete(); return -1; }
        return n;
    }

    // Halves of files whose download was cut by the app being closed: they took room without being counted. Only those
    // from before this start: a newer one may be on its way.
    private void dropHalves(long started) {
        dropHalves(extDir, started);
        for (String kind : new String[] { "tafsir", "audio" }) {
            File[] dirs = new File(extDir, kind).listFiles();
            if (dirs != null) for (File d : dirs) dropHalves(d, started);
        }
    }

    private static void dropHalves(File dir, long started) {
        String[] names = dir.list();
        if (names != null) for (String n : names) if (n.endsWith(".tmp")) {
            File f = new File(dir, n);
            if (f.lastModified() < started) f.delete();
        }
    }

    private HttpURLConnection open(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(60000);
        c.setRequestProperty("User-Agent", ua);
        return c;
    }

    // ---------- download everything for offline use ----------
    // Tafsirs are saved per surah as tafsir/<id>/<surah>.json: {"<ayah>": [text, ["s:a", ...]]} (the verses the
    // text explains together); page fonts under the same names as fonts kept while reading.

    private final Map<String, JSONObject> surahCache = new LinkedHashMap<String, JSONObject>(4, .75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<String, JSONObject> e) { return size() > 3; }
    };

    private File tafsirFile(String id, int surah) { return new File(extDir, "tafsir/" + id + "/" + surah + ".json"); }

    private WebResourceResponse downloadedTafsir(String path) throws Exception {
        String[] seg = path.split("/"); // /api/v4/tafsirs/14/by_ayah/2:255
        if (seg.length != 7 || !"by_ayah".equals(seg[5]) || !seg[6].matches("\\d+:\\d+")) return null;
        String[] sa = seg[6].split(":");
        File f = tafsirFile(seg[4], Integer.parseInt(sa[0]));
        if (!f.exists()) return null;
        JSONObject sur;
        synchronized (surahCache) {
            sur = surahCache.get(f.getPath());
            if (sur == null) {
                try (InputStream in = new FileInputStream(f)) { sur = new JSONObject(new String(readAll(in), StandardCharsets.UTF_8)); }
                surahCache.put(f.getPath(), sur);
            }
        }
        JSONArray e = sur.optJSONArray(sa[1]);
        if (e == null || e.getString(0).trim().isEmpty()) return null; // left empty by an older version: ask the site
        JSONObject verses = new JSONObject();
        JSONArray vs = e.optJSONArray(1);
        if (vs == null || vs.length() == 0) verses.put(seg[6], new JSONObject());
        else for (int i = 0; i < vs.length(); i++) verses.put(vs.getString(i), new JSONObject());
        JSONObject t = new JSONObject().put("text", e.getString(0)).put("verses", verses);
        return respond(200, "application/json", bytes(new JSONObject().put("tafsir", t).toString()), "no-store");
    }

    private JSONObject getJSON(String url) throws Exception { return getJSON(url, false); }

    // missingOk: a 404 means there is nothing there, not a failure (null)
    private JSONObject getJSON(String url, boolean missingOk) throws Exception {
        HttpURLConnection c = open(url);
        if (missingOk && c.getResponseCode() == 404) return null;
        if (c.getResponseCode() != 200) throw new Exception(url + ": " + c.getResponseCode());
        try (InputStream in = c.getInputStream()) { return new JSONObject(new String(readAll(in), StandardCharsets.UTF_8)); }
    }

    // one surah of one tafsir: the chapter listing, then verse by verse for any verses it leaves out
    private long saveTafsirSurah(String id, int surah, int ayahs) throws Exception {
        File f = tafsirFile(id, surah);
        String api = "https://api.quran.com/api/v4/tafsirs/" + id;
        JSONObject out = new JSONObject();
        for (int page = 1; ; page++) {
            JSONObject d = getJSON(api + "/by_chapter/" + surah + "?per_page=50&page=" + page);
            JSONArray ts = d.getJSONArray("tafsirs");
            for (int i = 0; i < ts.length(); i++) {
                JSONObject t = ts.getJSONObject(i);
                String[] k = t.getString("verse_key").split(":");
                String text = t.optString("text", "");
                if (text.trim().isEmpty()) continue; // explained with other verses: by_ayah below has the text
                out.put(k[1], new JSONArray().put(text));
            }
            JSONObject pg = d.optJSONObject("pagination");
            if (pg == null || pg.isNull("next_page")) break;
        }
        for (int a = 1; a <= ayahs; a++) {
            if (out.has(String.valueOf(a))) continue;
            JSONObject d = getJSON(api + "/by_ayah/" + surah + ":" + a, true);
            if (d == null) continue; // quran.com has no text for this verse in this tafsir (the site shows none either)
            JSONObject t = d.getJSONObject("tafsir");
            JSONArray vs = t.optJSONObject("verses") == null ? new JSONArray() : t.getJSONObject("verses").names();
            String text = t.optString("text", "");
            if (text.trim().isEmpty()) continue;
            JSONArray e = new JSONArray().put(text).put(vs == null ? new JSONArray() : vs);
            out.put(String.valueOf(a), e);
            if (vs != null) for (int i = 0; i < vs.length(); i++) {
                String[] k = vs.getString(i).split(":");
                if (k.length == 2 && k[0].equals(String.valueOf(surah)) && !out.has(k[1])) out.put(k[1], e);
            }
        }
        byte[] b = out.toString().getBytes(StandardCharsets.UTF_8);
        f.getParentFile().mkdirs();
        File tmp = new File(f.getPath() + ".tmp");
        try (OutputStream o = new FileOutputStream(tmp)) { o.write(b); } catch (Exception e) { tmp.delete(); throw e; }
        if (!tmp.renameTo(f)) { tmp.delete(); throw new Exception("save " + f); }
        synchronized (surahCache) { surahCache.remove(f.getPath()); }
        synchronized (this) { if (holed != null && holed.remove(id + "/" + surah)) keepHoled(); }
        return b.length;
    }

    // Up to 1.24 a surah could be saved with verses left empty. Such files are looked for once, stay in use for
    // the verses they have, and count as not downloaded until they are fetched again.
    private Set<String> holed;

    private boolean haveTafsir(String id, int surah) throws Exception {
        if (!tafsirFile(id, surah).exists()) return false;
        synchronized (this) {
            if (holed == null) {
                Set<String> kept = getSharedPreferences("tafsir", MODE_PRIVATE).getStringSet("holed", null);
                holed = new HashSet<>();
                if (kept != null) holed.addAll(kept);
                else { findHoled(); keepHoled(); }
            }
            return !holed.contains(id + "/" + surah);
        }
    }

    private void keepHoled() { getSharedPreferences("tafsir", MODE_PRIVATE).edit().putStringSet("holed", new HashSet<>(holed)).apply(); }

    private void findHoled() throws Exception {
        File[] ids = new File(extDir, "tafsir").listFiles();
        if (ids != null) for (File dir : ids) {
            File[] files = dir.listFiles();
            if (files != null) for (File f : files) {
                if (!f.getName().endsWith(".json")) continue;
                // a quote inside a text is written \" there, so [" and " together are always an empty text
                try (InputStream in = new FileInputStream(f)) {
                    if (new String(readAll(in), StandardCharsets.UTF_8).contains("[\"\"")) holed.add(dir.getName() + "/" + f.getName().replace(".json", ""));
                }
            }
        }
    }

    // the site's "screen rotation" choice: auto, always portrait or always landscape; kept so it holds from launch
    private void applyRotation(String m) {
        setRequestedOrientation("portrait".equals(m) ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
                : "landscape".equals(m) ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                : ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR);
    }

    private void syncKeepScreenOn() {
        runOnUiThread(() -> {
            if (keepScreenOn || wakeLocks.get() > 0) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    // while anything downloads, a foreground service keeps the app running in the background (DownloadService)
    private void downloadStarted() {
        if (wakeLocks.incrementAndGet() == 1) runOnUiThread(() -> {
            if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED)
                requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 1);
            try {
                Intent i = new Intent(this, DownloadService.class);
                if (android.os.Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
            } catch (Exception ignored) { } // not allowed now (app in the background): downloads run while it is open
        });
        syncKeepScreenOn();
    }

    private void downloadEnded() {
        if (wakeLocks.decrementAndGet() == 0) runOnUiThread(() -> stopService(new Intent(this, DownloadService.class)));
        syncKeepScreenOn();
    }

    private FrameLayout root;
    // reading on a phone: the page fills the screen and the system bars hide and show with the site's bars
    private volatile boolean immersive;
    // the system bars' heights in CSS pixels while immersive, measured whether or not they are showing
    private volatile int barTop, barBottom;

    // Status bar and navigation bar in one colour: edge to edge (Android 15+) they show the root view's background
    // through its padding; older versions colour them through the window. Their icons turn dark on a light colour.
    @SuppressWarnings("deprecation")
    private void applyBars(int c) {
        if (root != null) root.setBackgroundColor(c);
        getWindow().setStatusBarColor(c);
        getWindow().setNavigationBarColor(c);
        boolean light = Color.luminance(c) > 0.5f;
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController w = getWindow().getInsetsController();
            if (w != null) {
                int bits = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                w.setSystemBarsAppearance(light ? bits : 0, bits);
            }
        } else {
            View d = getWindow().getDecorView();
            int f = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (android.os.Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
            d.setSystemUiVisibility(light ? d.getSystemUiVisibility() | f : d.getSystemUiVisibility() & ~f);
        }
    }

    private class Screen {
        // the site's colour for the system bars (#rrggbb): the page colour in the reader, the theme background elsewhere
        @JavascriptInterface
        public void setBars(String color) {
            final int c;
            try { c = Color.parseColor(color); } catch (Exception e) { return; }
            getSharedPreferences("screen", MODE_PRIVATE).edit().putInt("bars", c).apply();
            runOnUiThread(() -> applyBars(c));
        }

        // the reader on a phone (on) asks for the whole screen; hidden says whether its bars, and so the system bars, are
        // hidden. Returns "top,bottom": the system bars' heights in CSS pixels, the room the site's bars leave for them
        // (0,0 when off or on Android before 11, where the bars stay as they were)
        @JavascriptInterface
        public String setImmersive(boolean on, boolean hidden) {
            if (android.os.Build.VERSION.SDK_INT < 30) return "0,0";
            final boolean changed = on != immersive;
            immersive = on;
            runOnUiThread(() -> {
                WindowInsetsController w = getWindow().getInsetsController();
                if (w == null) return;
                w.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                if (on && hidden) w.hide(WindowInsets.Type.systemBars());
                else w.show(WindowInsets.Type.systemBars());
                if (changed) root.requestApplyInsets();
            });
            if (!on) return "0,0";
            if (barTop == 0 && barBottom == 0) { // first call: measure now rather than wait for the next insets pass
                WindowInsets i = root.getRootWindowInsets();
                if (i != null) {
                    float d = getResources().getDisplayMetrics().density;
                    android.graphics.Insets bars = i.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars());
                    android.graphics.Insets cut = i.getInsets(WindowInsets.Type.displayCutout());
                    barTop = Math.round(Math.max(bars.top, cut.top) / d);
                    barBottom = Math.round(bars.bottom / d);
                }
            }
            return barTop + "," + barBottom;
        }

        @JavascriptInterface
        public String get() { return getSharedPreferences("screen", MODE_PRIVATE).getString("rotation", "auto"); }

        @JavascriptInterface
        public void set(String m) {
            if (!"portrait".equals(m) && !"landscape".equals(m)) m = "auto";
            getSharedPreferences("screen", MODE_PRIVATE).edit().putString("rotation", m).apply();
            final String mode = m;
            runOnUiThread(() -> applyRotation(mode));
        }

        @JavascriptInterface
        public void setKeepOn(boolean on) {
            keepScreenOn = on;
            syncKeepScreenOn();
        }

        @JavascriptInterface
        public void haptic(String kind) {
            final int code = "confirm".equals(kind)
                    ? (android.os.Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.KEYBOARD_TAP)
                    : HapticFeedbackConstants.CLOCK_TICK;
            runOnUiThread(() -> { if (web != null) web.performHapticFeedback(code); });
        }

        // a backup of what the reader made, saved where they choose
        @JavascriptInterface
        public boolean saveText(String name, String text) {
            runOnUiThread(() -> {
                textToSave = text;
                try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name), SAVE_TEXT); }
                catch (Exception e) { textToSave = null; }
            });
            return true;
        }

        // words with a link (a contest's invitation), sent the same way as the card below
        @JavascriptInterface
        public boolean shareText(String text, String app) {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> {
                String[] packages = SHARE_APPS.get(app);
                if (packages != null) for (String p : packages) {
                    try { startActivity(new Intent(i).setPackage(p)); return; } catch (Exception notInstalled) { }
                }
                try { startActivity(Intent.createChooser(i, null)); } catch (Exception ignored) { }
            });
            return true;
        }

        // the verse card, sent to one app (see SHARE_APPS) or, with an unknown or absent one, to any the reader picks
        @JavascriptInterface
        public boolean shareImage(String base64, String app) {
            try {
                Uri uri = ShareProvider.put(MainActivity.this, android.util.Base64.decode(base64, android.util.Base64.DEFAULT));
                runOnUiThread(() -> {
                    String[] packages = SHARE_APPS.get(app);
                    if (packages != null) for (String p : packages) {
                        try { startActivity(sendImage(uri).setPackage(p)); return; } catch (Exception notInstalled) { }
                    }
                    try { startActivity(Intent.createChooser(sendImage(uri), null)); } catch (Exception ignored) { }
                });
                return true;
            } catch (Exception e) { return false; }
        }

        // saves the verse card to the phone's Pictures (Android 10+); older phones would need a storage permission,
        // so there the picture goes to the app list, which offers saving it
        @JavascriptInterface
        public boolean saveImage(String base64, String name) {
            if (android.os.Build.VERSION.SDK_INT < 29) return shareImage(base64, "");
            Uri uri = null;
            try {
                byte[] png = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, "image/png");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Quraan");
                uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
                try (OutputStream o = getContentResolver().openOutputStream(uri)) { o.write(png); }
                return true;
            } catch (Exception e) {
                if (uri != null) try { getContentResolver().delete(uri, null, null); } catch (Exception ignored) { }
                return false;
            }
        }
    }

    private static final Map<String, String[]> SHARE_APPS = new HashMap<>();
    static {
        SHARE_APPS.put("whatsapp", new String[]{"com.whatsapp", "com.whatsapp.w4b"});
        SHARE_APPS.put("instagram", new String[]{"com.instagram.android"});
        SHARE_APPS.put("facebook", new String[]{"com.facebook.katana", "com.facebook.lite"});
        SHARE_APPS.put("telegram", new String[]{"org.telegram.messenger", "org.telegram.messenger.web"});
        SHARE_APPS.put("x", new String[]{"com.twitter.android"});
    }

    private static Intent sendImage(Uri uri) {
        Intent i = new Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri);
        i.setClipData(ClipData.newRawUri("", uri)); // carries the read permission to the receiving app
        return i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }

    // what to fetch comes from the page: {fonts: [url], tafsirs: [id], ayahs: [verses per surah]}
    private class Offline {
        private volatile boolean running, stop;
        private final AtomicInteger done = new AtomicInteger(), failed = new AtomicInteger();
        private final AtomicLong bytes = new AtomicLong();
        private volatile int total;
        private volatile String error = "";

        private boolean have(String kind, String item, int surah) throws Exception {
            return kind.equals("f") ? keptFile(item).exists() : haveTafsir(item, surah);
        }

        @JavascriptInterface
        public synchronized String check(String job) {
            if (running) return status();
            try {
                JSONObject j = new JSONObject(job);
                JSONArray fonts = j.getJSONArray("fonts"), tafsirs = j.getJSONArray("tafsirs"), ayahs = j.getJSONArray("ayahs");
                int n = 0;
                for (int i = 0; i < fonts.length(); i++) if (have("f", fonts.getString(i), 0)) n++;
                for (int i = 0; i < tafsirs.length(); i++) for (int s = 1; s <= ayahs.length(); s++) if (have("t", tafsirs.getString(i), s)) n++;
                total = fonts.length() + tafsirs.length() * ayahs.length();
                done.set(n);
            } catch (Exception e) { error = String.valueOf(e.getMessage()); }
            return status();
        }

        @JavascriptInterface
        public synchronized void start(String job) {
            if (running) return;
            JSONObject j;
            try { j = new JSONObject(job); } catch (Exception e) { error = "bad job"; return; }
            if (!online()) { error = "offline"; return; }
            running = true; stop = false; error = ""; failed.set(0); bytes.set(0);
            downloadStarted();
            new Thread(() -> run(j)).start();
        }

        private void run(JSONObject j) {
            ExecutorService pool = Executors.newFixedThreadPool(6);
            try {
                JSONArray fonts = j.getJSONArray("fonts"), tafsirs = j.getJSONArray("tafsirs"), ayahs = j.getJSONArray("ayahs");
                total = fonts.length() + tafsirs.length() * ayahs.length();
                done.set(0);
                for (int i = 0; i < fonts.length(); i++) {
                    String url = fonts.getString(i);
                    pool.submit(() -> item(() -> { File f = keptFile(url); return f.exists() ? 0 : save(url, f); }));
                }
                for (int i = 0; i < tafsirs.length(); i++) for (int s = 1; s <= ayahs.length(); s++) {
                    String id = tafsirs.getString(i); int surah = s, n = ayahs.getInt(s - 1);
                    pool.submit(() -> item(() -> haveTafsir(id, surah) ? 0 : saveTafsirSurah(id, surah, n)));
                }
                pool.shutdown();
                pool.awaitTermination(1, TimeUnit.DAYS);
                if (!stop && failed.get() > 0) error = online() ? "failed:" + failed.get() : "offline";
            } catch (Exception e) {
                error = String.valueOf(e.getMessage());
                pool.shutdownNow();
            } finally {
                running = false;
                downloadEnded();
            }
        }

        private void item(Job job) {
            if (stop) return;
            for (int tries = 0; tries < 3 && !stop; tries++) {
                try {
                    long n = job.run();
                    if (n < 0) throw new Exception("not found");
                    bytes.addAndGet(n);
                    done.incrementAndGet();
                    return;
                } catch (Exception e) {
                    if (!online()) { error = "offline"; stop = true; break; }
                    try { Thread.sleep(1500L * (tries + 1)); } catch (InterruptedException ie) { return; }
                }
            }
            failed.incrementAndGet();
        }

        @JavascriptInterface
        public void stop() { stop = true; }

        @JavascriptInterface
        public String status() {
            try {
                return new JSONObject().put("running", running).put("done", done.get()).put("total", total)
                    .put("bytes", bytes.get()).put("error", error).toString();
            } catch (Exception e) { return "{}"; }
        }
    }

    private interface Job { long run() throws Exception; }

    // ---------- recitation audio downloaded for offline use ----------
    // audio/<folder>/<file>: "wbw" holds quran.com's word-by-word files, every other folder one everyayah.com
    // reciter. Downloaded files are served for those URLs (online too, saving data).

    private File audioDir(String folder) { return new File(extDir, "audio/" + folder); }

    private File audioFile(String h, String path) {
        String[] seg = path.split("/");
        if ("audio.qurancdn.com".equals(h) && seg.length == 3 && "wbw".equals(seg[1])) return new File(audioDir("wbw"), seg[2]);
        if ("everyayah.com".equals(h) && seg.length == 4 && "data".equals(seg[1])) return new File(audioDir(seg[2]), seg[3]);
        return null;
    }

    private static boolean safeName(String s) { return s.matches("[A-Za-z0-9_.-]+") && !s.startsWith("."); }

    // A queue of downloads, one at a time, each a folder + base URL + file names:
    // {key, title, folder, base, files: [names]}. 8 files in flight; files on disk are skipped, so a
    // stopped or failed download resumes where it left off.
    private class AudioFiles {
        private final java.util.List<JSONObject> queue = new java.util.ArrayList<>();
        private final Map<String, JSONObject> state = new LinkedHashMap<>(); // key -> status shown to the page
        private volatile String cancelled = null;
        private Thread worker;

        @JavascriptInterface
        public synchronized void enqueue(String job) {
            try {
                JSONObject j = new JSONObject(job);
                String key = j.getString("key");
                if (!safeName(j.getString("folder"))) return;
                JSONObject old = state.get(key);
                if (old != null && ("queued".equals(old.optString("state")) || "running".equals(old.optString("state")))) return;
                state.put(key, new JSONObject().put("key", key).put("title", j.optString("title")).put("state", "queued")
                    .put("done", 0).put("total", j.getJSONArray("files").length()).put("bytes", 0).put("error", ""));
                queue.add(j);
                if (worker == null || !worker.isAlive()) { worker = new Thread(this::work); worker.start(); }
            } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public synchronized void cancel(String key) {
            for (int i = queue.size() - 1; i >= 0; i--) if (key.equals(queue.get(i).optString("key"))) queue.remove(i);
            JSONObject st = state.get(key);
            if (st != null && "running".equals(st.optString("state"))) cancelled = key;
            else state.remove(key);
        }

        // the app is closing: drop the queue and stop the running download
        synchronized void stopAll() {
            queue.clear();
            for (JSONObject st : state.values()) if ("running".equals(st.optString("state"))) cancelled = st.optString("key");
        }

        // forget finished/failed entries
        @JavascriptInterface
        public synchronized void clear(String key) {
            JSONObject st = state.get(key);
            if (st != null && !"running".equals(st.optString("state")) && !"queued".equals(st.optString("state"))) state.remove(key);
        }

        @JavascriptInterface
        public synchronized String jobs() {
            JSONArray a = new JSONArray();
            for (JSONObject o : state.values()) a.put(o);
            return a.toString();
        }

        // names of the files on the phone in a folder (fast: one directory read)
        @JavascriptInterface
        public String have(String folder) {
            if (!safeName(folder)) return "[]";
            String[] names = audioDir(folder).list();
            JSONArray a = new JSONArray();
            if (names != null) for (String n : names) if (n.endsWith(".mp3")) a.put(n);
            return a.toString();
        }

        // folder -> [files, bytes] for every folder, plus the phone's free space
        @JavascriptInterface
        public String usage() {
            try {
                JSONObject o = new JSONObject();
                File[] dirs = new File(extDir, "audio").listFiles();
                if (dirs != null) for (File d : dirs) {
                    File[] fs = d.listFiles();
                    long b = 0; int n = 0;
                    if (fs != null) for (File f : fs) if (f.getName().endsWith(".mp3")) { b += f.length(); n++; }
                    o.put(d.getName(), new JSONArray().put(n).put(b));
                }
                return new JSONObject().put("folders", o).put("free", extDir.getUsableSpace()).toString();
            } catch (Exception e) { return "{}"; }
        }

        // delete some files of a folder, or all of it when files is empty
        @JavascriptInterface
        public void remove(String folder, String files) {
            if (!safeName(folder)) return;
            File d = audioDir(folder);
            try {
                JSONArray a = new JSONArray(files);
                if (a.length() == 0) {
                    File[] fs = d.listFiles();
                    if (fs != null) for (File f : fs) f.delete();
                    d.delete();
                } else for (int i = 0; i < a.length(); i++) if (safeName(a.getString(i))) new File(d, a.getString(i)).delete();
            } catch (Exception ignored) { }
        }

        private void work() {
            downloadStarted();
            try {
                while (true) {
                    JSONObject j, st;
                    synchronized (this) {
                        if (queue.isEmpty()) { worker = null; return; }
                        j = queue.remove(0);
                        st = state.get(j.optString("key"));
                        if (st == null) continue;
                        try { st.put("state", "running"); } catch (Exception ignored) { }
                    }
                    run(j, st);
                }
            } finally {
                downloadEnded();
            }
        }

        private void run(JSONObject j, JSONObject st) {
            String key = j.optString("key");
            AtomicInteger done = new AtomicInteger(), failed = new AtomicInteger();
            AtomicLong bytes = new AtomicLong();
            final boolean[] noNet = { false };
            ExecutorService pool = Executors.newFixedThreadPool(8);
            try {
                File dir = audioDir(j.getString("folder"));
                dir.mkdirs();
                String base = j.getString("base");
                JSONArray files = j.getJSONArray("files");
                for (int i = 0; i < files.length(); i++) {
                    String name = files.getString(i);
                    if (!safeName(name)) { done.incrementAndGet(); continue; }
                    pool.submit(() -> {
                        if (key.equals(cancelled) || noNet[0]) return;
                        File f = new File(dir, name);
                        for (int t = 0; t < 3; t++) {
                            try {
                                long n = f.exists() ? 0 : save(base + name, f);
                                if (n < 0) throw new Exception("http");
                                bytes.addAndGet(n);
                                done.incrementAndGet();
                                return;
                            } catch (Exception e) {
                                if (!online()) { noNet[0] = true; return; }
                                try { Thread.sleep(1500L * (t + 1)); } catch (InterruptedException ie) { return; }
                            }
                        }
                        failed.incrementAndGet();
                    });
                }
                pool.shutdown();
                while (!pool.awaitTermination(500, TimeUnit.MILLISECONDS)) {
                    synchronized (this) { st.put("done", done.get()).put("bytes", bytes.get()); }
                }
                synchronized (this) {
                    st.put("done", done.get()).put("bytes", bytes.get());
                    if (key.equals(cancelled)) { state.remove(key); cancelled = null; }
                    else if (noNet[0]) st.put("state", "error").put("error", "offline");
                    else if (failed.get() > 0) st.put("state", "error").put("error", "failed:" + failed.get());
                    else st.put("state", "done");
                }
            } catch (Exception e) {
                pool.shutdownNow();
                synchronized (this) { try { st.put("state", "error").put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { } }
            }
        }
    }

    private static WebResourceResponse respond(int code, String type, InputStream body, String cache) {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", cache);
        String reason = code < 300 ? "OK" : code == 404 ? "Not Found" : code >= 500 ? "Server Error" : "Error";
        boolean text = type.startsWith("text/") || type.contains("json") || type.contains("javascript") || type.contains("svg");
        return new WebResourceResponse(type, text ? "utf-8" : null, code, reason, h, body);
    }

    private static String mime(String p) {
        String e = p.substring(p.lastIndexOf('.') + 1).toLowerCase();
        switch (e) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "webmanifest": return "application/manifest+json";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "woff2": return "font/woff2";
            case "wasm": return "application/wasm";
            case "mp3": return "audio/mpeg";
            case "woff": return "font/woff";
            case "ttf": return "font/ttf";
            default: return "application/octet-stream";
        }
    }

    private boolean online() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        Network n = cm == null ? null : cm.getActiveNetwork();
        NetworkCapabilities c = n == null ? null : cm.getNetworkCapabilities(n);
        return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }

    private static InputStream bytes(String s) { return new ByteArrayInputStream(s.getBytes(StandardCharsets.UTF_8)); }

    private static byte[] readAll(InputStream in) throws Exception {
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        for (int n; (n = in.read(buf)) > 0; ) o.write(buf, 0, n);
        return o.toByteArray();
    }

    private static String sha1(String s) throws Exception {
        StringBuilder b = new StringBuilder();
        for (byte x : MessageDigest.getInstance("SHA-1").digest(s.getBytes(StandardCharsets.UTF_8))) b.append(String.format("%02x", x));
        return b.toString();
    }

    // ---------- navigation ----------

    private String deepLink(Intent i) {
        Uri u = i == null ? null : i.getData();
        return u != null && host.equals(u.getHost()) ? u.toString() : home;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i.getData() != null) web.loadUrl(deepLink(i));
    }

    @SuppressWarnings("deprecation")
    private int versionCode() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; } catch (Exception e) { return 0; }
    }

    private View offlineView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.parseColor("#0B0D10"));
        TextView t = new TextView(this);
        t.setText(R.string.offline);
        t.setTextColor(Color.parseColor("#E6DFCF"));
        t.setTextSize(17);
        t.setGravity(Gravity.CENTER);
        t.setPadding(48, 0, 48, 32);
        Button b = new Button(this);
        b.setText(R.string.retry);
        b.setOnClickListener(v -> { offline.setVisibility(View.GONE); siteDown = false; web.reload(); });
        box.addView(t);
        box.addView(b);
        return box;
    }

    // back in the app: the next page load tries the live site again. What is open stays as it is
    @Override
    protected void onStart() {
        super.onStart();
        siteDown = false;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == OPEN_TEXT && opening != null) {
            opening.onReceiveValue(uri == null ? null : new Uri[] { uri });
            opening = null;
        } else if (code == SAVE_TEXT) {
            String text = textToSave;
            textToSave = null;
            if (uri == null) return;
            boolean ok = false;
            try (OutputStream o = getContentResolver().openOutputStream(uri)) {
                if (text != null) { o.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8)); ok = true; }
            } catch (Exception ignored) { }
            android.widget.Toast.makeText(this, ok ? "حُفظت النسخة" : "تعذّر الحفظ، حاول مرة أخرى", android.widget.Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (api != null) api.destroy();
        // closed (not just recreated): downloads stop with it; they resume from where they were when started again
        if (isFinishing()) { offlineJobs.stop(); audioJobs.stopAll(); }
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (offline.getVisibility() == View.VISIBLE) { super.onBackPressed(); return; }
        // one step in the page's own history; goBack() may skip steps the page added before it was first touched
        if (web.copyBackForwardList().getCurrentIndex() > 0) web.goBackOrForward(-1);
        else super.onBackPressed();
    }
}
