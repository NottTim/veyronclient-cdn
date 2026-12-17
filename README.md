# veyronclient-cdn

Texturen der Veyron-Cosmetics (Capes, Flügel). Cloudflare liefert `public/` unter `https://cdn.veyronclient.net` aus.

## Cape oder Flügel hinzufügen / ändern

1. **Ordner** `cosmetics-src/<id>/` anlegen (`<id>` = klein, mit `_`, z. B. `veyron_angel_wings`). Zum Ändern einfach die Dateien im
   vorhandenen Ordner ersetzen.
2. **Dateien** in den Ordner:
   - `texture.png` – Seitenverhältnis 2:1: 64x32, 128x64, 256x128 oder 512x256, höchstens 256 KB.
     - **Cape:** normales Minecraft-Cape-Layout.
     - **Flügel:** dieselbe Leinwand, aber nur der **rechte Streifen** zählt: ab x = 46 von 64 (bei 512x256 ab x = 368, also
       144 x 256 Pixel). Der Rest bleibt durchsichtig. Am einfachsten `cosmetics-src/veyron_test_wings/texture.png` kopieren und
       übermalen.
   - `preview.png` – Bild für die Karte im Launcher (z. B. 256x256).
   - `meta.json`, z. B.:
     ```json
     { "id": "veyron_angel_wings", "type": "wings", "name": "Angel Wings", "public": false, "price": 0, "rev": 1 }
     ```
     `"type"` ist `"cape"` oder `"wings"`.
   - Nur Capes, optional animiert: `animation.png` (die Cape-Vorderseite pro Frame, untereinander) und in `meta.json`
     `"animation": { "frames": 16, "fps": 10 }`.
3. **Bauen:** `node tools/build-index.mjs` – legt die Dateien unter `public/cosmetics/<id>/` an.
   Achtung: das schreibt `catalog.full.json` komplett neu. Wenn du den Katalog per Hand bearbeitet hast (Preise, public), nimm
   aus der neuen Datei nur den Eintrag deines neuen Cosmetics und füge ihn in deine alte Version ein.
4. **Hochladen:** Branch committen + pushen, PR mergen – Cloudflare deployt `public/` von selbst.
5. **In die API + verschenken** (braucht den Owner-Key, liegt nur auf deinem PC), im Ordner `Veyron.Api`:
   ```
   set VEYRON_COS_ADMIN_KEY_FILE=C:\Users\leonr\veyron-cos-admin.key
   node tools\veyron-admin.mjs catalog <Pfad>\catalog.full.json veyron_angel_wings
   node tools\veyron-admin.mjs grant zqwhw veyron_angel_wings
   ```
   (`catalog` ohne id lädt alle Einträge hoch, automatisch in Teilen.)

Ausrüsten geht danach im Launcher unter Cosmetics (Tab Cape bzw. Flügel). Andere sehen es ab ihrem nächsten Treffen mit dir
(das Spiel baut den Skin beim Betreten einer Welt / wenn ein Spieler erscheint).

**Flügel-Form:** Die Form (das 3D-Modell) ist für alle Flügel gleich und steckt im Launcher
(`Veyron.Launcher/Assets/CapePhysics/models/entity/cape.geo.json`, Bones `veyron_*`). Eine neue Form = neue Launcher-Version.
