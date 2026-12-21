const crypto = require("crypto");
const Users = require("../../Database/model/Users");
const AuthIdentity = require("../../Database/model/AuthIdentity");
const Profanity = require("../../util/js/censored");
const { issueUserSession } = require("./auth");

const OAUTH_TRANSACTION_AGE = 10 * 60 * 1000;
const OAUTH_REGISTRATION_AGE = 15 * 60 * 1000;
const OAUTH_COOKIE_BASE = "/api/auth/oauth/";
const OIDC_DISCOVERY_URLS = {
  google: "https://accounts.google.com/.well-known/openid-configuration",
  microsoft: "https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration",
};
const PROVIDER_ENV = {
  github: { clientId: "GITHUB_CLIENT_ID", clientSecret: "GITHUB_CLIENT_SECRET" },
  google: { clientId: "GOOGLE_CLIENT_ID", clientSecret: "GOOGLE_CLIENT_SECRET" },
  microsoft: { clientId: "MICROSOFT_CLIENT_ID", clientSecret: "MICROSOFT_CLIENT_SECRET" },
};

const metadataCache = new Map();
const jwksCache = new Map();

function getSigningSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET must be configured before OAuth can be used.");
  return secret;
}

function signPayload(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return encoded + "." + signature;
}

function readSignedPayload(value) {
  if (!value || typeof value !== "string") return null;
  const parts = value.split(".");
  if (parts.length !== 2) return null;

  const expected = Buffer.from(
    crypto.createHmac("sha256", getSigningSecret()).update(parts[0]).digest("base64url")
  );
  const supplied = Buffer.from(parts[1]);
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;

  try {
    return JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function cookieOptions(path, maxAge) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path,
    maxAge,
  };
}

function transactionCookieName(provider) {
  return "wk_oauth_" + provider;
}

function setTransactionCookie(res, provider, payload) {
  const cookiePath = OAUTH_COOKIE_BASE + provider;
  res.cookie(
    transactionCookieName(provider),
    signPayload(payload),
    cookieOptions(cookiePath, OAUTH_TRANSACTION_AGE)
  );
}

function clearTransactionCookie(res, provider) {
  const cookiePath = OAUTH_COOKIE_BASE + provider;
  res.clearCookie(
    transactionCookieName(provider),
    cookieOptions(cookiePath, 0)
  );
}

function getProvider(provider) {
  const credentials = PROVIDER_ENV[provider];
  if (!credentials) return null;

  const clientId = process.env[credentials.clientId];
  const clientSecret = process.env[credentials.clientSecret];
  if (!clientId || !clientSecret) return null;

  return { clientId, clientSecret };
}

function getBaseUrl(req) {
  const configuredUrl = process.env.OAUTH_BASE_URL;
  if (!configuredUrl && process.env.NODE_ENV === "production") {
    throw new Error("OAUTH_BASE_URL must be configured in production.");
  }

  const baseUrl = configuredUrl || (req.protocol + "://" + req.get("host"));
  const url = new URL(baseUrl);
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "")
  ) {
    throw new Error("OAUTH_BASE_URL must be an HTTP(S) origin without credentials, path, query, or fragment.");
  }
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new Error("OAuth requires an HTTPS OAUTH_BASE_URL in production.");
  }
  return url.origin;
}

function getRedirectUri(req, provider) {
  return getBaseUrl(req) + OAUTH_COOKIE_BASE + provider + "/callback";
}

function sanitizeRedirect(value, fallback) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return fallback;
  }
  if (value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return fallback;
  return value;
}

function appendQuery(path, key, value) {
  const separator = path.includes("?") ? "&" : "?";
  return path + separator + encodeURIComponent(key) + "=" + encodeURIComponent(value);
}

function callbackFailureRedirect(transaction, code) {
  const target = transaction.mode === "link" ? "/preferences" : "/login";
  return appendQuery(target, "oauthError", code);
}

function sendSameOriginRedirect(res, destination) {
  const target = sanitizeRedirect(destination, "/");
  const scriptTarget = JSON.stringify(target).replace(/</g, "\\u003c");
  const htmlTarget = target.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  return res.status(200).set({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  }).type("html").send(
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
    "<title>Signing in | WatermelonKatana</title></head><body>" +
    "<p>Continuing to <a href=\"" + htmlTarget + "\">WatermelonKatana</a>…</p>" +
    "<script>window.location.replace(" + scriptTarget + ");</script>" +
    "</body></html>"
  );
}

