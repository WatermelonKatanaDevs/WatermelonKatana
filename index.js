/*
  External Modules
*/
const express = require("express");
const compression = require("compression");
const fs = require("fs");
const { Redirecter } = require("./util/js/externalRedirect");
const cookieParser = require("cookie-parser");
const RateLimit = require("express-rate-limit");
const device = require('express-device');

/*
  Local Modules
*/
const makeLiteralChars = require('./util/js/makeLiteralChars');
const { logInfo, logDebug, logError, logWarn } = require('./util/js/logger');

const connectDB = require("./Database/connect");
const { isadmin } = require("./util/js/roles");
const { adminAuth, userAuth, checkAuth, makeFormToken } = require("./Middleware/auth");
const sendFileReplace = require("./Middleware/replace");
const optimizedFiles = require("./Middleware/optimizedFiles");
const { Turbo } = require("./Turbo/index");

/*
  Constants
*/
const app = express();
optimizedFiles(app, {
  directories: [
    { source: "Assets" },
    { source: "Pages" },
    { source: "Editor" },
    { source: "Turbo" }
  ]
});
optimizedFiles.patchFS(require("fs"));
const DEFAULT_EDITOR_URL = "https://watermelonkatanadevs.github.io/Editor/";

function normalizeEditorBaseUrl(value) {
  const url = new URL(String(value || '').trim());
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('EDITOR_URL must use http or https.');
  }
  url.search = '';
  url.hash = '';
  if (/\/index\.html?$/i.test(url.pathname)) {
    url.pathname = url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1);
  } else if (!url.pathname.endsWith('/')) {
    url.pathname += '/';
  }
  return url.href;
}

function readEditorBaseUrl() {
  if (process.env.EDITOR_URL && process.env.EDITOR_URL.trim()) {
    return normalizeEditorBaseUrl(process.env.EDITOR_URL);
  }
  try {
    const config = JSON.parse(fs.readFileSync(__dirname + '/config/editor.json', 'utf8'));
    if (config?.url) return normalizeEditorBaseUrl(config.url);
  } catch (error) {
    logWarn('Could not read config/editor.json; using the default Editor URL.', error);
  }
  return DEFAULT_EDITOR_URL;
}

const EDITOR_BASE_URL = readEditorBaseUrl();

function editorPageUrl(page, params) {
  const url = new URL(String(page).replace(/^\/+/, ''), EDITOR_BASE_URL);
  if (params instanceof URLSearchParams) {
    for (const [key, value] of params.entries()) url.searchParams.set(key, value);
  } else if (params && typeof params === 'object') {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }
  return url.href;
}

// Render sits behind a trusted reverse proxy and forwards the client IP in X-Forwarded-For.
app.set("trust proxy", 1);
const PORT = process.env.PORT || (process.env.RENDER === "true" ? 10000 : 3000);

/**
  Rate Limiting
  Should be 5 requests per second, until we can implement a more robust solution.
 */
const limiter = RateLimit({
  windowMs: 1000,
  max: 100,
  message: "Too many requests from this IP, please try again after 15 minutes",
});
// this is probably too harsh

/*
  Database Connection
*/
const databaseReady = connectDB();

/*
  Middleware setup
*/
app.use(compression()); // Compress HTTP responses

/*
  Middleware setup
*/
const bigPaths = new RegExp(`^/datablock_storage/[^/]+/(${["populate_key_values", "populate_tables"].join("|")})`);
app.use((req, res, next) => {
  const maxSize = req.path.match(bigPaths) !== null ? "10mb" : "100kb";
  express.json({ limit: maxSize })(req, res, next);
}); // Parse JSON request bodies
app.use(cookieParser()); // Parse cookies attached to the Client request

/**
 * Rate limiting middleware
 */
app.use(limiter);

