(function () {
  function initializeMediaUpload() {
    var container = document.getElementById("upload-container");

    // A popup created by the previous backdrop-based build may still be
    // nested inside a hidden backdrop if the page reused its DOM.
    if (container && container.parentElement && container.parentElement.id === "media-upload-backdrop") {
      var staleBackdrop = container.parentElement;
      (document.body || document.documentElement).appendChild(container);
      if (staleBackdrop.parentNode) staleBackdrop.parentNode.removeChild(staleBackdrop);
    }

    if (!container) {
      var style = document.createElement("style");
      style.id = "media-upload-style";
      style.textContent = [
        "#upload-container { color:#fff; background-color:#333; border-radius:10px; box-shadow:0 4px 16px rgba(0,0,0,.3); padding:12px; position:fixed; width:min(560px,calc(100vw - 32px)); max-height:85vh; overflow:auto; top:50%; left:50%; transform:translate(-50%,-50%); display:none; z-index:2147483000; box-sizing:border-box; }",
        "#upload-container input[type=text], #upload-container input[type=file] { display:block; width:100%; max-width:100%; box-sizing:border-box; margin:0 0 10px; }",
        "#upload-preview { display:none; max-width:100%; max-height:55vh; object-fit:contain; margin:0 auto 10px; }",
        "#upload-status { min-height:1.2em; margin:6px 0; overflow-wrap:anywhere; }",
        "#upload-status[data-error=true] { color:#ff8585; }",
        "#upload-actions { display:flex; justify-content:flex-end; gap:8px; }",
        "#upload-container button:disabled { opacity:.6; cursor:wait; }"
      ].join("\n");
      (document.head || document.documentElement).appendChild(style);

      container = document.createElement("div");
      container.id = "upload-container";
      container.innerHTML = [
        '<label for="link-insert">Image URL</label>',
        '<input id="link-insert" type="text" placeholder="https://… or /api/media/…">',
        '<label for="file-upload">Or choose an image file</label>',
        '<input id="file-upload" type="file" accept="image/*">',
        '<img id="upload-preview" alt="Image preview">',
        '<p id="upload-status" role="status" aria-live="polite"></p>',
        '<div id="upload-actions">',
        '<button id="file-upload-submit" type="button">Upload</button>',
        '<button id="file-upload-cancel" type="button">Cancel</button>',
        '</div>'
      ].join("");
      (document.body || document.documentElement).appendChild(container);
    }

    var link = container.querySelector("#link-insert");
    var file = container.querySelector("#file-upload");
    var preview = container.querySelector("#upload-preview");
    var status = container.querySelector("#upload-status");
    var submit = container.querySelector("#file-upload-submit");
    var cancel = container.querySelector("#file-upload-cancel");

    if (!link || !file || !preview || !status || !submit || !cancel) {
      console.error("Media upload dialog could not initialize: required controls are missing.");
      return;
    }

    var resolvePending = null;
    var previewObjectUrl = null;
    var activeController = null;
    var activeReader = null;
    var uploading = false;
    var previousFocus = null;
    var MAX_UPLOAD_BYTES = 22 * 1024 * 1024;

    function message(text, isError) {
      status.textContent = text || "";
      status.dataset.error = isError ? "true" : "false";
    }

    function clearPreview() {
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
        previewObjectUrl = null;
      }
      preview.removeAttribute("src");
      preview.style.display = "none";
    }

    function previewFile() {
      var selected = file.files && file.files[0];
      link.value = "";
      clearPreview();
      if (!selected) return;

      if (!selected.type || !selected.type.startsWith("image/")) {
        file.value = "";
        message("Please choose an image file.", true);
        return;
      }

      previewObjectUrl = URL.createObjectURL(selected);
      preview.src = previewObjectUrl;
      preview.style.display = "block";
      message(selected.name, false);
    }

    function previewLink() {
      var value = link.value.trim();
      file.value = "";
      clearPreview();
      if (!value) {
        message("", false);
        return;
      }
      preview.src = value;
      preview.style.display = "block";
      message("", false);
    }

    function closeDialog(url) {
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
      if (activeReader && activeReader.readyState === FileReader.LOADING) {
        activeReader.abort();
      }
      activeReader = null;
      uploading = false;
      submit.disabled = false;
      submit.textContent = "Upload";
      container.style.setProperty("display", "none", "important");
      clearPreview();
      file.value = "";
      link.value = "";
      message("", false);

      var resolve = resolvePending;
      resolvePending = null;
      window.onfileupload = null;
      if (resolve) resolve(url || null);

      if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
      previousFocus = null;
    }

    function openDialog(initialUrl) {
      if (resolvePending) closeDialog(null);

      return new Promise(function (resolve) {
        resolvePending = resolve;
        window.onfileupload = resolve;
        previousFocus = document.activeElement;
        uploading = false;
        submit.disabled = false;
        submit.textContent = "Upload";
        file.value = "";
        link.value = initialUrl || "";
        clearPreview();
        message("", false);

        if (initialUrl) previewLink();

        // Retain the original single-element popup. Inline important styles
        // override any stale display/position rule from an older cached build.
        container.style.setProperty("position", "fixed", "important");
        container.style.setProperty("display", "block", "important");
        container.style.setProperty("visibility", "visible", "important");
        container.style.setProperty("opacity", "1", "important");
        container.style.setProperty("z-index", "2147483000", "important");
        container.style.setProperty("top", "50%", "important");
        container.style.setProperty("left", "50%", "important");
        container.style.setProperty("transform", "translate(-50%, -50%)", "important");
        link.focus();
      });
    }

    function readImage(selected) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        activeReader = reader;
        reader.onload = function () {
          if (activeReader === reader) activeReader = null;
          var value = String(reader.result || "");
          var comma = value.indexOf(",");
          if (comma < 0) return reject(new Error("Could not read the selected image."));
          resolve(value.slice(comma + 1));
        };
        reader.onerror = function () {
          if (activeReader === reader) activeReader = null;
          reject(reader.error || new Error("Could not read the selected image."));
        };
        reader.onabort = function () {
          if (activeReader === reader) activeReader = null;
          var error = new Error("Image read cancelled.");
          error.name = "AbortError";
          reject(error);
        };
        reader.readAsDataURL(selected);
      });
    }

    async function upload() {
      if (uploading) return;

      var imageUrl = link.value.trim();
      if (imageUrl) {
        closeDialog(imageUrl);
        return;
      }

      var selected = file.files && file.files[0];
      if (!selected) {
        message("Choose an image file or enter an image URL first.", true);
        return;
      }
      if (!selected.type || !selected.type.startsWith("image/")) {
        message("Please choose an image file.", true);
        return;
      }
      if (selected.size > MAX_UPLOAD_BYTES) {
        message("Image is too large. Choose a file smaller than 22 MB.", true);
        return;
      }

      uploading = true;
      submit.disabled = true;
      submit.textContent = "Uploading…";
      message("Preparing image…", false);

      var controller = new AbortController();
      activeController = controller;

      try {
        var base64 = await readImage(selected);
        if (controller.signal.aborted) return;

        var params = new URLSearchParams();
        params.set("image", base64);
        params.set("name", selected.name.replace(/\.[^.]+$/, ""));

        message("Uploading image…", false);
        var response = await fetch("/api/media/upload", {
          method: "POST",
          body: params,
          signal: controller.signal
        });
        var data = await response.json().catch(function () { return {}; });

        if (!response.ok || !data.media || !data.media.url) {
          throw new Error(data.error || data.message || ("Upload failed (HTTP " + response.status + ")."));
        }

        activeController = null;
        closeDialog(data.media.url);
      } catch (error) {
        if (controller.signal.aborted || (error && error.name === "AbortError")) return;
        activeController = null;
        uploading = false;
        submit.disabled = false;
        submit.textContent = "Upload";
        message(error && error.message ? error.message : "Upload failed. Please try again.", true);
        console.error("Media upload failed:", error);
      }
    }

    if (container.dataset.mediaUploadBound !== "true") {
      file.addEventListener("change", previewFile);
      link.addEventListener("input", previewLink);
      preview.addEventListener("error", function () {
        if (link.value.trim()) {
          clearPreview();
          message("That image URL could not be previewed. Check the URL and try again.", true);
        }
      });
      submit.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        upload();
      });
      cancel.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        closeDialog(null);
      });
      document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && getComputedStyle(container).display !== "none") {
          closeDialog(null);
        }
      });
      container.dataset.mediaUploadBound = "true";
    }

    window.getFileUpload = openDialog;
    window.uploadMedia = upload;
    window.setPreview = previewFile;
    window.setPreviewLink = previewLink;
    window.cancelImagePreview = clearPreview;
    window.fileUploaded = closeDialog;
  }

  if (document.body) {
    initializeMediaUpload();
  } else {
    document.addEventListener("DOMContentLoaded", initializeMediaUpload, { once: true });
  }
})();
