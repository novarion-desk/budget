# EODHD-Vermittler (Cloudflare Worker)

Der Browser darf eodhd.com nicht direkt abfragen (CORS). Dieser kleine Worker leitet nur drei erlaubte Abfragen weiter und fügt die CORS-Header hinzu.

## Einrichten (einmalig, im eigenen Cloudflare-Konto)
1. Auf dash.cloudflare.com anmelden (Gratis-Konto reicht), links «Workers & Pages» → «Create» → «Create Worker».
2. Name z. B. `eodhd-proxy`, «Deploy». Dann «Edit code».
3. Den ganzen Inhalt von `worker/eodhd-proxy.js` einfügen (alten Text ersetzen), «Deploy».
4. «Settings» → «Variables and Secrets» → «Add»: Typ Text, Name `ALLOWED_ORIGIN`, Wert `https://novarion-desk.github.io` (ohne Schrägstrich am Ende), «Deploy».
5. Die Adresse des Workers kopieren (`https://eodhd-proxy.<name>.workers.dev`).
6. In der App: Mehr → Einstellungen → Aktienkurse (EODHD) → «Schlüssel ändern» → «Worker-Adresse» einfügen → Speichern → «Verbindung testen».

Der Schlüssel liegt nur in der App (localStorage) und wird bei jeder Abfrage im Header `x-eod-key` mitgeschickt. Der Worker speichert und protokolliert ihn nicht. Der Gratis-Plan von Cloudflare erlaubt 100'000 Abfragen pro Tag.

## Aktualisieren
Ändert sich `worker/eodhd-proxy.js` (z. B. neue erlaubte Pfade), im Cloudflare-Worker «Edit code» öffnen, den ganzen neuen Code einfügen und «Deploy» drücken. Die Variable `ALLOWED_ORIGIN` bleibt erhalten.
