package de.kasse.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import com.sumup.merchant.reader.api.SumUpAPI;
import com.sumup.merchant.reader.api.SumUpLogin;
import com.sumup.merchant.reader.api.SumUpPayment;

import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Hülle um die Web-Kasse (WebView) mit SumUp-SDK für das Solo Lite.
 *
 * Ohne Server-Adresse läuft die Kasse komplett auf dem Gerät (Oberfläche aus den App-Assets,
 * Daten im Gerätespeicher). Mit Server-Adresse lädt die App die Kasse vom eigenen Server,
 * damit Kasse und Küchen-Tablet dieselben Daten sehen. Kartenzahlungen laufen in beiden Fällen
 * über das SumUp-SDK auf diesem Gerät.
 */
public class MainActivity extends Activity {

    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String LOCAL_URL = "https://" + ASSET_HOST + "/www/index.html";

    private static final int REQ_LOGIN = 1;
    private static final int REQ_PAY = 2;
    private static final int REQ_READER = 4;
    private static final int REQ_SAVE_FILE = 10;
    private static final int REQ_PERMISSIONS = 20;

    private static final String PREFS = "kasse";
    private static final String KEY_SERVER = "serverUrl";
    private static final String KEY_AFFILIATE = "affiliateKey";
    private static final String KEY_PRINTER = "printerAddress";
    private static final String KEY_PRINTER_NAME = "printerName";
    private static final String KEY_PRINTER_COLS = "printerCols";
    private static final String KEY_PRINTER_CHARSET = "printerCharset";
    private final java.util.concurrent.ExecutorService printQueue = java.util.concurrent.Executors.newSingleThreadExecutor();

