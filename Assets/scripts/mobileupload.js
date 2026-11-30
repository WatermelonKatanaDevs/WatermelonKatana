//Mobile media uploader
//MobileUpload.attach("buttonID", {OPTIONS HERE});


(function (global) {
  "use strict";
  if (global.MobileUpload) return;

  var doc = document;

  var DEFAULTS = {
    endpoint: "/api/media/upload",
    accept: "image/*",
    capture: "", //Force opens user camera, "environment" for back camera, "user" for front camera
    maxSizeMB: 0,
    targetInput: "",
    showToast: true,
    onStart: null,
    onUpload: null,
    onError: null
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
.mum-toast-text { overflow-wrap: anywhere; }

.mum-spin {
  display: none; flex: 0 0 auto; width: 14px; height: 14px; border-radius: 50%;
  border: 2px solid currentColor; border-right-color: transparent;
  animation: mumSpin .7s linear infinite;
}
.mum-toast.busy .mum-spin { display: block; }
@keyframes mumSpin { to { transform: rotate(360deg); } }
`;

  var bindings = Object.create(null);
  var input = null;
  var toast = null, toastText = null, toastTimer = null;
  var current = null;
  var busy = false;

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
    toast.append(spin, toastText);
    doc.body.appendChild(toast);
  }

  function notify(opts, text, kind, ms) {
    if (!opts || opts.showToast === false) return;
    clearTimeout(toastTimer);
    toastText.textContent = text;
    toast.className = "mum-toast show" + (kind ? " " + kind : "");
    if (ms) toastTimer = setTimeout(function () { toast.classList.remove("show"); }, ms);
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

  function upload(f, trigger, opts) {
    if (/image\/\*/.test(opts.accept) && f.type && f.type.indexOf("image/") !== 0) {
      return fail(new Error("That doesn\u2019t look like an image."), trigger, opts);
    }
    if (opts.maxSizeMB && f.size > opts.maxSizeMB * 1024 * 1024) {
      return fail(new Error("That file is too big (max " + opts.maxSizeMB + " MB)."), trigger, opts);
    }

    busy = true;
    trigger.classList.add("mum-uploading");
    trigger.setAttribute("aria-busy", "true");
    notify(opts, "Uploading\u2026", "busy");
    if (typeof opts.onStart === "function") opts.onStart(f, trigger);

    readBase64(f).then(function (b64) {
      var params = new URLSearchParams();
      params.set("image", b64);
      params.set("name", f.name.replace(/\.[^.]+$/, ""));
      return fetch(opts.endpoint, { method: "POST", body: params });
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status > 206 || !data.media || !data.media.url) {
          throw new Error((data.message || "Upload failed (HTTP " + res.status + ")") + (data.error ? ". " + data.error : ""));
        }
        return data.media.url;
      });
    }).then(
      function (url) { succeed(url, trigger, opts); },
      function (err) { fail(err, trigger, opts); }
    );
  }

  function settle(trigger) {
    busy = false;
    trigger.classList.remove("mum-uploading");
    trigger.removeAttribute("aria-busy");
  }

  function succeed(url, trigger, opts) {
    settle(trigger);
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
    notify(opts, err && err.message ? err.message : "Upload failed.", "err", 4500);
    if (typeof opts.onError === "function") opts.onError(err, trigger);
  }

  doc.addEventListener("click", function (e) {
    for (var n = e.target; n && n !== doc; n = n.parentNode) {
      if (n.id && bindings[n.id]) {
        e.preventDefault();
        openPicker(n, bindings[n.id]);
        return;
      }
    }
  });

  global.MobileUpload = {
    defaults: DEFAULTS,
    attach: function (id, options) {
      id = String(id).replace(/^#/, "");
      bindings[id] = merge(DEFAULTS, options);
      return { detach: function () { delete bindings[id]; } };
    },
    detach: function (id) {
      delete bindings[String(id).replace(/^#/, "")];
    }
  };
})(window);