app.use((req, res, next) => {
  if (!req.path.startsWith("/api/")) return next();
  if (req.path.startsWith("/api/media/get/")) return next();
  // OAuth callbacks are cross-site top-level redirects. Their state, PKCE,
  // and provider-token checks are performed by the OAuth callback handler.
  if (
    req.method === "GET" &&
    /^\/api\/auth\/oauth\/(github|google|microsoft)\/callback$/.test(req.path)
  ) return next();
  const site = req.headers["sec-fetch-site"];
  const dest = req.headers["sec-fetch-dest"];
  if (site && site !== "same-origin" && site !== "none") {
    return res.status(403).json({ message: "Cross-site request blocked" });
  }
  if (dest && dest !== "empty" && dest !== "document") {
    return res.status(403).json({ message: "Invalid request context" });
  }
  next();
});

/**
 * Serve static files from the Client directory
 */
//app.use(express.static(__dirname + "/Assets"));
const assetRedirect = new Redirecter(app, __dirname, "Assets", "https://raw.githubusercontent.com/WatermelonKatanaDevs/WatermelonKatana/refs/heads/main/Assets");
// const assetsDir = path.join(__dirname, "Assets");
// const IMAGE_ASSET_EXTENSIONS = new Set([
//   ".avif",
//   ".bmp",
//   ".gif",
//   ".ico",
//   ".jpeg",
//   ".jpg",
//   ".png",
//   ".svg",
//   ".tif",
//   ".tiff",
//   ".webp"
// ]);
// const IMAGE_CDN_BASE = "https://raw.githubusercontent.com/WatermelonKatanaDevs/WatermelonKatana/refs/heads/main/Assets";

// app.use((req, res, next) => {
//   if (req.method !== "GET" && req.method !== "HEAD") return next();

//   let decodedPath;
//   try {
//     decodedPath = decodeURIComponent(req.path);
//   } catch {
//     return next();
//   }
//   if (decodedPath.includes("\0")) return next();

//   // Resolve the requested path and ensure it remains inside Assets.
//   const relativeRequestPath = decodedPath.replace(/^[/\\]+/, "").replace(/[\\/]+/g, path.sep);
//   const localFile = path.resolve(assetsDir, relativeRequestPath);
//   const assetRelativePath = path.relative(assetsDir, localFile);

//   if (
//     assetRelativePath === ".." ||
//     assetRelativePath.startsWith(".." + path.sep) ||
//     path.isAbsolute(assetRelativePath)
//   ) {
//     return next();
//   }

//   fs.stat(localFile, (err, stats) => {
//     if (err || !stats.isFile()) return next();

//     const extension = path.extname(localFile).toLowerCase();
//     if (!IMAGE_ASSET_EXTENSIONS.has(extension)) {
//       // Serve code and other non-image assets from this server. sendFile uses
//       // the optimized build when one exists, falling back to the source file.
//       return res.sendFile(localFile);
//     }

//     // Image URLs use GitHub's raw file host; preserve cache-busting query strings.
//     const cdnPath = assetRelativePath
//       .split(path.sep)
//       .map(segment => encodeURIComponent(segment))
//       .join("/");
//     const queryIndex = req.originalUrl.indexOf("?");
//     const search = queryIndex !== -1 ? req.originalUrl.slice(queryIndex) : "";

//     return res.redirect(302, IMAGE_CDN_BASE + "/" + cdnPath + search);
//   });
// });

/**
 * Initialize TurboWarp with static dependencies
 */
const turbo = new Turbo(app, express.static("./Turbo/dependencies"));

/**
 * Define API routes
 */
app.use("/api/auth", require("./API/Auth/route")); // Authentication routes
app.use("/api/project", require("./API/Project/route")); // Project routes
app.use("/api/forum", require("./API/Forum/route")); // Project routes
app.use("/api/media", require("./API/Media/route")); // Media routes
app.use("/api/admin", require("./API/Admin/route")); // Admin command routes

/**
 * Client directory path
 */
const cldir = __dirname + "/Pages";

/**
 * Define route handlers for serving HTML files
 */
// Detect devices before routes so each existing URL can select its mobile presentation.
app.use(device.capture());

function isMobileRequest(req) {
  return req.device && (req.device.type === "phone" || req.device.type === "tablet");
}