    private WebView web;
    private SharedPreferences prefs;
    private volatile String currentUrl = "";
    private String pendingFileContent;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        showCrashIfAny();
        prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        // Kassenbildschirm bleibt an
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!ASSET_HOST.equals(uri.getHost())) return null;
                String path = uri.getPath() == null ? "" : uri.getPath();
                if (path.startsWith("/")) path = path.substring(1);
                // Die Weboberfläche fragt beim Start „api/health“ ab – lokal gibt es keinen Server
                if (path.contains("..") || !path.startsWith("www/")) return notFound();
                try {
                    InputStream in = getAssets().open(path);
                    return new WebResourceResponse(mimeOf(path), "utf-8", in);
                } catch (Exception e) {
                    return notFound();
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    // Eigene Seiten in der App, alles andere im Browser öffnen
                    if (isTrusted(uri.toString())) return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) { }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                currentUrl = url == null ? "" : url;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                // Server nicht erreichbar: auf die Kasse in der App ausweichen (Daten dann nur auf diesem Gerät)
                if (request.isForMainFrame() && !request.getUrl().toString().startsWith("https://" + ASSET_HOST)) {
                    Toast.makeText(MainActivity.this,
                            "Server nicht erreichbar – Kasse läuft nur auf diesem Gerät", Toast.LENGTH_LONG).show();
                    view.loadUrl(LOCAL_URL + BuildConfig.START_HASH);
                }
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                currentUrl = url == null ? "" : url;
            }
        });

        web.addJavascriptInterface(new Bridge(), "AndroidPOS");
        requestNeededPermissions();
        web.loadUrl(startUrl());
    }

    private String startUrl() {
        String server = prefs.getString(KEY_SERVER, "");
        return (server == null || server.isEmpty() ? LOCAL_URL : server + "/") + BuildConfig.START_HASH;
    }

    /** Die Brücke steht nur der eigenen Oberfläche zur Verfügung (App-Assets oder eingestellter Server). */
    private boolean isTrusted(String url) {
        if (url == null) return false;
        if (url.startsWith("https://" + ASSET_HOST + "/")) return true;
        String server = prefs.getString(KEY_SERVER, "");
        return server != null && !server.isEmpty() && (url.equals(server) || url.startsWith(server + "/") || url.startsWith(server + "#"));
    }

    private boolean bridgeAllowed() {
        return isTrusted(currentUrl);
    }

    private static WebResourceResponse notFound() {
        WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8",
                new java.io.ByteArrayInputStream(new byte[0]));
        r.setStatusCodeAndReasonPhrase(404, "Not Found");
        return r;
    }

    private static String mimeOf(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    private String affiliateKey() {
        if (BuildConfig.SUMUP_AFFILIATE_KEY != null && !BuildConfig.SUMUP_AFFILIATE_KEY.isEmpty()) {
            return BuildConfig.SUMUP_AFFILIATE_KEY;
        }
        return prefs.getString(KEY_AFFILIATE, "");
    }

    private void requestNeededPermissions() {
        List<String> perms = new ArrayList<>();
        perms.add(Manifest.permission.ACCESS_FINE_LOCATION);
        if (Build.VERSION.SDK_INT >= 31) {
            perms.add(Manifest.permission.BLUETOOTH_SCAN);
            perms.add(Manifest.permission.BLUETOOTH_CONNECT);
        }
        List<String> missing = new ArrayList<>();
        for (String p : perms) {
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) missing.add(p);
        }
        if (!missing.isEmpty()) requestPermissions(missing.toArray(new String[0]), REQ_PERMISSIONS);
    }

    /** Ergebnis an die Weboberfläche: window.__androidPosResult({...}) */
    private void sendToWeb(JSONObject result) {
        final String js = "window.__androidPosResult && window.__androidPosResult(" + result + ");";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        try {
            JSONObject r = new JSONObject();
            Bundle extras = data != null ? data.getExtras() : null;
            if (requestCode == REQ_PAY || requestCode == REQ_LOGIN || requestCode == REQ_READER) {
                r.put("type", requestCode == REQ_PAY ? "pay" : requestCode == REQ_LOGIN ? "login" : "reader");
                if (extras != null) {
                    r.put("resultCode", extras.getInt(SumUpAPI.Response.RESULT_CODE, -1));
                    r.put("message", extras.getString(SumUpAPI.Response.MESSAGE, ""));
                    r.put("txCode", extras.getString(SumUpAPI.Response.TX_CODE, ""));
                } else {
                    // Keine Rückgabe (z. B. App im Hintergrund beendet): Status unklar
                    r.put("resultCode", requestCode == REQ_PAY ? 15 : -1);
                    r.put("message", "");
                }
                if (requestCode == REQ_LOGIN || requestCode == REQ_READER) {
                    try { SumUpAPI.prepareForCheckout(); } catch (Exception ignored) { }
                }
                sendToWeb(r);
            } else if (requestCode == REQ_SAVE_FILE) {
                r.put("type", "file");
                boolean ok = false;
                if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingFileContent != null) {
                    try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                        if (out != null) {
                            out.write(pendingFileContent.getBytes(StandardCharsets.UTF_8));
                            ok = true;
                        }
                    }
                }
                pendingFileContent = null;
                r.put("ok", ok);
                if (ok) Toast.makeText(this, "Datei gespeichert", Toast.LENGTH_SHORT).show();
                sendToWeb(r);
            }
        } catch (Exception e) {
            Toast.makeText(this, "Fehler: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    /** Wird aus JavaScript als window.AndroidPOS aufgerufen. */
    /** Letzten Absturz anzeigen (mit Kopieren), damit man den Fehler schicken kann */
    private void showCrashIfAny() {
        SharedPreferences p = getSharedPreferences("kasse", MODE_PRIVATE);
        final String crash = p.getString("lastCrash", "");
        if (crash.isEmpty()) return;
        android.widget.TextView tv = new android.widget.TextView(this);
        tv.setText(crash);
        tv.setTextIsSelectable(true);
        tv.setTextSize(11);
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        tv.setPadding(pad, pad / 2, pad, 0);
        android.widget.ScrollView sv = new android.widget.ScrollView(this);
        sv.addView(tv);
        new android.app.AlertDialog.Builder(this)
            .setTitle("Die App ist abgestürzt")
            .setView(sv)
            .setPositiveButton("Kopieren", (d, w) -> {
                android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("Absturz", crash));
                Toast.makeText(this, "Kopiert – bitte schicken", Toast.LENGTH_LONG).show();
                p.edit().remove("lastCrash").apply();
            })
            .setNegativeButton("Schließen", (d, w) -> p.edit().remove("lastCrash").apply())
            .show();
    }

    private class Bridge {

        @JavascriptInterface
        public String info() {
            JSONObject o = new JSONObject();
            try {
                boolean loggedIn = SumUpAPI.isLoggedIn();
                o.put("app", true);
                o.put("version", BuildConfig.VERSION_NAME);
                o.put("packageName", getPackageName());
                o.put("versionName", BuildConfig.VERSION_NAME);
                String crash = prefs.getString("lastCrash", "");
                if (!crash.isEmpty()) o.put("lastCrash", crash);
                String k = affiliateKey();
                if (k != null && k.length() > 8) o.put("affiliateHint", k.substring(0, 6) + "…" + k.substring(k.length() - 4));
                android.location.LocationManager lm = (android.location.LocationManager) getSystemService(Context.LOCATION_SERVICE);
                if (lm != null && Build.VERSION.SDK_INT >= 28) o.put("locationOn", lm.isLocationEnabled());
                org.json.JSONArray missing = new org.json.JSONArray();
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) missing.put("Standort");
                if (Build.VERSION.SDK_INT >= 31 && checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) missing.put("Bluetooth");
                o.put("missingPermissions", missing);
                String pa = prefs.getString(KEY_PRINTER, "");
                if (!pa.isEmpty()) {
                    JSONObject pr = new JSONObject();
                    pr.put("address", pa);
                    pr.put("name", prefs.getString(KEY_PRINTER_NAME, pa));
                    pr.put("cols", prefs.getInt(KEY_PRINTER_COLS, 32));
                    pr.put("charset", prefs.getString(KEY_PRINTER_CHARSET, "cp437"));
                    o.put("printer", pr);
                }
                o.put("loggedIn", loggedIn);
                o.put("readerConnected", SumUpAPI.isCardReaderConnected());
                String key = affiliateKey();
                o.put("affiliateSet", key != null && !key.isEmpty());
                o.put("affiliateFromBuild", BuildConfig.SUMUP_AFFILIATE_KEY != null && !BuildConfig.SUMUP_AFFILIATE_KEY.isEmpty());
                o.put("affiliateKey", BuildConfig.SUMUP_AFFILIATE_KEY.isEmpty() ? prefs.getString(KEY_AFFILIATE, "") : "");
                o.put("serverUrl", prefs.getString(KEY_SERVER, ""));
            } catch (Exception e) {
                try { o.put("error", e.getMessage()); } catch (Exception ignored) { }
            }
            return o.toString();
        }

        @JavascriptInterface
        public void login() {
            if (!bridgeAllowed()) return;
            runOnUiThread(() -> {
                String key = affiliateKey();
                if (key == null || key.isEmpty()) {
                    Toast.makeText(MainActivity.this, "Bitte zuerst den Affiliate Key eintragen", Toast.LENGTH_LONG).show();
                    return;
                }
                try {
                    SumUpLogin login = SumUpLogin.builder(key.trim()).build();
                    SumUpAPI.openLoginActivity(MainActivity.this, login, REQ_LOGIN);
                } catch (Exception e) {
                    try {
                        JSONObject r = new JSONObject();
                        r.put("type", "login");
                        r.put("resultCode", 4);
                        r.put("message", "Anmeldung konnte nicht gestartet werden: " + e);
                        sendToWeb(r);
                    } catch (Exception ignored) { }
                }
            });
        }

        @JavascriptInterface
        public void logout() {
            if (!bridgeAllowed()) return;
            runOnUiThread(SumUpAPI::logout);
        }

        @JavascriptInterface
        public void readerSettings() {
            if (!bridgeAllowed()) return;
            runOnUiThread(() -> SumUpAPI.openCardReaderPage(MainActivity.this, REQ_READER));
        }

        /** json: {amount: Cent, currency: "EUR", title: "...", foreignId: "..."} */
        @JavascriptInterface
        public void pay(String json) {
            if (!bridgeAllowed()) return;
            runOnUiThread(() -> {
                try {
                    JSONObject p = new JSONObject(json);
                    BigDecimal total = BigDecimal.valueOf(p.getLong("amount")).movePointLeft(2);
                    SumUpPayment payment = SumUpPayment.builder()
                            .total(total)
                            .currency(SumUpPayment.Currency.valueOf(p.optString("currency", "EUR")))
                            .title(p.optString("title", "Kasse"))
                            .foreignTransactionId(p.getString("foreignId"))
                            .skipSuccessScreen()
                            .build();
                    SumUpAPI.checkout(MainActivity.this, payment, REQ_PAY);
                } catch (Exception e) {
                    try {
                        JSONObject r = new JSONObject();
                        r.put("type", "pay");
                        r.put("resultCode", 4);
                        r.put("message", "Zahlung konnte nicht gestartet werden: " + e.getMessage());
                        sendToWeb(r);
                    } catch (Exception ignored) { }
                }
            });
        }

        @JavascriptInterface
        public void print() {
            if (!bridgeAllowed()) return;
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (pm == null) return;
                pm.print("Kassenbeleg", web.createPrintDocumentAdapter("Kassenbeleg"),
                        new PrintAttributes.Builder().build());
            });
        }

        @JavascriptInterface
        public void saveFile(String fileName, String mime, String content) {
            if (!bridgeAllowed()) return;
            runOnUiThread(() -> {
                pendingFileContent = content;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime == null || mime.isEmpty() ? "text/plain" : mime);
                i.putExtra(Intent.EXTRA_TITLE, fileName);
                try {
                    startActivityForResult(i, REQ_SAVE_FILE);
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this, "Speichern nicht möglich", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void setServerUrl(String url) {
            if (!bridgeAllowed()) return;
            String clean = url == null ? "" : url.trim().replaceAll("/+$", "");
            if (!clean.isEmpty() && !clean.matches("(?i)^https?://\\S+$")) return;
            prefs.edit().putString(KEY_SERVER, clean).apply();
            runOnUiThread(() -> web.loadUrl(startUrl()));
        }

        @JavascriptInterface
        public void setAffiliateKey(String key) {
            if (!bridgeAllowed()) return;
            prefs.edit().putString(KEY_AFFILIATE, key == null ? "" : key.trim()).apply();
        }

        // ---------- Bluetooth-Bondrucker ----------
        /** Gekoppelte Bluetooth-Geräte als JSON: {devices:[...]} oder {error:"..."} */
        @JavascriptInterface
        public String btPrinters() {
            JSONObject o = new JSONObject();
            try {
                if (!bridgeAllowed()) throw new Exception("nicht erlaubt");
                if (Build.VERSION.SDK_INT >= 31 && checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN}, REQ_PERMISSIONS));
                    throw new Exception("Bitte Bluetooth-Berechtigung („Geräte in der Nähe“) erlauben und erneut suchen");
                }
                o.put("devices", BtPrinter.paired(MainActivity.this));
            } catch (Exception e) {
                try { o.put("error", e.getMessage()); } catch (Exception ignored) { }
            }
            return o.toString();
        }

        @JavascriptInterface
        public void btSelect(String address, String name, int cols, String charset) {
            if (!bridgeAllowed()) return;
            SharedPreferences.Editor ed = prefs.edit();
            if (address == null || address.isEmpty()) ed.remove(KEY_PRINTER).remove(KEY_PRINTER_NAME);
            else ed.putString(KEY_PRINTER, address).putString(KEY_PRINTER_NAME, name == null ? address : name);
            ed.putInt(KEY_PRINTER_COLS, cols == 48 ? 48 : 32);
            ed.putString(KEY_PRINTER_CHARSET, "cp858".equals(charset) ? "cp858" : "cp437");
            ed.apply();
        }

        /** Druckauftrag (JSON, siehe BtPrinter) an den gewählten Drucker; Ergebnis kommt als {type:"print"} zurück */
        @JavascriptInterface
        public void btPrint(String json) {
            if (!bridgeAllowed()) return;
            final String address = prefs.getString(KEY_PRINTER, "");
            final String charset = prefs.getString(KEY_PRINTER_CHARSET, "cp437");
            printQueue.execute(() -> {
                JSONObject r = new JSONObject();
                try {
                    r.put("type", "print");
                    if (address.isEmpty()) throw new Exception("Kein Bondrucker ausgewählt");
                    BtPrinter.print(MainActivity.this, address, charset, new JSONObject(json));
                    r.put("ok", true);
                } catch (Exception e) {
                    try { r.put("ok", false); r.put("message", e.getMessage()); } catch (Exception ignored) { }
                }
                sendToWeb(r);
            });
        }

        /** Barcode scannen (Google Code Scanner); Ergebnis kommt als {type:"scan", code} bzw. {cancelled:true} zurück */
        @JavascriptInterface
        public void scanBarcode() {
            if (!bridgeAllowed()) return;
            runOnUiThread(() -> {
                try {
                    com.google.mlkit.vision.codescanner.GmsBarcodeScanning.getClient(MainActivity.this)
                        .startScan()
                        .addOnSuccessListener(b -> {
                            JSONObject r = new JSONObject();
                            try { r.put("type", "scan"); r.put("code", b.getRawValue() == null ? "" : b.getRawValue()); } catch (Exception ignored) { }
                            sendToWeb(r);
                        })
                        .addOnCanceledListener(() -> {
                            JSONObject r = new JSONObject();
                            try { r.put("type", "scan"); r.put("cancelled", true); } catch (Exception ignored) { }
                            sendToWeb(r);
                        })
                        .addOnFailureListener(e -> {
                            JSONObject r = new JSONObject();
                            try { r.put("type", "scan"); r.put("message", "Scanner nicht verfügbar (Google Play-Dienste nötig): " + e.getMessage()); } catch (Exception ignored) { }
                            sendToWeb(r);
                        });
                } catch (Throwable t) {
                    JSONObject r = new JSONObject();
                    try { r.put("type", "scan"); r.put("message", "Scanner nicht verfügbar: " + t.getMessage()); } catch (Exception ignored) { }
                    sendToWeb(r);
                }
            });
        }

        /** Akkustand für den Akku-Wächter: {level:0-100, charging:true/false} */
        @JavascriptInterface
        public String battery() {
            JSONObject o = new JSONObject();
            try {
                Intent b = registerReceiver(null, new android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (b != null) {
                    int level = b.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1), scale = b.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, -1);
                    int status = b.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1);
                    if (level >= 0 && scale > 0) o.put("level", Math.round(level * 100f / scale));
                    o.put("charging", status == android.os.BatteryManager.BATTERY_STATUS_CHARGING || status == android.os.BatteryManager.BATTERY_STATUS_FULL);
                }
            } catch (Exception ignored) { }
            return o.toString();
        }

        @JavascriptInterface
        public void clearCrash() {
            if (!bridgeAllowed()) return;
            prefs.edit().remove("lastCrash").apply();
        }

        @JavascriptInterface
        public void openBluetoothSettings() {
            if (!bridgeAllowed()) return;
            runOnUiThread(() -> {
                try { startActivity(new Intent(android.provider.Settings.ACTION_BLUETOOTH_SETTINGS)); }
                catch (Exception e) { Toast.makeText(MainActivity.this, "Bluetooth-Einstellungen nicht verfügbar", Toast.LENGTH_SHORT).show(); }
            });
        }
    }
}