function clearFormToken(res) {
  if (typeof res.locals.clearCookie === "function") res.locals.clearCookie();
}

async function requestJson(url, options) {
  const response = await fetch(url, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.text();
  let data;

  try {
    data = body ? JSON.parse(body) : {};
  } catch {
    throw new Error("The OAuth provider returned an invalid response.");
  }

  if (!response.ok) {
    const message = data.error_description || data.message || data.error || response.statusText;
    throw new Error("OAuth provider request failed: " + String(message).slice(0, 250));
  }
  return data;
}

async function getOidcMetadata(provider) {
  const discoveryUrl = OIDC_DISCOVERY_URLS[provider];
  if (!discoveryUrl) throw new Error("Unsupported OpenID Connect provider.");

  const cached = metadataCache.get(provider);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const metadata = await requestJson(discoveryUrl);
  if (
    !metadata.authorization_endpoint ||
    !metadata.token_endpoint ||
    !metadata.jwks_uri ||
    !metadata.issuer
  ) {
    throw new Error("The OAuth provider discovery document is incomplete.");
  }
  // Microsoft's tenant-independent discovery document publishes endpoint
  // templates. Use the common authority for the authorization-code exchange.
  if (provider === "microsoft") {
    metadata.authorization_endpoint = metadata.authorization_endpoint.replace(/\{tenant\}/gi, "common");
    metadata.token_endpoint = metadata.token_endpoint.replace(/\{tenant\}/gi, "common");
    metadata.jwks_uri = metadata.jwks_uri.replace(/\{tenant\}/gi, "common");
  }

  metadataCache.set(provider, {
    value: metadata,
    expiresAt: Date.now() + 60 * 60 * 1000,
  });
  return metadata;
}

async function getJwks(url, forceRefresh) {
  const cached = jwksCache.get(url);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) return cached.keys;

  const response = await requestJson(url);
  if (!Array.isArray(response.keys)) throw new Error("The identity provider returned invalid signing keys.");

  jwksCache.set(url, {
    keys: response.keys,
    expiresAt: Date.now() + 60 * 60 * 1000,
  });
  return response.keys;
}

function decodeJwtPart(value) {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
}

async function verifyIdToken(idToken, metadata, clientId, nonce, provider) {
  if (typeof idToken !== "string") throw new Error("The identity provider did not return an ID token.");

  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("The identity provider returned an invalid ID token.");

  const header = decodeJwtPart(parts[0]);
  const claims = decodeJwtPart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new Error("The identity provider used an unsupported token signature.");
  }

  let keys = await getJwks(metadata.jwks_uri, false);
  let signingKey = keys.find(key =>
    key.kid === header.kid &&
    key.kty === "RSA" &&
    key.use === "sig" &&
    (!key.alg || key.alg === "RS256")
  );
  if (!signingKey) {
    keys = await getJwks(metadata.jwks_uri, true);
    signingKey = keys.find(key =>
      key.kid === header.kid &&
      key.kty === "RSA" &&
      key.use === "sig" &&
      (!key.alg || key.alg === "RS256")
    );
  }
  if (!signingKey) throw new Error("The identity provider signing key could not be found.");

  const publicKey = crypto.createPublicKey({ key: signingKey, format: "jwk" });
  const verified = crypto.verify(
    "RSA-SHA256",
    Buffer.from(parts[0] + "." + parts[1]),
    publicKey,
    Buffer.from(parts[2], "base64url")
  );
  if (!verified) throw new Error("The identity provider token signature is invalid.");

  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(clientId)) throw new Error("The identity provider token was issued for another application.");
  if ((audiences.length > 1 || claims.azp) && claims.azp !== clientId) {
    throw new Error("The identity provider token has an invalid authorized presenter.");
  }
  if (!Number.isFinite(claims.exp) || claims.exp <= now) throw new Error("The identity provider token has expired.");
  if (!Number.isFinite(claims.iat) || claims.iat > now + 300) throw new Error("The identity provider token has an invalid issue time.");
  if (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > now)) {
    throw new Error("The identity provider token is not valid yet.");
  }
  if (claims.nonce !== nonce) throw new Error("The identity provider nonce did not match the sign-in request.");
  if (typeof claims.sub !== "string" || !claims.sub) throw new Error("The identity provider token has no subject.");

  if (provider === "google") {
    if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") {
      throw new Error("The Google identity token has an invalid issuer.");
    }
  } else if (provider === "microsoft") {
    if (
      typeof claims.tid !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(claims.tid)
    ) {
      throw new Error("The Microsoft identity token has an invalid tenant.");
    }
    const expectedIssuer = metadata.issuer.replace(/\{tenantid\}/gi, claims.tid);
    const expectedKeyIssuer = String(signingKey.issuer || "").replace(/\{tenantid\}/gi, claims.tid);
    if (claims.iss !== expectedIssuer || claims.iss !== expectedKeyIssuer) {
      throw new Error("The Microsoft identity token has an invalid issuer.");
    }
    if (claims.ver !== "2.0") throw new Error("The Microsoft identity token has an unsupported version.");
  }

  return claims;
}

