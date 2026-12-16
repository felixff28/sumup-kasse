package de.kasse.app;

import android.app.Application;
import android.content.SharedPreferences;

import com.sumup.reader.sdk.api.SumUpState;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class KasseApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        // Absturz merken, damit er beim nächsten Start angezeigt (und uns geschickt) werden kann
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, e) -> {
            try {
                StringWriter sw = new StringWriter();
                e.printStackTrace(new PrintWriter(sw));
                String trace = sw.toString();
                if (trace.length() > 6000) trace = trace.substring(0, 6000);
                String when = new SimpleDateFormat("dd.MM. HH:mm:ss", Locale.GERMANY).format(new Date());
                SharedPreferences p = getSharedPreferences("kasse", MODE_PRIVATE);
                p.edit().putString("lastCrash", when + " · Version " + BuildConfig.VERSION_NAME + " · Thread " + thread.getName() + "\n" + trace).commit();
            } catch (Throwable ignored) { }
            if (previous != null) previous.uncaughtException(thread, e);
        });
        // SumUp-SDK initialisieren (laut SumUp-Doku im Application.onCreate)
        try {
            SumUpState.init(this);
        } catch (Throwable t) {
            getSharedPreferences("kasse", MODE_PRIVATE).edit().putString("lastCrash", "SumUpState.init fehlgeschlagen\n" + t).commit();
        }
    }
}