function sendMobilePage(req, res, desktopPage) {
  return res.sendFile(cldir + (isMobileRequest(req) ? "/mobile/mobile.html" : desktopPage));
}
function send404(req, res) {
  return res.status(404).sendFile(cldir + (wantsMobile(req) ? "/mobile/mobile404.html" : "/404.html"));
}


app.get("/dashboard", (req, res) => res.sendFile(cldir + "/dashboard.html")); // Dashboard page
app.get("/preferences", (req, res) => sendMobilePage(req, res, "/users/profile/preferences.html")); // Preferences page
app.get("/profile", (req, res, next) => {
  if (isMobileRequest(req)) return makeFormToken(req, res, next);
  return next();
}, (req, res) => {
  if (isMobileRequest(req)) return res.sendFile(cldir + "/mobile/mobile.html");
  return res.redirect("/profile/edit");
}); // Mobile profile tab; desktop users use the existing profile editor
app.get("/register", makeFormToken, (req, res) => res.sendFile(cldir + "/users/auth/register.html")); // Registration page
app.get("/login", (req, res) => res.sendFile(cldir + "/users/auth/login.html"));

app.get("/", (req, res, next) => {
  if (isMobileRequest(req)) return makeFormToken(req, res, next);
  return next();
}, (req, res) => sendMobilePage(req, res, "/home.html"));


/**
 * WatermelonKatana open-source libraries
 */
app.get("/lib/meloncanvas.js", (req, res) => res.sendFile(__dirname + "/lib/meloncanvas.js")); // MelonCanvas library

/**
 * WatermelonKatana FAQ pages
 */
app.get("/faq", (req, res) => res.sendFile(cldir + "/faq/faq.html")); // Faq

// Logout route: clear the JWT cookie and redirect to home
app.get("/logout", (req, res) => {
  res.cookie("jwt", "", { maxAge: "1" });
  res.redirect("/");
});

// Chat page, users only
app.get("/chat", userAuth, (req, res) => sendMobilePage(req, res, "/chat.html"));

// Admin page, admins only
app.get("/admin", adminAuth, (req, res) => res.sendFile(cldir + "/users/admin.html"));
// Basic user page, users only
app.get("/userlist", userAuth, (req, res) => res.sendFile(cldir + "/users/list.html"));

// Media list
app.get("/uploadedmedia", (req, res) => res.sendFile(cldir + "/media.html"));

const Users = require("./Database/model/Users"); // Users

// Projects
app.get("/gamejams", (req, res) => res.sendFile(cldir + "/projects/gamejams.html")); // game jam page
app.get("/search", (req, res) => sendMobilePage(req, res, "/projects/search.html")); // Search page
app.get("/publish", userAuth, makeFormToken, (req, res) => res.sendFile(cldir + "/projects/publish.html")); // Publish page, users only
const Projects = require("./Database/model/Projects");

function sendEditorForbidden(res) {
  return res.status(403).sendFile(__dirname + "/Middleware/403.html");
}

app.get("/editor-integration.js", (req, res) => {
  res.type('application/javascript');
  res.sendFile(__dirname + '/Pages/editor/wk-integration.js');
});

app.get("/editor/cdo-export", (req, res) => res.sendFile(cldir + "/editor/cdo-export.html"));

app.get("/editor", makeFormToken, async (req, res) => {
  try {
    const src = editorPageUrl('index.html', {
      wkHost:'1',
      wkExtension: req.query.wkExtension === '1' ? '1' : undefined
    });
    const bridge = editorPageUrl('editor/remote-bridge.js');
    sendFileReplace(res, "./Pages/editor/editor.html", s => s
      .replace("EDITOR_SRC", src)
      .replace("BRIDGE_SRC", bridge));
  } catch (e) {
    console.error(e);
    res.status(404).sendFile(cldir + "/404.html");
  }
});

