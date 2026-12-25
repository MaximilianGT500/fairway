# Anmeldung

Ein Passwort reicht, um Fairway zu benutzen. Sicherer und bequemer wird es mit einem Passkey, einem zweiten Faktor oder einem Dienst, bei dem du schon ein Konto hast. Alles davon stellst du unter **Konto** ein, das öffnest du mit einem Klick auf deinen Namen.

- [Passkeys](#passkeys)
- [Zweiter Faktor](#zweiter-faktor)
- [Über GitHub, Google, Discord oder deinen eigenen Dienst](#über-github-google-discord-oder-deinen-eigenen-dienst)
- [Angemeldete Geräte](#angemeldete-geräte)
- [Wenn etwas nicht klappt](#wenn-etwas-nicht-klappt)

## Passkeys

Mit einem Passkey meldest du dich per Fingerabdruck, Gesicht oder PIN an. Er gilt nur für die Adresse, unter der du ihn angelegt hast, eine gefälschte Seite kann ihn also nicht abfangen. Ein Code ist danach nicht mehr nötig, denn der Passkey prüft schon Gerät und Person.

1. Öffne Fairway unter seiner [eigenen Domain mit HTTPS](installation.md#oberfläche-über-eine-eigene-domain) oder über `http://localhost:8098`. Unter einer IP-Adresse erlauben Browser keine Passkeys.
2. Klick unter **Konto** auf **Passkey anlegen** und folg deinem Gerät.
3. Beim nächsten Mal wählst du **Mit Passkey**.

Leg am besten zwei an, zum Beispiel auf dem Handy und auf einem Sicherheitsschlüssel. Bekommt Fairway später eine andere Domain, brauchst du neue. Dein Passwort gilt weiter.

## Zweiter Faktor

Nach dem Passwort fragt Fairway dann nach sechs Ziffern aus einer App wie Aegis, 2FAS oder deinem Passwortmanager.

1. Klick unter **Konto** bei **Zweiter Faktor** auf **Einschalten**.
2. Lies den QR-Code mit der App ein und gib die sechs Ziffern ein.
3. Sicher die acht Ersatzcodes. Jeder gilt einmal, falls dein Handy weg ist. Fairway zeigt sie nur jetzt.

Jeder Zugang entscheidet das für sich. Wer verwalten darf, sieht unter **Einstellungen › Zugänge**, bei wem der zweite Faktor an ist, und kann ihn zurücksetzen.

## Über GitHub, Google, Discord oder deinen eigenen Dienst

Mit OpenID Connect geht jeder Dienst, der es spricht, zum Beispiel Authentik, Keycloak, Pocket ID oder Microsoft Entra.

1. Öffne **Einstellungen › Anmelden über andere Dienste** und klick auf **Anbieter anlegen**. Dort steht die Rückkehradresse.
2. Leg beim Anbieter eine Anwendung an und trag die Rückkehradresse als Callback oder Redirect-URI ein:

   | Anbieter       | Wo                                                                                              |
   | -------------- | ----------------------------------------------------------------------------------------------- |
   | GitHub         | [Developer settings › OAuth Apps](https://github.com/settings/developers)                       |
   | Google         | [Cloud Console › Anmeldedaten](https://console.cloud.google.com/apis/credentials), Webanwendung |
   | Discord        | [Developer Portal › OAuth2](https://discord.com/developers/applications)                        |
   | OpenID Connect | In der Verwaltung deines Dienstes, als Webanwendung mit Client-Secret                           |

3. Trag Client-ID und Client-Secret in Fairway ein. Bei OpenID Connect kommt die Adresse des Anbieters dazu, der Issuer.
4. Klick unter **Konto** bei dem Anbieter auf **Verbinden**.

Danach steht der Knopf auf der Anmeldeseite. Hinein kommt nur, wer in Fairway schon einen Zugang hat und ihn verbunden hat. Neue Zugänge entstehen so nie.

Mit **Gleiche E-Mail von selbst verbinden** entfällt der vierte Schritt: Wer beim Anbieter die bestätigte E-Mail eines Zugangs hat, wird beim ersten Anmelden verbunden. Schalt das nur ein, wenn beim Anbieter niemand Fremdes Konten anlegen kann oder du ihm bei E-Mail-Adressen vertraust.

Ist der zweite Faktor an, fragt Fairway auch hier danach.

## Angemeldete Geräte

Unter **Konto** siehst du, wo du angemeldet bist, mit Browser, Adresse und wie du hineingekommen bist. Einzelne Geräte meldest du dort ab, oder alle anderen auf einmal. Eine Anmeldung gilt 30 Tage.

Änderst du etwas an deiner Anmeldung und ist sie älter als 15 Minuten, fragt Fairway noch einmal nach deinem Passwort oder Passkey.

## Wenn etwas nicht klappt

- **Handy und Ersatzcodes weg**: `sudo fairway second emi@example.com` schaltet den zweiten Faktor auf dem Server aus. Danach reicht das Passwort.
- **Passwort vergessen**: `sudo fairway password emi@example.com` setzt ein neues.
- **Der Knopf für Passkeys fehlt**: Fairway ist ohne HTTPS oder unter einer IP-Adresse geöffnet.
- **Der Anbieter meldet eine falsche Redirect-URI**: Sie muss genau so eingetragen sein, wie Fairway sie zeigt. Öffnest du Fairway unter einer anderen Adresse, ändert sie sich.
- **„Zu diesem Konto gehört kein Zugang“**: Melde dich mit Passwort an und verbinde den Anbieter unter **Konto**.
- **„Der Anbieter hat die Anmeldung nicht bestätigt“**: `sudo fairway logs` zeigt den Grund. Oft stimmt das Client-Secret nicht.
