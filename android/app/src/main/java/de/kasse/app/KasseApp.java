package de.kasse.app;

import android.app.Application;

import com.sumup.reader.sdk.api.SumUpState;

public class KasseApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        // SumUp-SDK initialisieren (laut SumUp-Doku im Application.onCreate)
        SumUpState.init(this);
    }
}