app.get("/editor/project/:id/deployment", checkAuth, async (req, res) => {
  try {
    const project = await Projects.findOne({ _id: req.params.id });
    if (!project || !project.editorProject || !project.editorRepository) return res.status(404).sendFile(cldir + "/404.html");
    const tok = res.locals.userToken;
    const viewer = tok ? await Users.findOne({ _id: String(tok.id) }) : null;
    const owner = !!tok && (project.posterId === tok.id || isadmin(tok.role));
    if (project.hidden && !owner) return res.status(404).sendFile(cldir + "/404.html");
    if (project.privateRecipients?.length && !owner && !(tok && project.privateRecipients.includes(tok.id))) return sendEditorForbidden(res);
    if (project.mature && !owner && !viewer?.mature) return sendEditorForbidden(res);

    const deployment = project.editorDeployment;
    const thirdParty = deployment?.thirdParty === true;
    if (!deployment) {
      return res.status(409).send('This WatermelonKatana project does not have a configured deployment.');
    }
    if (thirdParty) {
      if (!String(deployment.externalUrl || '').trim()) {
        return res.status(409).send('This WatermelonKatana project has an incomplete third-party deployment configuration.');
      }
    } else if (
      !String(deployment.branch || '').trim() ||
      !String(deployment.commit || '').trim() ||
      !String(deployment.path || '').trim()
    ) {
      return res.status(409).send('This WatermelonKatana project does not have a configured deployment.');
    }

    let src;
    if (thirdParty) {
      src = String(deployment.externalUrl).trim();
    } else {
      const params = new URLSearchParams({
        github: String(project.editorRepository),
        branch: String(deployment.branch),
        commit: String(deployment.commit),
        path: String(deployment.path),
        usePeerServer: deployment.usePeerServer === true ? '1' : '0',
        hostURL: `${req.protocol}://${req.get('host')}${req.originalUrl}`,
        hostOrigin: `${req.protocol}://${req.get('host')}`,
        postOrigin: `${req.protocol}://${req.get('host')}`
      });
      src = editorPageUrl('deployment.html', params);
    }
    const deploymentBridge = editorPageUrl('editor/remote-bridge.js');
    sendFileReplace(
      res,
      "./Pages/editor/deployment.html",
      s => s
        .replace("BRIDGE_SRC", deploymentBridge)
        .replace("DEPLOYMENT_SRC", src)
        .replace("<title>Project</title>", `<title>${makeLiteralChars(project.title)}</title>`)
    );
  } catch (e) {
    console.error(e);
    res.status(404).sendFile(cldir + "/404.html");
  }
});

app.get("/editor/project/:id", checkAuth, async (req, res) => {
  try {
    const project = await Projects.findOne({ _id: req.params.id });
    if (!project) return res.status(404).sendFile(cldir + "/404.html");
    const tok = res.locals.userToken;
    const viewer = tok ? await Users.findOne({ _id: String(tok.id) }) : null;
    const owner = !!tok && (project.posterId === tok.id || isadmin(tok.role));
    if (project.hidden && !owner) return res.status(404).sendFile(cldir + "/404.html");
    if (project.privateRecipients?.length && !owner && !(tok && project.privateRecipients.includes(tok.id))) return sendEditorForbidden(res);
    if (project.mature && !owner && !viewer?.mature) return sendEditorForbidden(res);
    if (project.platform === "cdo") {
      const codeOrgUrl = String(project.link || "").trim();
      let parsedCodeOrgUrl;
      try {
        parsedCodeOrgUrl = new URL(codeOrgUrl);
      } catch (error) {
        return res.status(400).send("This Code.org project has an invalid project URL.");
      }
      const codeOrgPath = parsedCodeOrgUrl.pathname.split("/").filter(Boolean);
      if (
        !["http:", "https:"].includes(parsedCodeOrgUrl.protocol) ||
        parsedCodeOrgUrl.hostname !== "studio.code.org" ||
        codeOrgPath.length !== 3 ||
        codeOrgPath[0] !== "projects" ||
        !["applab", "gamelab"].includes(codeOrgPath[1]) ||
        !codeOrgPath[2]
      ) {
        return res.status(400).send("This Code.org project has an invalid project URL.");
      }
      const exportParams = new URLSearchParams({
        url: codeOrgPath[2],
        project: String(project._id)
      });
      return res.redirect("/editor/cdo-export?" + exportParams.toString());
    }
    if (!project.editorProject || !project.editorRepository) return res.status(404).sendFile(cldir + "/404.html");
    const deployment = project.editorDeployment || {};
    const params = new URLSearchParams({
      github: String(project.editorRepository),
      branch: String(deployment.branch || 'main'),
      commit: String(deployment.commit || 'latest'),
      projectId: String(project._id),
      projectOwner: owner ? '1' : '0',
      git: owner ? '1' : '0',
      wkHost: '1',
      workspaceName: String(project.title || 'Workspace')
    });
    if (req.query.wkExtension === '1') params.set('wkExtension', '1');
    const src = editorPageUrl('index.html', params);
    const bridge = editorPageUrl('editor/remote-bridge.js');
    sendFileReplace(res, "./Pages/editor/editor.html", s => s
      .replace("EDITOR_SRC", src)
      .replace("BRIDGE_SRC", bridge)
      .replace("<title>Editor | WatermelonKatana</title>", `<title>${makeLiteralChars(project.title)} | Editor</title>`));
  } catch (e) {
    console.error(e);
    res.status(404).sendFile(cldir + "/404.html");
  }
});

