# veyronclient-cdn

Cape-Dateien für Veyron, ausgeliefert unter `https://cdn.veyronclient.net`.

- `public/`: alles, was online ist. Die Dateinamen sind der sha256 des Inhalts, deshalb Dateien dort nie von Hand ändern oder umbenennen.
- `catalog.full.json`: Liste aller Capes. Name, Preis und `public` werden hier geändert.

## Cape hinzufügen oder ändern

1. Ordner außerhalb des Repos anlegen, Name = Cape-ID. Inhalt: `meta.json`, `texture.png`, optional `preview.png`, `model.geo.json`, `animation.png`.
2. `node tools/build-index.mjs <Pfad zum Ordner>`
3. Änderungen committen und einen Pull Request öffnen.

Nach Änderungen an `catalog.full.json` einmal `node tools/build-index.mjs` ausführen: Das prüft alle Dateien und schreibt `public/cosmetics/index.json` neu.
