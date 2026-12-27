//Mobile media uploader
//MobileUpload.attach("buttonID", {OPTIONS HERE});        -> opens file picker / camera
//MobileUpload.attachUrl("buttonID", {OPTIONS HERE});     -> opens "upload from link" prompt
//MobileUpload.fromUrl("https://...", triggerElement, {OPTIONS HERE}); -> upload from link
(function (global) {
  "use strict";
  if (global.MobileUpload) return;

  var doc = document;

  var DEFAULTS = {
    endpoint: "/api/media/upload",
    accept: "image/*",
    capture: "", //Force opens user camera, "environment" for back camera, "user" for front camera
    maxSizeMB: 10,
    targetInput: "",
    showToast: true,
    attachLink: false, //true = tapping the button offers "Choose photo" or "From link"
    urlProxy: null, //Optional: function (url) { return "/api/proxy?u=" + encodeURIComponent(url); } for sites without CORS
    onStart: null, //Receives (File | urlString, trigger)
    onUpload: null,
    onError: null
  };

  var STATUS_HINTS = {
    400: "The server couldn\u2019t understand the upload. The file may be corrupted or in an unsupported format.",
    401: "You\u2019re not logged in, or your session expired. Try logging in again.",
    403: "You don\u2019t have permission to upload here. Make sure you\u2019re logged in and have the right access.",
    404: "The upload address wasn\u2019t found. The endpoint may be wrong.",
    405: "The server doesn\u2019t accept uploads at this address.",
    408: "The upload took too long and timed out. Try a smaller file or a better connection.",
    413: "That file is too large for the server to accept. Try a smaller image.",
    415: "The server doesn\u2019t support that file type.",
    422: "The server rejected the file. It may be invalid or not an image.",
    429: "You\u2019re uploading too fast. Wait a bit and try again.",
    500: "The server hit an error while handling the upload.",
    502: "The server is temporarily unreachable. Try again in a moment.",
    503: "The server is busy or down for maintenance. Try again soon.",
    504: "The server took too long to respond. Try again."
  };

  var STYLE_ID = "mum-style";
  var CSS = `
.mum-input { position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.mum-uploading { opacity: .6; pointer-events: none; }

.mum-toast {
  --mum-bg: #2a2a2a; --mum-text: #fff; --mum-border: rgba(255, 255, 255, 0.1);
  position: fixed; left: 50%; top: calc(60px + env(safe-area-inset-top)); z-index: 10003;
  transform: translate(-50%, -8px); opacity: 0; pointer-events: none;
  display: flex; align-items: center; gap: 8px; max-width: 90%;
  padding: 10px 16px; border-radius: 20px; font-size: .9rem; font-weight: 600; font-family: inherit;
  background: var(--mum-bg); color: var(--mum-text); border: 1px solid var(--mum-border);
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.45);
  transition: opacity .2s ease, transform .2s ease;
}
html[data-theme="light"] .mum-toast { --mum-bg: #fff; --mum-text: #111; --mum-border: rgba(0, 0, 0, 0.1); }
.mum-toast.show { opacity: 1; transform: translate(-50%, 0); }
.mum-toast.ok { color: #00e676; }
html[data-theme="light"] .mum-toast.ok { color: #00a152; }
.mum-toast.err { background: rgba(255, 77, 79, 0.95); color: #fff; border-color: transparent; }
.mum-toast.err.show { pointer-events: auto; }
.mum-toast-text { overflow-wrap: anywhere; }

.mum-why {
  flex: 0 0 auto; background: none; border: 0; padding: 0; margin: 0;
  font: inherit; font-weight: 700; color: inherit; text-decoration: underline;
  cursor: pointer; white-space: nowrap; -webkit-tap-highlight-color: transparent;
}
.mum-why[hidden] { display: none; }

.mum-spin {
  display: none; flex: 0 0 auto; width: 14px; height: 14px; border-radius: 50%;
  border: 2px solid currentColor; border-right-color: transparent;
  animation: mumSpin .7s linear infinite;
}
.mum-toast.busy .mum-spin { display: block; }
@keyframes mumSpin { to { transform: rotate(360deg); } }

.mum-overlay {
  --mum-bg: #1e1e1e; --mum-text: #fff; --mum-muted: rgba(255, 255, 255, 0.7);
  --mum-border: rgba(255, 255, 255, 0.12); --mum-code: rgba(255, 255, 255, 0.06); --mum-btn: #3a3a3a;
  position: fixed; inset: 0; z-index: 10004; display: flex; align-items: center; justify-content: center;
  padding: 16px; background: rgba(0, 0, 0, 0.6); font-family: inherit;
}
html[data-theme="light"] .mum-overlay {
  --mum-bg: #fff; --mum-text: #111; --mum-muted: rgba(0, 0, 0, 0.65);
  --mum-border: rgba(0, 0, 0, 0.12); --mum-code: rgba(0, 0, 0, 0.05); --mum-btn: #e6e6e6;
}
.mum-box {
  width: 100%; max-width: 440px; max-height: 85vh; overflow: auto;
  padding: 18px; border-radius: 16px; background: var(--mum-bg); color: var(--mum-text);
  border: 1px solid var(--mum-border); box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
}
.mum-box h3 { margin: 0 0 8px; font-size: 1.1rem; }
.mum-box p { margin: 0 0 12px; font-size: .92rem; line-height: 1.4; color: var(--mum-muted); }
.mum-box pre {
  margin: 0 0 14px; padding: 10px; border-radius: 10px; background: var(--mum-code);
  font-size: .78rem; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere;
  max-height: 40vh; overflow: auto;
}
.mum-box input[type="url"] {
  width: 100%; box-sizing: border-box; margin: 0 0 14px; padding: 10px 12px;
  font: inherit; font-size: .92rem; color: var(--mum-text);
  background: var(--mum-code); border: 1px solid var(--mum-border); border-radius: 10px; outline: 0;
}
.mum-box input[type="url"]:focus { border-color: #ff4d4f; }
.mum-actions { display: flex; gap: 8px; justify-content: flex-end; }
.mum-actions button {
  font: inherit; font-weight: 600; font-size: .9rem; padding: 8px 16px; border: 0;
  border-radius: 999px; cursor: pointer; background: #ff4d4f; color: #fff;
}
.mum-actions button.alt { background: var(--mum-btn); color: var(--mum-text); }
`;

  var bindings = Object.create(null);
  var urlBindings = Object.create(null);
  var input = null;
  var toast = null, toastText = null, toastWhy = null, toastTimer = null;
  var current = null;
  var busy = false;
  var lastError = null;

  function merge(a, b) {
    var out = {}, k;
    for (k in a) out[k] = a[k];
    for (k in (b || {})) if (b[k] !== undefined) out[k] = b[k];
    return out;
  }

  function readBase64(f) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () {
        var s = String(r.result);
        resolve(s.slice(s.indexOf(",") + 1));
      };
      r.onerror = function () { reject(r.error || new Error("Couldn\u2019t read that file.")); };
      r.readAsDataURL(f);
    });
  }

  if (typeof global._arrayBufferToBase64 !== "function") {
    global._arrayBufferToBase64 = function (buffer) {
      var bytes = new Uint8Array(buffer), binary = "", chunk = 0x8000;
      for (var i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return global.btoa(binary);
    };
  }

  function ensureUI() {
    if (input) return;

    if (!doc.getElementById(STYLE_ID)) {
      var style = doc.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS;
      (doc.head || doc.documentElement).appendChild(style);
    }

    input = doc.createElement("input");
    input.type = "file";
    input.className = "mum-input";
    input.tabIndex = -1;
    input.setAttribute("aria-hidden", "true");
    input.addEventListener("change", onPicked);
    doc.body.appendChild(input);

    toast = doc.createElement("div");
    toast.className = "mum-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    var spin = doc.createElement("span");
    spin.className = "mum-spin";
    toastText = doc.createElement("span");
    toastText.className = "mum-toast-text";
    toastWhy = doc.createElement("button");
    toastWhy.type = "button";
    toastWhy.className = "mum-why";
    toastWhy.textContent = "find out why";
    toastWhy.hidden = true;
    toastWhy.addEventListener("click", function () {
      clearTimeout(toastTimer);
      toast.classList.remove("show");
      if (lastError) showErrorDetails(lastError);
    });
    toast.append(spin, toastText, toastWhy);
    doc.body.appendChild(toast);
  }

  function notify(opts, text, kind, ms, why) {
    if (!opts || opts.showToast === false) return;
    clearTimeout(toastTimer);
    toastText.textContent = text;
    toastWhy.hidden = !why;
    toast.className = "mum-toast show" + (kind ? " " + kind : "");
    if (ms) toastTimer = setTimeout(function () { toast.classList.remove("show"); }, ms);
  }

  function showErrorDetails(info) {
    var old = doc.getElementById("mum-modal");
    if (old) old.remove();

    var hint;
    if (info.local) {
      hint = "This was caught on your device before anything was sent to the server.";
    } else if (info.status) {
      hint = STATUS_HINTS[info.status] ||
        (info.status >= 500 ? "The server had a problem." : "The request was rejected.");
    } else {
      hint = "The request never got a response. Check your connection.";
    }

    var status = info.local
      ? "No request sent"
      : (info.status ? info.status + " " + (info.statusText || "") : "No response");

    var lines = [
      "Status: " + status,
      "URL: " + info.url,
      "Method: POST",
      "Time: " + new Date().toLocaleString(),
      "Error: " + (info.message || "none")
    ];
    if (!info.local) {
      lines.push("Server response: " + (info.body ? info.body.slice(0, 500) : "(empty)"));
    }
    var details = lines.join("\n");

    var overlay = doc.createElement("div");
    overlay.id = "mum-modal";
    overlay.className = "mum-overlay";
    var box = doc.createElement("div");
    box.className = "mum-box";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    var h = doc.createElement("h3");
    h.textContent = "Why your upload failed";
    var p = doc.createElement("p");
    p.textContent = hint;
    var pre = doc.createElement("pre");
    pre.textContent = details;
    var actions = doc.createElement("div");
    actions.className = "mum-actions";
    var copy = doc.createElement("button");
    copy.type = "button";
    copy.className = "alt";
    copy.textContent = "Copy";
    copy.addEventListener("click", function () {
      var done = function (t) { copy.textContent = t; };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(details).then(function () { done("Copied"); }, function () { done("Copy failed"); });
      } else {
        done("Copy failed");
      }
    });
    var close = doc.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    close.addEventListener("click", function () { overlay.remove(); });
    overlay.addEventListener("click", function (e) { if (e.target === overlay) overlay.remove(); });
    actions.append(copy, close);
    box.append(h, p, pre, actions);
    overlay.appendChild(box);
    doc.body.appendChild(overlay);
  }

  function openPicker(trigger, opts) {
    ensureUI();
    if (busy) {
      notify(opts, "Still uploading\u2026", "busy");
      return;
    }
    current = { trigger: trigger, opts: opts };
    input.accept = opts.accept;
    if (opts.capture) input.setAttribute("capture", opts.capture);
    else input.removeAttribute("capture");
    input.click();
  }

  function onPicked() {
    var f = input.files && input.files[0];
    input.value = "";
    if (!f || !current) return;
    upload(f, current.trigger, current.opts);
  }

  function fullUrl(endpoint) {
    try { return new URL(endpoint, global.location.href).href; }
    catch (e) { return endpoint; }
  }

  // ---- Upload from a local file ----
  function upload(f, trigger, opts) {
    if (/image\/\*/.test(opts.accept) && f.type && f.type.indexOf("image/") !== 0) {
      return fail(new Error("That doesn\u2019t look like an image."), trigger, opts);
    }
    if (opts.maxSizeMB && f.size > opts.maxSizeMB * 1024 * 1024) {
      return fail(new Error("That file is too big (max " + opts.maxSizeMB + " MB)."), trigger, opts);
    }
    send(readBase64(f), f.name.replace(/\.[^.]+$/, ""), trigger, opts, f);
  }

  // ---- Upload from a link ----
  function nameFromUrl(u) {
    try {
      var last = new URL(u).pathname.split("/").pop() || "";
      return decodeURIComponent(last).replace(/\.[^.]+$/, "") || "image";
    } catch (e) { return "image"; }
  }

  function uploadUrl(u, trigger, opts) {
    u = String(u || "").trim();
    if (!/^https?:\/\//i.test(u)) {
      return fail(new Error("Enter a full link starting with http:// or https://"), trigger, opts);
    }
    var target = typeof opts.urlProxy === "function" ? opts.urlProxy(u) : u;
    var p = fetch(target).then(function (res) {
      if (!res.ok) throw new Error("Couldn\u2019t download that link (HTTP " + res.status + ").");
      return res.blob();
    }, function () {
      throw new Error("That site doesn\u2019t allow its images to be fetched from here.");
    }).then(function (blob) {
      if (blob.type && blob.type.indexOf("image/") !== 0) throw new Error("That link isn\u2019t an image.");
      if (opts.maxSizeMB && blob.size > opts.maxSizeMB * 1024 * 1024) {
        throw new Error("That image is too big (max " + opts.maxSizeMB + " MB).");
      }
      return readBase64(blob);
    });
    send(p, nameFromUrl(u), trigger, opts, u);
  }

  // ---- Shared pipeline: takes a promise of base64, posts it to the endpoint ----
  function send(b64Promise, name, trigger, opts, startArg) {
    busy = true;
    trigger.classList.add("mum-uploading");
    trigger.setAttribute("aria-busy", "true");
    notify(opts, "Uploading\u2026", "busy");
    if (typeof opts.onStart === "function") opts.onStart(startArg, trigger);

    var url = fullUrl(opts.endpoint);

    b64Promise.then(function (b64) {
      var params = new URLSearchParams();
      params.set("image", b64);
      params.set("name", name);
      return fetch(opts.endpoint, { method: "POST", body: params }).catch(function (e) {
        var err = new Error((e && e.message) || "Network error");
        err.info = { local: false, status: 0, statusText: "", url: url, message: err.message, body: "" };
        throw err;
      });
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = {};
        try { data = JSON.parse(text) || {}; } catch (e) {}
        if (res.status > 206 || !data.media || !data.media.url) {
          var msg = (data.message || "Upload failed (HTTP " + res.status + ")") + (data.error ? ". " + data.error : "");
          var err = new Error(msg);
          err.info = { local: false, status: res.status, statusText: res.statusText, url: url, message: msg, body: text };
          throw err;
        }
        return data.media.url;
      });
    }).then(
      function (u) { succeed(u, trigger, opts); },
      function (err) { fail(err, trigger, opts); }
    );
  }

  function openUrlPrompt(trigger, opts) {
    ensureUI();
    if (busy) return notify(opts, "Still uploading\u2026", "busy");
    var old = doc.getElementById("mum-modal");
    if (old) old.remove();

    var overlay = doc.createElement("div");
    overlay.id = "mum-modal";
    overlay.className = "mum-overlay";
    var box = doc.createElement("div");
    box.className = "mum-box";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    var h = doc.createElement("h3");
    h.textContent = "Upload from link";
    var field = doc.createElement("input");
    field.type = "url";
    field.placeholder = "https://example.com/image.png";
    field.autocomplete = "off";
    field.autocapitalize = "off";
    field.spellcheck = false;
    var actions = doc.createElement("div");
    actions.className = "mum-actions";
    var cancel = doc.createElement("button");
    cancel.type = "button";
    cancel.className = "alt";
    cancel.textContent = "Cancel";
    var go = doc.createElement("button");
    go.type = "button";
    go.textContent = "Upload";

    function submit() {
      var v = field.value;
      overlay.remove();
      uploadUrl(v, trigger, opts);
    }
    cancel.addEventListener("click", function () { overlay.remove(); });
    go.addEventListener("click", submit);
    field.addEventListener("keydown", function (e) { if (e.key === "Enter") submit(); });
    overlay.addEventListener("click", function (e) { if (e.target === overlay) overlay.remove(); });

    actions.append(cancel, go);
    box.append(h, field, actions);
    overlay.appendChild(box);
    doc.body.appendChild(overlay);

    // Prefill from clipboard if it holds a link (silently ignored if blocked)
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(function (t) {
        if (!field.value && /^https?:\/\/\S+$/i.test((t || "").trim())) {
          field.value = t.trim(); field.select();
        }
      }, function () {});
    }
    field.focus();
  }

  function openChooser(trigger, opts) {
    ensureUI();
    if (busy) return notify(opts, "Still uploading\u2026", "busy");
    var old = doc.getElementById("mum-modal");
    if (old) old.remove();

    var overlay = doc.createElement("div");
    overlay.id = "mum-modal";
    overlay.className = "mum-overlay";
    var box = doc.createElement("div");
    box.className = "mum-box";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    var h = doc.createElement("h3");
    h.textContent = "Add image";
    var actions = doc.createElement("div");
    actions.className = "mum-actions";

    var cancel = doc.createElement("button");
    cancel.type = "button";
    cancel.className = "alt";
    cancel.textContent = "Cancel";
    var link = doc.createElement("button");
    link.type = "button";
    link.className = "alt";
    link.textContent = "From link";
    var photo = doc.createElement("button");
    photo.type = "button";
    photo.textContent = "Choose photo";

    cancel.addEventListener("click", function () { overlay.remove(); });
    link.addEventListener("click", function () { overlay.remove(); openUrlPrompt(trigger, opts); });
    // openPicker runs inside this tap, so the browser still allows the file dialog
    photo.addEventListener("click", function () { overlay.remove(); openPicker(trigger, opts); });
    overlay.addEventListener("click", function (e) { if (e.target === overlay) overlay.remove(); });

    actions.append(cancel, link, photo);
    box.append(h, actions);
    overlay.appendChild(box);
    doc.body.appendChild(overlay);
  }

  function settle(trigger) {
    busy = false;
    trigger.classList.remove("mum-uploading");
    trigger.removeAttribute("aria-busy");
  }

  function succeed(url, trigger, opts) {
    settle(trigger);
    lastError = null;
    notify(opts, "Uploaded!", "ok", 1600);

    var target = opts.targetInput ? doc.getElementById(opts.targetInput) : null;
    if (target) {
      target.value = url;
      target.dispatchEvent(new Event("input", { bubbles: true }));
      target.dispatchEvent(new Event("change", { bubbles: true }));
    }
    trigger.dispatchEvent(new CustomEvent("media-uploaded", { bubbles: true, detail: { url: url, trigger: trigger } }));
    if (typeof opts.onUpload === "function") opts.onUpload(url, trigger);
  }

  function fail(err, trigger, opts) {
    settle(trigger);
    console.error(err);
    var message = err && err.message ? err.message : "Upload failed.";
    lastError = err && err.info ? err.info : {
      local: true, status: 0, statusText: "", url: fullUrl(opts.endpoint), message: message, body: ""
    };
    notify(opts, message, "err", 8000, true);
    if (typeof opts.onError === "function") opts.onError(err, trigger);
  }

  doc.addEventListener("click", function (e) {
    for (var n = e.target; n && n !== doc; n = n.parentNode) {
      if (n.id && bindings[n.id]) {
        e.preventDefault();
        if (bindings[n.id].attachLink) openChooser(n, bindings[n.id]);
        else openPicker(n, bindings[n.id]);
        return;
      }
      if (n.id && urlBindings[n.id]) {
        e.preventDefault();
        openUrlPrompt(n, urlBindings[n.id]);
        return;
      }
    }
  });

  // ---- My uploads: pick from already uploaded media ----
  // Paste INSIDE the uploader's (function (global) { ... }),
  // directly above the line:  global.MobileUpload = {
  DEFAULTS.library = true;   // false = hide the option
  DEFAULTS.userId = "";      // set this if your user id isn't detected
  DEFAULTS.listEndpoint = "/api/media/list";

  var libStyle = doc.createElement("style");
  libStyle.textContent =
    ".mum-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(90px,1fr));gap:8px;max-height:50vh;overflow:auto;margin:0 0 12px}" +
    ".mum-grid button{aspect-ratio:1;padding:0;border:2px solid transparent;border-radius:10px;overflow:hidden;background:var(--mum-code);cursor:pointer}" +
    ".mum-grid button:hover,.mum-grid button:focus-visible{border-color:#ff4d4f}" +
    ".mum-grid img{width:100%;height:100%;object-fit:cover;display:block}" +
    ".mum-grid p{grid-column:1/-1;margin:0}" +
    ".mum-box .mum-actions{flex-wrap:wrap}";
  (doc.head || doc.documentElement).appendChild(libStyle);

  function libButton(text, alt, onClick) {
    var b = doc.createElement("button");
    b.type = "button";
    b.textContent = text;
    if (alt) b.className = "alt";
    b.addEventListener("click", onClick);
    return b;
  }

  function libModal(title) {
    ensureUI();
    var old = doc.getElementById("mum-modal");
    if (old) old.remove();
    var overlay = doc.createElement("div");
    overlay.id = "mum-modal";
    overlay.className = "mum-overlay";
    var box = doc.createElement("div");
    box.className = "mum-box";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    var h = doc.createElement("h3");
    h.textContent = title;
    var actions = doc.createElement("div");
    actions.className = "mum-actions";
    box.append(h, actions);
    overlay.appendChild(box);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) overlay.remove(); });
    doc.body.appendChild(overlay);
    return { overlay: overlay, box: box, actions: actions };
  }

  function getJson(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function findUserId(opts) {
    if (opts.userId) return Promise.resolve(opts.userId);
    return getJson("/api/auth/check").then(function (d) {
      var u = (d && (d.user || d.data)) || d || {};
      return u._id || u.id || u.uid || "";
    }).catch(function () { return ""; });
  }

  function openLibrary(trigger, opts) {
    var m = libModal("Your uploads");
    var grid = doc.createElement("div");
    grid.className = "mum-grid";
    m.box.insertBefore(grid, m.actions);
    var items = [], shown = 0, userId = "", request = 0;

    var toggle = libButton("Show everyone's", true, function () { load(!toggle.mine); });
    var more = libButton("Show more", true, render);
    m.actions.append(toggle, more, libButton("Close", false, function () { m.overlay.remove(); }));

    function message(text) {
      var p = doc.createElement("p");
      p.textContent = text;
      grid.replaceChildren(p);
    }

    function render() {
      items.slice(shown, shown + 30).forEach(function (item) {
        var id = item._id || item.id;
        var url = item.url || item.link ||
          (id ? "/api/media/get/" + id + "/" + encodeURIComponent(item.name || "image") : "");
        if (!url) return;
        var tile = libButton("", false, function () {
          m.overlay.remove();
          succeed(url, trigger, opts);
          notify(opts, "Image added", "ok", 1600);
        });
        tile.setAttribute("aria-label", item.name || "Uploaded image");
        var img = doc.createElement("img");
        img.loading = "lazy";
        img.alt = "";
        img.onerror = function () { tile.remove(); }; // skips non-images
        img.src = url;
        tile.appendChild(img);
        grid.appendChild(tile);
      });
      shown += 30;
      more.hidden = shown >= items.length;
    }

    function load(mine) {
      var ticket = ++request;
      toggle.mine = mine;
      toggle.textContent = mine ? "Show everyone's" : "Show mine";
      toggle.hidden = !userId;
      more.hidden = true;
      m.box.querySelector("h3").textContent = mine ? "Your uploads" : "Everyone's uploads";
      message("Loading\u2026");
      getJson(opts.listEndpoint + (mine ? "?poster=" + encodeURIComponent(userId) : "")).then(function (d) {
        if (ticket !== request) return;
        var list = Array.isArray(d) ? d : d.media || d.data || d.results || d.docs;
        if (!Array.isArray(list)) throw new Error("Unexpected response");
        items = list;
        shown = 0;
        if (!items.length) return message("Nothing uploaded yet.");
        grid.replaceChildren();
        render();
      }).catch(function (e) {
        console.error(e);
        if (ticket === request) message("Couldn\u2019t load uploads (" + e.message + "). Close and try again.");
      });
    }

    message("Loading\u2026");
    toggle.hidden = more.hidden = true;
    findUserId(opts).then(function (id) {
      userId = id;
      load(!!id);
    });
  }

  // Put the option into the existing upload flows
  var basePicker = openPicker;
  var baseUrlPrompt = openUrlPrompt;

  openChooser = function (trigger, opts) {
    ensureUI();
    if (busy) return notify(opts, "Still uploading\u2026", "busy");
    var m = libModal("Add image");
    m.actions.appendChild(libButton("Cancel", true, function () { m.overlay.remove(); }));
    if (opts.attachLink) {
      m.actions.appendChild(libButton("From link", true, function () { m.overlay.remove(); openUrlPrompt(trigger, opts); }));
    }
    if (opts.library) {
      m.actions.appendChild(libButton("My uploads", true, function () { openLibrary(trigger, opts); }));
    }
    m.actions.appendChild(libButton("Choose photo", false, function () { m.overlay.remove(); basePicker(trigger, opts); }));
  };

  openPicker = function (trigger, opts) {
    if (opts.library && !busy) openChooser(trigger, opts);
    else basePicker(trigger, opts);
  };

  openUrlPrompt = function (trigger, opts) {
    baseUrlPrompt(trigger, opts);
    var actions = doc.querySelector("#mum-modal .mum-actions");
    if (!busy && opts.library && actions) {
      actions.prepend(libButton("My uploads", true, function () { openLibrary(trigger, opts); }));
    }
  };

  global.MobileUpload = {
    defaults: DEFAULTS,
    attach: function (id, options) {
      id = String(id).replace(/^#/, "");
      bindings[id] = merge(DEFAULTS, options);
      return { detach: function () { delete bindings[id]; } };
    },
    detach: function (id) {
      delete bindings[String(id).replace(/^#/, "")];
    },
    attachUrl: function (id, options) {
      id = String(id).replace(/^#/, "");
      urlBindings[id] = merge(DEFAULTS, options);
      return { detach: function () { delete urlBindings[id]; } };
    },
    detachUrl: function (id) {
      delete urlBindings[String(id).replace(/^#/, "")];
    },
    fromUrl: function (url, trigger, options) {
      ensureUI();
      uploadUrl(url, trigger, merge(DEFAULTS, options));
    }
  };
})(window);