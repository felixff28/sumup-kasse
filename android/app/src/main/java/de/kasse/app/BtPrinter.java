package de.kasse.app;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.util.Set;
import java.util.UUID;

/**
 * Bluetooth-Bondrucker (ESC/POS über Bluetooth Classic / SPP), wie ihn die meisten
 * günstigen 58-mm- und 80-mm-Thermodrucker verwenden.
 *
 * Druckauftrag (JSON): {"lines":[{"text":"…","align":"l|c|r","bold":true,"big":true,"huge":true}, {"feed":2}], "cut":true}
 */
final class BtPrinter {
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    private BtPrinter() { }

    private static BluetoothAdapter adapter(Context ctx) {
        BluetoothManager bm = (BluetoothManager) ctx.getSystemService(Context.BLUETOOTH_SERVICE);
        return bm != null ? bm.getAdapter() : null;
    }

    /** Gekoppelte Geräte (Drucker werden vorne einsortiert). */
    @SuppressLint("MissingPermission")
    static JSONArray paired(Context ctx) throws Exception {
        JSONArray arr = new JSONArray();
        BluetoothAdapter a = adapter(ctx);
        if (a == null) throw new Exception("Dieses Gerät hat kein Bluetooth");
        if (!a.isEnabled()) throw new Exception("Bluetooth ist ausgeschaltet");
        Set<BluetoothDevice> devices = a.getBondedDevices();
        JSONArray rest = new JSONArray();
        for (BluetoothDevice d : devices) {
            JSONObject o = new JSONObject();
            String name = d.getName() == null ? d.getAddress() : d.getName();
            boolean printer = false;
            try {
                // Geräteklasse „Imaging/Printer“ oder typischer Name
                printer = d.getBluetoothClass() != null && d.getBluetoothClass().getMajorDeviceClass() == 0x0600;
            } catch (Exception ignored) { }
            String n = name.toLowerCase();
            if (n.contains("print") || n.contains("pos") || n.contains("pt-") || n.contains("mtp") || n.contains("xp-")
                    || n.contains("rpp") || n.contains("bt-") || n.contains("thermal") || n.contains("58") || n.contains("80")) printer = true;
            o.put("name", name);
            o.put("address", d.getAddress());
            o.put("printer", printer);
            if (printer) arr.put(o); else rest.put(o);
        }
        for (int i = 0; i < rest.length(); i++) arr.put(rest.get(i));
        return arr;
    }

    /** Sendet einen Druckauftrag. Läuft im Hintergrund-Thread. */
    @SuppressLint("MissingPermission")
    static void print(Context ctx, String address, String charset, JSONObject job) throws Exception {
        BluetoothAdapter a = adapter(ctx);
        if (a == null || !a.isEnabled()) throw new Exception("Bluetooth ist ausgeschaltet");
        BluetoothDevice dev = a.getRemoteDevice(address);
        try { a.cancelDiscovery(); } catch (Exception ignored) { }
        byte[] data = encode(job, charset);
        BluetoothSocket socket = null;
        try {
            socket = dev.createRfcommSocketToServiceRecord(SPP);
            try {
                socket.connect();
            } catch (Exception first) {
                // Viele günstige Drucker brauchen den Kanal 1 direkt
                try { socket.close(); } catch (Exception ignored) { }
                Method m = dev.getClass().getMethod("createRfcommSocket", int.class);
                socket = (BluetoothSocket) m.invoke(dev, 1);
                socket.connect();
            }
            OutputStream out = socket.getOutputStream();
            // in Stücken senden, damit kleine Druckerpuffer nicht überlaufen
            for (int i = 0; i < data.length; i += 512) {
                out.write(data, i, Math.min(512, data.length - i));
                out.flush();
                Thread.sleep(20);
            }
            Thread.sleep(400);
        } catch (SecurityException e) {
            throw new Exception("Bluetooth-Berechtigung fehlt (App-Einstellungen → Berechtigungen → Geräte in der Nähe)");
        } catch (Exception e) {
            throw new Exception("Drucker nicht erreichbar – eingeschaltet und in der Nähe? (" + e.getMessage() + ")");
        } finally {
            if (socket != null) try { socket.close(); } catch (Exception ignored) { }
        }
    }