app.get("/editor/github-picker", userAuth, (req, res) => res.sendFile(cldir + "/editor/github-picker.html"));

//Mobile helper function
const mobileTypes = ["phone", "tablet"];
function wantsMobile(req) {
  if (req.query.view === "desktop") return false;
  if (req.query.view === "mobile") return true;
  return !!req.device && mobileTypes.includes(req.device.type);
}

app.get("/project/:id", checkAuth, makeFormToken, async (req, res) => {
  //Project page with dynamic project ID
  var proj = await Projects.findOne({ _id: req.params.id });
  if (!proj) return send404(req, res);
  var tok = res.locals.userToken;
  var user = tok ? await Users.findOne({ _id: tok.id }) : null;
  var poster = proj.anon ? (!isadmin(tok?.role) ? "": proj.poster) + " (Anonymous)": proj.poster;
  // Code-page wording reflects actual game ownership, not merely sign-in state.
  // Normalize both IDs because JWT and Mongoose values may use different representations.
  var projectOwner = !!tok?.id && String(proj.posterId || "") === String(tok.id);
  if (proj.mature && (!tok || !user || !user.mature)) return res.status(403).sendFile(__dirname + "/Middleware/403.html");
  if (tok && !proj.viewers.includes(tok.id)) { proj.viewers.push(tok.id) }
  proj.views = proj.viewers.length;
  //Serve mobile html
  const page = wantsMobile(req)
    ? "./Pages/projects/mobileproject.html"
    : "./Pages/projects/project.html";

  sendFileReplace(res, page, (s) => s.replace("<!--og:meta-->", () => `
    <meta property="og:title" content="${makeLiteralChars(proj.title)}"/>
    <meta property="og:type" content="website"/>
    <meta property="og:image" content="${makeLiteralChars(proj.thumbnail)}"/>
    <meta property="og:description" content="${makeLiteralChars(proj.content)} \n By: ${poster} \n Score: ${proj.score} Views: ${proj.views} Plays: ${proj.plays || 0}"/>
  `).replace("<!--content-->", () => `
    ${makeLiteralChars(proj.title)}<br>
    By: ${poster}<br>
    ${makeLiteralChars(proj.content)}<br>
    <a href="${makeLiteralChars(proj.link)}">${makeLiteralChars(proj.link)}</a><br>
    ${proj.tags.map(v => "#" + makeLiteralChars(v)).join(", ")}<br>
    Score: ${proj.score} Views: ${proj.views} Platform: ${proj.platform} Featured: ${proj.featured}
  `).replace("<!--title-->", () => `
    <title>${makeLiteralChars(proj.title)} | WatermelonKatana</title>
  `).replace("<!--project-owner-->", () => String(projectOwner)));
  await proj.save();
});



