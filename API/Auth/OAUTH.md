# OAuth setup

WatermelonKatana supports GitHub, Google, and Microsoft sign-in through the existing /api/auth router. OAuth identities are stored separately from user profiles, so multiple providers can be linked to one WatermelonKatana user.

## Render environment variables

Set these variables on the server:

- OAUTH_BASE_URL=https://watermelonkatana.onrender.com
- GITHUB_CLIENT_ID
- GITHUB_CLIENT_SECRET
- GOOGLE_CLIENT_ID
- GOOGLE_CLIENT_SECRET
- MICROSOFT_CLIENT_ID
- MICROSOFT_CLIENT_SECRET

Keep the client secrets private. Do not put them in browser JavaScript or commit them to the repository. JWT_SECRET must also be configured because it signs the existing WatermelonKatana session and the short-lived OAuth transaction cookies.

A provider is available when both its client ID and client secret are configured. Until then, its start endpoint returns HTTP 503.

## Registered callback URLs

Register the exact callback URL for each provider:

- GitHub: https://watermelonkatana.onrender.com/api/auth/oauth/github/callback
- Google: https://watermelonkatana.onrender.com/api/auth/oauth/google/callback
- Microsoft: https://watermelonkatana.onrender.com/api/auth/oauth/microsoft/callback

The same callback path is used for ordinary sign-in and account linking. The OAUTH_BASE_URL origin must match the registered host.

For Microsoft, configure the app registration to support the account types you intend to allow. The current implementation uses the common v2.0 authority and accepts both organizational and personal Microsoft accounts. Register the callback as a Web redirect URI.

## Account behavior

- A provider identity is identified by its immutable provider subject, not by its email address or display name.
- Matching email addresses never automatically merge or link WatermelonKatana accounts.
- A first-time OAuth sign-in asks the person to choose a WatermelonKatana username and accept the Terms of Service.
- OAuth-created accounts may initially have no password. They can set one from Preferences → Connected accounts → Set password.
- An identity already linked to another WatermelonKatana account cannot be linked again.
- A provider can be linked only once to a given WatermelonKatana account.
- The last available sign-in method cannot be disconnected.
- OAuth-only users must set a password before using the existing password-confirmed self-deletion flow.
- Linking and disconnecting require a recent WatermelonKatana sign-in (within ten minutes).

## Database indexes

Database/model/AuthIdentity.js defines unique indexes for (provider, providerUserId) and (userId, provider). Ensure these indexes are created in production. If Mongoose automatic index creation is disabled, create them explicitly.

The user email index is sparse so OAuth-only accounts can exist without an email address. If the production database already has a non-sparse email_1 index, migrate it once during a maintenance window:

    db.users.dropIndex("email_1");
    db.users.createIndex({ email: 1 }, { unique: true, sparse: true });

Check the existing index definition and duplicate email values before running that migration. Do not run it blindly against production.

## Provider notes

GitHub requests read:user and user:email; it uses the stable GitHub user ID and prefers a primary verified email. Google and Microsoft use OpenID Connect authorization-code flow with state, nonce, PKCE, signing-key verification, issuer checks, audience checks, and time-claim validation. Microsoft key issuer and tenant claims are checked as well. GitHub's authorization-code flow also uses PKCE.

Provider callbacks arrive as cross-site top-level GET requests. OAuth uses a separate short-lived, signed SameSite=Lax transaction cookie. The callback then returns a no-store, same-origin handoff page before navigating back into the application. This preserves the ordinary WatermelonKatana JWT cookie's existing SameSite=Strict setting.
