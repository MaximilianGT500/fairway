# Signing in

A password is enough to use Fairway. A passkey, a second factor or a service where you already have an account make it safer and more convenient. You set all of that up under **Konto**, which opens with a click on your name. The interface itself is in German, so this guide names the buttons as they appear.

- [Passkeys](#passkeys)
- [Second factor](#second-factor)
- [With GitHub, Google, Discord or your own service](#with-github-google-discord-or-your-own-service)
- [Signed-in devices](#signed-in-devices)
- [If something does not work](#if-something-does-not-work)

## Passkeys

With a passkey you sign in by fingerprint, face or PIN. It is only valid for the address where you created it, so a fake site cannot catch it. A code is no longer needed after that, because the passkey already checks device and person.

1. Open Fairway at its [own domain with HTTPS](installation.md#the-interface-at-a-domain-of-its-own) or at `http://localhost:8098`. Browsers do not allow passkeys at an IP address.
2. Under **Konto**, click **Passkey anlegen** and follow your device.
3. Next time, choose **Mit Passkey**.

It is best to create two, for example on your phone and on a security key. If Fairway gets a different domain later, you need new ones. Your password stays valid.

## Second factor

After the password, Fairway then asks for six digits from an app such as Aegis, 2FAS or your password manager.

1. Under **Konto**, click **Einschalten** next to **Zweiter Faktor**.
2. Scan the QR code with the app and enter the six digits.
3. Save the eight backup codes. Each is valid once, in case your phone is gone. Fairway shows them only now.

Every account decides this for itself. Those who may manage see under **Einstellungen › Zugänge** who has the second factor switched on, and can reset it.

## With GitHub, Google, Discord or your own service

Any service that speaks OpenID Connect works, for example Authentik, Keycloak, Pocket ID or Microsoft Entra.

1. Open **Einstellungen › Anmelden über andere Dienste** and click **Anbieter anlegen**. The return address (**Rückkehradresse**) is shown there.
2. Create an application at the provider and enter the return address as callback or redirect URI:

   | Provider       | Where                                                                                             |
   | -------------- | ------------------------------------------------------------------------------------------------- |
   | GitHub         | [Developer settings › OAuth Apps](https://github.com/settings/developers)                         |
   | Google         | [Cloud Console › Credentials](https://console.cloud.google.com/apis/credentials), web application |
   | Discord        | [Developer Portal › OAuth2](https://discord.com/developers/applications)                          |
   | OpenID Connect | In the administration of your service, as a web application with a client secret                  |

3. Enter the client ID and the client secret in Fairway. For OpenID Connect, add the address of the provider, the issuer.
4. Under **Konto**, click **Verbinden** next to the provider.

After that the button is on the sign-in page. Only people who already have an account in Fairway and have connected it get in. New accounts are never created this way.

With **Gleiche E-Mail von selbst verbinden** the fourth step is not needed: whoever has the verified e-mail of an account at the provider is connected when signing in for the first time. Only switch this on if no strangers can create accounts at the provider, or if you trust it with e-mail addresses.

If the second factor is on, Fairway asks for it here too.

## Signed-in devices

Under **Konto** you see where you are signed in, with browser, address and how you got in. You sign out single devices there, or all others at once. Signing in lasts 30 days.

If you change something about how you sign in and your session is older than 15 minutes, Fairway asks for your password or passkey again.

## If something does not work

- **Phone and backup codes gone**: `sudo fairway second emi@example.com` switches off the second factor on the server. After that the password is enough.
- **Forgotten password**: `sudo fairway password emi@example.com` sets a new one.
- **The button for passkeys is missing**: Fairway is open without HTTPS or at an IP address.
- **The provider reports a wrong redirect URI**: It has to be entered exactly as Fairway shows it. It changes if you open Fairway at another address.
- **“Zu diesem Konto gehört kein Zugang”**: No account is connected yet. Sign in with your password and connect the provider under **Konto**.
- **“Der Anbieter hat die Anmeldung nicht bestätigt”**: The provider did not confirm it. `sudo fairway logs` shows the reason. Often the client secret is wrong.