app.get("/project/:id/edit", userAuth, async (req, res) => {
  const project = await Projects.findOne({ _id: req.params.id });
  const tok = res.locals.userToken;
  if (!tok || (project.posterId !== tok.id && !isadmin(tok.role)))
    return res.status(403).sendFile(__dirname + "/Middleware/403.html");
  res.sendFile(cldir + "/projects/edit.html");
}); // Edit project page, users only
app.get("/project/:id/delete", userAuth, (req, res) => res.redirect("/api/project/delete/" + req.params.id)); // Delete project route, users only

// The Editor is hosted independently; /editor routes above embed its configured URL.

// Add Editor static files for local deployments; hosted routes above use the configured remote Editor.
//app.use("/editor", express.static(__dirname + "/Editor"));

// Authors
app.get("/authors", (req, res) => { res.sendFile(cldir + "/authors.html") });

// Posts
app.get("/forum", (req, res) => sendMobilePage(req, res, "/forum/home.html")); // Forum Home/Search
app.get("/forum/post", userAuth, makeFormToken, (req, res) => res.sendFile(cldir + "/forum/publish.html")); // Publish page, users only
const Posts = require("./Database/model/Posts"); // Post page with dynamic post ID
app.get("/forum/discussion/:id", checkAuth, makeFormToken, async (req, res) => {
  var post = await Posts.findOne({ _id: req.params.id });
  if (!post) return send404(req, res);
  var tok = res.locals.userToken;
  var user = await Users.findOne({ _id: tok.id });
  var poster = post.anon ? (!isadmin(tok?.role) ? "": post.poster) + " (Anonymous)": post.poster;
  if (post.mature && (!tok || !user || !user.mature)) return res.status(403).sendFile(__dirname + "/Middleware/403.html");
  if (tok && !post.viewers.includes(tok.id)) { post.viewers.push(tok.id) }
  post.views = post.viewers.length;
  if (isMobileRequest(req)) {
    await post.save();
    return res.sendFile(cldir + "/mobile/mobile.html");
  }
  sendFileReplace(res, "./Pages/forum/discussion.html", (s) => s.replace("<!--og:meta-->", () => `
    <meta property="og:title" content="${makeLiteralChars(post.title)}"/>
    <meta property="og:type" content="website"/>
    <meta property="og:description" content="${makeLiteralChars(post.content)} \n By: ${poster} \n Views: ${post.views}"/>
  `).replace("<!--content-->", () => `
    ${makeLiteralChars(post.title)}<br>
    By: ${poster}<br>
    ${makeLiteralChars(post.content)}<br>
    ${post.tags.map(v => "#" + makeLiteralChars(v)).join(", ")}<br>
    Views: ${post.views} Featured: ${post.featured}
  `).replace("<!--title-->", () => `
    <title>${makeLiteralChars(post.title)} | WatermelonKatana Forum</title>
  `));
  await post.save();
});
app.get("/forum/discussion/:id/edit", userAuth, async (req, res) => {
  const post = await Posts.findOne({ _id: req.params.id });
  const tok = res.locals.userToken;
  if (!tok || (post.posterId !== tok.id && !isadmin(tok.role)))
    return res.status(403).sendFile(__dirname + "/Middleware/403.html");
  res.sendFile(cldir + "/forum/edit.html");
}); // Edit post page, users only
app.get("/forum/discussion/:id/delete", userAuth, (req, res) => res.redirect("/api/forum/delete/" + req.params.id)); // Delete post route, users only

