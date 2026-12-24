const fs = require("fs");
const path = require("path");

const IMAGE_ASSET_EXTENSIONS = new Set([
  ".avif",
  ".bmp",
  ".gif",
  ".ico",
  ".jpeg",
  ".jpg",
  ".png",
  ".svg",
  ".tif",
  ".tiff",
  ".webp"
]);

class Redirecter {
  constructor(app, root, base, rebase, startPath) {
    this.assetsDir = path.join(root, base);
    this.pathExtension = rebase;
    startPath = startPath || "";
    app.use(startPath, this.redirectService.bind(this));
  }
  redirectService(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") return next();

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(req.path);
    } catch {
      return next();
    }
    if (decodedPath.includes("\0")) return next();

    // Resolve the requested path and ensure it remains inside Assets.
    const relativeRequestPath = decodedPath.replace(/^[/\\]+/, "").replace(/[\\/]+/g, path.sep);
    const localFile = path.resolve(this.assetsDir, relativeRequestPath);
    const assetRelativePath = path.relative(this.assetsDir, localFile);

    if (
      assetRelativePath === ".." ||
      assetRelativePath.startsWith(".." + path.sep) ||
      path.isAbsolute(assetRelativePath)
    ) {
      return next();
    }

    fs.stat(localFile, (err, stats) => {
      if (err || !stats.isFile()) return next();

      const extension = path.extname(localFile).toLowerCase();
      if (!IMAGE_ASSET_EXTENSIONS.has(extension)) {
        // Serve code and other non-image assets from this server. sendFile uses
        // the optimized build when one exists, falling back to the source file.
        return res.sendFile(localFile);
      }

      // Image URLs use GitHub's raw file host; preserve cache-busting query strings.
      const cdnPath = assetRelativePath
        .split(path.sep)
        .map(segment => encodeURIComponent(segment))
        .join("/");
      const queryIndex = req.originalUrl.indexOf("?");
      const search = queryIndex !== -1 ? req.originalUrl.slice(queryIndex) : "";

      return res.redirect(302, this.pathExtension + "/" + cdnPath + search);
    });
  }
}

module.exports = { Redirecter }