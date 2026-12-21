const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { isadmin } = require("../util/js/roles");
const jwtSecret = process.env["JWT_SECRET"];
const cldir = __dirname;
const formTokens = new Map();

function createCsrfToken(sessionToken) {
  const nonce = crypto.randomBytes(32).toString("hex");
  const signature = crypto.createHmac("sha256", jwtSecret)
    .update(sessionToken + ":" + nonce)
    .digest("hex");
  return nonce + "." + signature;
}

function isValidCsrfToken(token, sessionToken) {
  if (typeof token !== "string" || typeof sessionToken !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^[a-f0-9]{64}$/i.test(parts[0]) || !/^[a-f0-9]{64}$/i.test(parts[1])) return false;

  const expected = crypto.createHmac("sha256", jwtSecret)
    .update(sessionToken + ":" + parts[0])
    .digest();
  const supplied = Buffer.from(parts[1], "hex");
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

exports.adminAuth = (req, res, next) => {
  if (req.get('X-From-Emulator')) return res.status(403).sendFile(cldir + "/403.html");
  const token = req.cookies.jwt;
  if (token) {
    jwt.verify(token, jwtSecret, (err, decodedToken) => {
      if (err) {
        return res.status(403).sendFile(cldir + "/403.html");
      } else {
        if (!isadmin(decodedToken.role)) {
          return res.status(403).json({ message: "Not authorized, user not admin" });
        } else {
          res.locals.userToken = decodedToken;
          next();
        }
      }
    });
  } else {
    return res.status(403).sendFile(cldir + "/403.html");
  }
};

exports.userAuth = (req, res, next) => {
  if (req.get('X-From-Emulator')) return res.status(403).sendFile(cldir + "/403.html");
  const token = req.cookies.jwt;
  if (token) {
    jwt.verify(token, jwtSecret, (err, decodedToken) => {
      if (err) {
        return res.status(403).sendFile(cldir + "/403.html");
      } else {
        res.locals.userToken = decodedToken;
        next();
      }
    });
  } else {
    return res.status(403).sendFile(cldir + "/403.html");
  }
};

exports.issueCsrfToken = (req, res) => {
  const sessionToken = req.cookies.jwt;
  let csrfToken = req.cookies.csrfToken;
  if (!isValidCsrfToken(csrfToken, sessionToken)) {
    csrfToken = createCsrfToken(sessionToken);
    res.cookie("csrfToken", csrfToken, {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 3 * 60 * 60 * 1000,
    });
  }
  return res.status(200).json({ csrfToken });
};

exports.verifyCsrfToken = (req, res, next) => {
  const cookieToken = req.cookies.csrfToken;
  const requestToken = req.get("X-CSRF-Token");
  const sessionToken = req.cookies.jwt;

  if (
    typeof cookieToken !== "string" ||
    typeof requestToken !== "string" ||
    cookieToken !== requestToken ||
    !isValidCsrfToken(cookieToken, sessionToken)
  ) {
    return res.status(403).json({
      message: "Invalid or missing CSRF token",
    });
  }

  return next();
};

exports.checkAuth = (req, res, next) => {
  // if (req.get('X-From-Emulator')) {
  //   res.locals.userToken = false;
  //   next();
  //   return;
  // }
  const token = req.cookies.jwt;
  if (token) {
    jwt.verify(token, jwtSecret, (err, decodedToken) => {
      res.locals.userToken = err ? false : decodedToken;
      next();
    });
  } else {
    res.locals.userToken = false;
    next();
  }
};

setInterval(function handleExpiry() {
  let timestamp = Date.now();
  for (let [tokenId, token] of formTokens) {
    if (timestamp > token.expires) {
      formTokens.delete(tokenId);
    }
  }
}, 6e4)

exports.makeFormToken = function (req, res, next) {
  let tokenId = req.cookies["formToken"];
  let formToken = formTokens.get(tokenId);
  if (formToken && formToken.state === "pending") { formTokens.delete(tokenId) }
  if(!formToken || formToken.state === "pending") { generateFormToken(res) }
  next();
}

exports.checkFormToken = function (req, res, next) {
  let tokenId = req.cookies["formToken"];
  let formToken = formTokens.get(tokenId);
  if (tokenId && formToken && formToken.state === "pending") {
    formToken.state = "processing";
    res.locals.clearCookie = () => { res.clearCookie("formToken"); formTokens.delete(tokenId); generateFormToken(res) }
    next();
  } else {
    res.status(400).send("Form submission already in use");
  }
}

function generateFormToken(res) {
  const tokenid = crypto.randomBytes(24).toString("hex");
  formTokens.set(tokenid, {
    state: "pending",
    expires: Date.now() + 9e5
  });
  res.cookie("formToken", tokenid);
}