// User profile page with dynamic user name
app.get("/user/:name", async (req, res) => {
  var user = await Users.findOne({ username: req.params.name });
  var showanon = false;
  if (!user) {
    user = await Users.findOne({ anonname: req.params.name });
    showanon = !!user;
  }
  if (!user) {
    return send404(req, res);
  }
  const dname = showanon ? (user.anonname || ("anon-" + String(user._id).slice(-4))) : user.username;
  const davatar = showanon ? "/images/anon_pfp.png" : user.avatar;
  const dbio = showanon ? "" : user.biography;
  const dbadges = showanon ? "" : user.badges.join(", ");
  const drole = showanon ? "Basic" : user.role;
  const userPage = wantsMobile(req)
    ? "./Pages/users/mobileuser.html"
    : "./Pages/users/user.html";
  sendFileReplace(res, userPage, (s) => s.replace("<!--og:meta-->", () => `
    <meta property="og:title" content="@${dname} on WatermelonKatana"/>
    <meta property="og:type" content="website"/>
    <meta property="og:image" content="${makeLiteralChars(davatar)}"/>
    <meta property="og:description" content="${makeLiteralChars(dbio)}"/>
  `).replace("<!--content-->", () => `
    ${dname}<br>
    ${makeLiteralChars(dbio)}<br>
    ${dbadges}<br>
    Role: ${drole}
  `).replace("<!--title-->", () => `
    <title>${dname} | WatermelonKatana</title>
  `));
});

// User self profile page, users only
app.get("/profile/edit", userAuth, (req, res) => res.sendFile(cldir + "/users/profile/edit.html"));
app.get("/profile/chpass", userAuth, (req, res) => res.sendFile(cldir + "/users/profile/chpass.html"));
app.get("/profile/verify", (req, res) => res.sendFile(cldir + "/users/profile/verification.html"));
app.get("/verified", (req, res) => res.sendFile(cldir + "/users/profile/verified.html"));
app.get("/resetpass/email", (req, res) => res.sendFile(cldir + "/users/profile/emailresetpass.html"));
app.get("/resetpass", (req, res) => res.sendFile(cldir + "/users/profile/resetpass.html"));
app.get("/verified", (req, res) => res.sendFile(cldir + "/users/profile/verified.html"));
// Notification
const { openNotification } = require("./API/Auth/auth");
app.get("/notification/:index", userAuth, openNotification);
// Report
const { openReport } = require("./API/Admin/admin");
app.get("/report/:id", adminAuth, openReport);

app.get('/sitemap.xml', async (req, res) => {
  const projects = await Projects.find({ hidden: false });
  const posts = await Posts.find({ hidden: false });
  const users = await Users.find({});
  const baseurl = `${req.protocol}://${req.get('host')}`;

  var dynamics = `
  ${projects.map((e) => `
   <url>
    <loc>${baseurl}/project/${e.id}/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.5</priority>
   </url>
  `).join('\n')}
  ${posts.map((e) => `
   <url>
    <loc>${baseurl}/forum/discussion/${e.id}/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.5</priority>
   </url>
  `).join('\n')}
  ${users.map((e) => `
   <url>
    <loc>${baseurl}/user/${e.username}/</loc>
    <changefreq>monthly</changefreq>
    <priority>0.4</priority>
   </url>`).join('\n')}`;
  res.set('Content-Type', 'application/xml');
  sendFileReplace(res, './Pages/sitemap.xml', (s) => s.replaceAll('BASE_URL',baseurl).replace('<!--dynamics-->', dynamics), true);
})

// TurboWarp page
//app.get("/turbowarp", (req, res) => res.sendFile(cldir + "/turbowarp/index.html"));

// API Pages
app.get("/api", (req, res) => res.sendFile(cldir + "/api.txt"));
app.use("/api", (req, res) => res.status(404).json({ error: "Error: API Not Found", message: "404 Error. This API does not exist, check /api for a list of supported APIs" }));

/**
 * Start the server and listen on the specified port
 */
const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(logInfo(`Server running on 0.0.0.0:${PORT}`));
});

// 404 response page
app.use((req, res) => send404(req, res));

// Set server timeout to 30 seconds
server.setTimeout(30000);

/**
 * Handle unhandled promise rejections
 */
process.on("unhandledRejection", (err) => {
  console.log(logError(`An error occurred: ${err.message}`));
  console.log(logDebug(err));
  // server.close(() => process.exit(1));
});