    static byte[] encode(JSONObject job, String charset) throws Exception {
        boolean cp858 = "cp858".equals(charset);
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        b.write(new byte[]{0x1B, 0x40});                 // ESC @  Initialisieren
        b.write(new byte[]{0x1B, 0x74, (byte) (cp858 ? 19 : 0)}); // ESC t  Codepage 858 bzw. 437
        JSONArray lines = job.optJSONArray("lines");
        if (lines != null) {
            for (int i = 0; i < lines.length(); i++) {
                JSONObject l = lines.getJSONObject(i);
                if (l.has("feed")) { b.write(new byte[]{0x1B, 0x64, (byte) Math.max(0, Math.min(10, l.getInt("feed")))}); continue; }
                if (l.has("qr")) { qr(b, l.getString("qr")); continue; }
                String align = l.optString("align", "l");
                b.write(new byte[]{0x1B, 0x61, (byte) ("c".equals(align) ? 1 : "r".equals(align) ? 2 : 0)});
                b.write(new byte[]{0x1B, 0x45, (byte) (l.optBoolean("bold") ? 1 : 0)});
                // GS ! : Zeichengröße (0x11 = doppelt, 0x33 = vierfach für die Abholnummer)
                b.write(new byte[]{0x1D, 0x21, (byte) (l.optBoolean("huge") ? 0x33 : l.optBoolean("big") ? 0x11 : 0x00)});
                b.write(text(l.optString("text", ""), cp858));
                b.write(0x0A);
            }
        }
        b.write(new byte[]{0x1D, 0x21, 0x00, 0x1B, 0x45, 0x00, 0x1B, 0x61, 0x00});
        b.write(new byte[]{0x1B, 0x64, (byte) job.optInt("feedEnd", 4)});
        if (job.optBoolean("cut", true)) b.write(new byte[]{0x1D, 0x56, 0x42, 0x00}); // Teilschnitt (ohne Messer ignoriert)
        return b.toByteArray();
    }

    /** QR-Code (ESC/POS „GS ( k“, Modell 2, Fehlerkorrektur M), zentriert */
    private static void qr(ByteArrayOutputStream b, String data) throws Exception {
        byte[] d = data.getBytes("US-ASCII");
        int len = d.length + 3;
        b.write(new byte[]{0x1B, 0x61, 1});
        b.write(new byte[]{0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00});
        b.write(new byte[]{0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, 0x07});
        b.write(new byte[]{0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, 0x31});
        b.write(new byte[]{0x1D, 0x28, 0x6B, (byte) (len & 0xFF), (byte) ((len >> 8) & 0xFF), 0x31, 0x50, 0x30});
        b.write(d);
        b.write(new byte[]{0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30});
        b.write(0x0A);
        b.write(new byte[]{0x1B, 0x61, 0});
    }

    /** Text in Codepage 437/858 umwandeln (deutsche Umlaute, €). */
    static byte[] text(String s, boolean cp858) {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= 0x20 && c < 0x7F) { b.write(c); continue; }
            switch (c) {
                case 'ä': b.write(0x84); break;
                case 'ö': b.write(0x94); break;
                case 'ü': b.write(0x81); break;
                case 'Ä': b.write(0x8E); break;
                case 'Ö': b.write(0x99); break;
                case 'Ü': b.write(0x9A); break;
                case 'ß': b.write(0xE1); break;
                case 'é': b.write(0x82); break;
                case 'è': b.write(0x8A); break;
                case 'à': b.write(0x85); break;
                case 'ç': b.write(0x87); break;
                case '°': b.write(0xF8); break;
                case '½': b.write(0xAB); break;
                case '€': if (cp858) b.write(0xD5); else writeAscii(b, "EUR"); break;
                case ' ': b.write(' '); break;
                case '–': case '—': case '−': b.write('-'); break;
                case '„': case '“': case '”': b.write('"'); break;
                case '‚': case '‘': case '’': b.write('\''); break;
                case '…': writeAscii(b, "..."); break;
                case '×': b.write('x'); break;
                case '·': case '•': b.write(cp858 ? 0xFA : '.'); break;
                case '≈': b.write('~'); break;
                case '♥': writeAscii(b, "<3"); break;
                case '✓': b.write('*'); break;
                case '☐': writeAscii(b, "[ ]"); break;
                default: b.write('?');
            }
        }
        return b.toByteArray();
    }

    private static void writeAscii(ByteArrayOutputStream b, String s) {
        for (int i = 0; i < s.length(); i++) b.write(s.charAt(i));
    }
}