async function exchangeCode(provider, code, verifier, redirectUri, credentials, metadata) {
  const endpoint = provider === "github"
    ? "https://github.com/login/oauth/access_token"
    : metadata.token_endpoint;

  const body = new URLSearchParams({
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });
  if (provider !== "github") body.set("grant_type", "authorization_code");

  return requestJson(endpoint, {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
}

async function getProviderIdentity(provider, code, transaction, redirectUri) {
  const credentials = getProvider(provider);
  if (!credentials) throw new Error("This sign-in provider has not been configured.");

  if (provider === "github") {
    const tokens = await exchangeCode(provider, code, transaction.verifier, redirectUri, credentials);
    if (!tokens.access_token) throw new Error("GitHub did not return an access token.");

    const headers = {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + tokens.access_token,
      "User-Agent": "WatermelonKatana",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    const profile = await requestJson("https://api.github.com/user", { headers });
    const emails = await requestJson("https://api.github.com/user/emails", { headers });
    const primaryEmail = Array.isArray(emails)
      ? emails.find(email => email.primary && email.verified)
      : null;

    if (profile.id === undefined || profile.id === null) {
      throw new Error("GitHub did not return a stable account identifier.");
    }

    return {
      providerUserId: String(profile.id),
      email: primaryEmail ? String(primaryEmail.email).toLowerCase() : "",
      emailVerified: !!primaryEmail,
      displayName: String(profile.name || profile.login || "").slice(0, 200),
    };
  }

  const metadata = await getOidcMetadata(provider);
  const tokens = await exchangeCode(provider, code, transaction.verifier, redirectUri, credentials, metadata);
  const claims = await verifyIdToken(tokens.id_token, metadata, credentials.clientId, transaction.nonce, provider);

  if (provider === "google") {
    return {
      providerUserId: claims.sub,
      email: typeof claims.email === "string" ? claims.email.toLowerCase() : "",
      emailVerified: claims.email_verified === true || claims.email_verified === "true",
      displayName: String(claims.name || claims.email || "").slice(0, 200),
    };
  }

  const providerUserId = String(claims.tid) + ":" + String(claims.oid || claims.sub);
  return {
    providerUserId,
    email: String(claims.email || claims.preferred_username || "").toLowerCase(),
    emailVerified: claims.email_verified === true || claims.email_verified === "true",
    displayName: String(claims.name || claims.preferred_username || "").slice(0, 200),
  };
}

function getTrustedVerifiedEmail(provider, identity) {
  // Google explicitly asserts email_verified, while GitHub supplies a verified
  // primary address through its authenticated email endpoint. Microsoft's
  // email claims are not used to establish WatermelonKatana email verification.
  if (provider !== "google" && provider !== "github") return "";
  if (identity?.emailVerified !== true) return "";

  const email = typeof identity.email === "string"
    ? identity.email.trim().toLowerCase()
    : "";
  if (!email || email.length > 500 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
    return "";
  }
  return email;
}

async function syncVerifiedEmail(user, provider, identity) {
  const verifiedEmail = getTrustedVerifiedEmail(provider, identity);
  if (!verifiedEmail) return false;

  const currentEmail = typeof user.email === "string" ? user.email.trim() : "";
  if (currentEmail && currentEmail.toLowerCase() !== verifiedEmail) {
    // Do not overwrite a different address already attached to the account.
    return false;
  }
  if (currentEmail && user.verified === true) return false;

  const previousEmail = user.email;
  const previousVerified = user.verified;
  if (!currentEmail) user.email = verifiedEmail;
  user.verified = true;

  try {
    await user.save();
    return true;
  } catch (error) {
    user.email = previousEmail;
    user.verified = previousVerified;

    // A verified address may already belong to another WatermelonKatana user.
    // Keep OAuth authentication/linking working without merging those accounts.
    if (error?.code === 11000) {
      console.warn("[OAuth] A provider-verified email is already assigned to another WatermelonKatana account; leaving the existing email unchanged.");
      return false;
    }
    throw error;
  }
}

function createTransaction(provider, mode, userId, redirectTo, redirectUri) {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");

  return {
    state: crypto.randomBytes(32).toString("base64url"),
    verifier,
    challenge,
    nonce: crypto.randomBytes(32).toString("base64url"),
    mode,
    userId: userId ? String(userId) : "",
    redirectTo,
    redirectUri,
    createdAt: Date.now(),
  };
}

function buildAuthorizationUrl(provider, credentials, metadata, transaction) {
  const endpoint = provider === "github"
    ? "https://github.com/login/oauth/authorize"
    : metadata.authorization_endpoint;
  const url = new URL(endpoint);

  url.searchParams.set("client_id", credentials.clientId);
  url.searchParams.set("redirect_uri", transaction.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", transaction.state);
  url.searchParams.set("code_challenge", transaction.challenge);
  url.searchParams.set("code_challenge_method", "S256");

  if (provider === "github") {
    url.searchParams.set("scope", "read:user user:email");
    url.searchParams.set("allow_signup", "true");
  } else {
    url.searchParams.set("scope", "openid profile email");
    url.searchParams.set("nonce", transaction.nonce);
    if (provider === "google" || provider === "microsoft") {
      url.searchParams.set("prompt", "select_account");
    }
  }

  return url.href;
}

async function startOAuth(req, res, mode) {
  const provider = String(req.params.provider || "").toLowerCase();
  const credentials = getProvider(provider);
  if (!credentials) {
    return res.status(503).send("This sign-in provider is not configured yet.");
  }

  try {
    const userId = mode === "link" ? res.locals.userToken?.id : "";
    const redirectTo = mode === "link"
      ? "/preferences?accounts=linked"
      : sanitizeRedirect(req.query.redir, "/");
    const redirectUri = getRedirectUri(req, provider);
    const metadata = provider === "github" ? null : await getOidcMetadata(provider);
    const transaction = createTransaction(provider, mode, userId, redirectTo, redirectUri);

    setTransactionCookie(res, provider, transaction);
    return res.redirect(buildAuthorizationUrl(provider, credentials, metadata, transaction));
  } catch (error) {
    console.error("[OAuth] Could not start " + provider + " authentication:", error);
    return res.status(500).send("Could not start authentication. Please try again.");
  }
}

function readTransaction(req, provider) {
  const transaction = readSignedPayload(req.cookies[transactionCookieName(provider)]);
  if (!transaction || transaction.createdAt > Date.now() ||
      Date.now() - transaction.createdAt > OAUTH_TRANSACTION_AGE) {
    return null;
  }

  const returnedState = typeof req.query.state === "string" ? req.query.state : "";
  const expectedState = Buffer.from(String(transaction.state || ""));
  const suppliedState = Buffer.from(returnedState);
  if (
    !returnedState ||
    expectedState.length !== suppliedState.length ||
    !crypto.timingSafeEqual(expectedState, suppliedState)
  ) {
    return null;
  }
  return transaction;
}

function requireRecentAuthentication(req, res, redirectToLogin) {
  const issuedAt = Number(res.locals.userToken?.iat || 0);
  const age = Date.now() / 1000 - issuedAt;
  if (!issuedAt || age < 0 || age > 10 * 60) {
    if (redirectToLogin) {
      const destination = encodeURIComponent("/preferences");
      res.redirect("/login?redir=" + destination + "&reauth=1");
    } else {
      res.status(403).json({
        message: "Please sign in again before changing your connected accounts.",
      });
    }
    return false;
  }
  return true;
}

async function callback(req, res) {
  const provider = String(req.params.provider || "").toLowerCase();
  const transaction = readTransaction(req, provider);
  clearTransactionCookie(res, provider);

  if (!transaction) {
    return sendSameOriginRedirect(res, "/login?oauthError=invalid_transaction");
  }
  if (req.query.error || typeof req.query.code !== "string") {
    return sendSameOriginRedirect(res, callbackFailureRedirect(transaction, "cancelled"));
  }

  try {
    const identity = await getProviderIdentity(
      provider,
      req.query.code,
      transaction,
      transaction.redirectUri
    );

    if (transaction.mode === "link") {
      const user = await Users.findById(transaction.userId);
      if (!user) {
        return sendSameOriginRedirect(res, "/login?oauthError=account_unavailable");
      }

      const existingIdentity = await AuthIdentity.findOne({
        provider,
        providerUserId: identity.providerUserId,
      });
      if (existingIdentity && String(existingIdentity.userId) !== String(user._id)) {
        return sendSameOriginRedirect(res, "/preferences?oauthError=identity_in_use");
      }

      const currentProviderIdentity = await AuthIdentity.findOne({
        userId: user._id,
        provider,
      });
      if (
        currentProviderIdentity &&
        String(currentProviderIdentity.providerUserId) !== identity.providerUserId
      ) {
        return sendSameOriginRedirect(res, "/preferences?oauthError=provider_already_linked");
      }

      if (!existingIdentity) {
        try {
          await AuthIdentity.create({
            userId: user._id,
            provider,
            providerUserId: identity.providerUserId,
            email: identity.email,
            emailVerified: identity.emailVerified,
            displayName: identity.displayName,
          });
        } catch (error) {
          // Unique indexes are the final arbiter for simultaneous link attempts.
          if (error.code !== 11000) throw error;
          const linkedIdentity = await AuthIdentity.findOne({
            provider,
            providerUserId: identity.providerUserId,
          });
          if (!linkedIdentity || String(linkedIdentity.userId) !== String(user._id)) {
            return sendSameOriginRedirect(res, "/preferences?oauthError=identity_in_use");
          }
        }
      }
      await syncVerifiedEmail(user, provider, identity);
      return sendSameOriginRedirect(res, transaction.redirectTo);
    }

    const existingIdentity = await AuthIdentity.findOne({
      provider,
      providerUserId: identity.providerUserId,
    });
    if (existingIdentity) {
      const user = await Users.findById(existingIdentity.userId);
      if (!user) throw new Error("The linked WatermelonKatana account no longer exists.");
      await syncVerifiedEmail(user, provider, identity);
      issueUserSession(res, user);
      return sendSameOriginRedirect(res, transaction.redirectTo);
    }

    const pendingRegistration = {
      provider,
      providerUserId: identity.providerUserId,
      email: identity.email,
      emailVerified: identity.emailVerified,
      displayName: identity.displayName,
      redirectTo: transaction.redirectTo,
      createdAt: Date.now(),
    };
    res.cookie(
      "wk_oauth_registration",
      signPayload(pendingRegistration),
      cookieOptions(OAUTH_COOKIE_BASE + "register", OAUTH_REGISTRATION_AGE)
    );
    return sendSameOriginRedirect(res, "/register?oauth=1");
  } catch (error) {
    console.error("[OAuth] " + provider + " callback failed:", error);
    return sendSameOriginRedirect(res, callbackFailureRedirect(transaction, "failed"));
  }
}

async function registerOAuth(req, res) {
  const pending = readSignedPayload(req.cookies.wk_oauth_registration);
  if (
    !pending ||
    pending.createdAt > Date.now() ||
    Date.now() - pending.createdAt > OAUTH_REGISTRATION_AGE ||
    !PROVIDER_ENV[pending.provider]
  ) {
    res.clearCookie(
      "wk_oauth_registration",
      cookieOptions(OAUTH_COOKIE_BASE + "register", 0)
    );
    clearFormToken(res);
    return res.status(400).json({
      message: "Your external sign-in has expired. Please start again.",
    });
  }

  const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
  if (req.body.acceptedTerms !== true) {
    clearFormToken(res);
    return res.status(400).json({ message: "You must agree to the Terms of Service." });
  }
  if (!/^[\w\d_-]{1,100}$/.test(username)) {
    clearFormToken(res);
    return res.status(400).json({
      message: "Username can only contain letters, numbers, and underscores.",
    });
  }
  if (/anon-[\w\d]{4,12}/i.test(username)) {
    clearFormToken(res);
    return res.status(400).json({
      message: "Username cannot closely follow Anonymous aliases such as anon-xxxxxx.",
    });
  }
  if (Profanity.isProfane(username)) {
    clearFormToken(res);
    return res.status(400).json({
      message: "Oh no! This violates our TOS, please try another name.",
    });
  }

  let user;
  try {
    user = await Users.create({
      username,
      joinedAt: Date.now(),
    });
    await AuthIdentity.create({
      userId: user._id,
      provider: pending.provider,
      providerUserId: pending.providerUserId,
      email: pending.email || "",
      emailVerified: pending.emailVerified === true,
      displayName: pending.displayName || "",
    });
    await syncVerifiedEmail(user, pending.provider, pending);
    issueUserSession(res, user);
    res.clearCookie(
      "wk_oauth_registration",
      cookieOptions(OAUTH_COOKIE_BASE + "register", 0)
    );
    clearFormToken(res);

    return res.status(201).json({
      message: "User successfully created",
      user: user._id,
      role: user.role,
      redirect: sanitizeRedirect(pending.redirectTo, "/"),
    });
  } catch (error) {
    if (user) {
      await AuthIdentity.deleteMany({ userId: user._id }).catch(cleanupError => {
        console.error("[OAuth] Could not remove incomplete account identities:", cleanupError);
      });
      await Users.deleteOne({ _id: user._id }).catch(cleanupError => {
        console.error("[OAuth] Could not remove incomplete account:", cleanupError);
      });
    }
    clearFormToken(res);
    return res.status(400).json({
      message: "User not successfully created",
      error: error.code === 11000
        ? "That username or provider account is already in use."
        : error.message,
    });
  }
}

async function listIdentities(req, res) {
  try {
    const userId = res.locals.userToken.id;
    const [user, identities] = await Promise.all([
      Users.findById(userId),
      AuthIdentity.find({ userId }).sort({ linkedAt: 1 }),
    ]);
    if (!user) return res.status(404).json({ message: "User not found." });

    return res.json({
      hasPassword: !!user.password,
      identities: identities.map(identity => ({
        provider: identity.provider,
        email: identity.email,
        emailVerified: identity.emailVerified,
        displayName: identity.displayName,
        emailVerified: identity.emailVerified,
        linkedAt: identity.linkedAt,
      })),
    });
  } catch (error) {
    console.error("[OAuth] Could not list connected accounts:", error);
    return res.status(500).json({ message: "Could not load connected accounts." });
  }
}

async function unlinkIdentity(req, res) {
  if (!requireRecentAuthentication(req, res)) return;

  const provider = String(req.params.provider || "").toLowerCase();
  if (!PROVIDER_ENV[provider]) {
    return res.status(404).json({ message: "Unknown sign-in provider." });
  }

  try {
    const userId = res.locals.userToken.id;
    const user = await Users.findById(userId);
    if (!user) return res.status(404).json({ message: "User not found." });

    const identity = await AuthIdentity.findOne({ userId, provider });
    if (!identity) return res.status(404).json({ message: "This account is not connected." });

    const identityCount = await AuthIdentity.countDocuments({ userId });
    if (!user.password && identityCount <= 1) {
      return res.status(400).json({
        message: "Set a password or connect another sign-in method before disconnecting this account.",
      });
    }

    await AuthIdentity.deleteOne({ _id: identity._id, userId });
    return res.json({ message: "Account disconnected.", provider });
  } catch (error) {
    console.error("[OAuth] Could not disconnect account:", error);
    return res.status(500).json({ message: "Could not disconnect this account." });
  }
}

function startLogin(req, res) {
  return startOAuth(req, res, "login");
}

function startLink(req, res) {
  if (!requireRecentAuthentication(req, res, true)) return;
  return startOAuth(req, res, "link");
}

module.exports = {
  startLogin,
  startLink,
  callback,
  registerOAuth,
  listIdentities,
  unlinkIdentity,
};
