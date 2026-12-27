(function(){
  if (document.getElementById("upload-container")) return;

  var style = document.createElement('style');
  style.id = 'media-upload-style';
  style.textContent = `
#upload-container {
  color: #fff;
  text-decoration: none;
  background-color: #333;
  border-radius: 10px;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
  transition: transform 0.2s, box-shadow 0.2s;
  align-items: center;
  justify-content: center;
  overflow: show;
  padding: 5px;
  position: fixed;
  width: 72vmin;
  top: calc(50% + 1.75em);
  left: 50%;
  transform: translate(-50%, -50%);
  display: none;
  z-index: 1000;
}

#link-insert {
  margin: 0px 0px 5px 0px;
  width: calc(72vmin - 10px);
}

#file-upload {
  margin: 0px 0px 5px 0px;
  width: calc(72vmin - 10px);
}

#upload-preview {
  max-width: 72vmin;
  max-height: 72vmin;
}

#upload-library {
  display: none;
  grid-template-columns: repeat(auto-fill, minmax(14vmin, 1fr));
  gap: 5px;
  max-height: 60vmin;
  overflow-y: auto;
  margin: 0px 0px 5px 0px;
}

#upload-library button {
  aspect-ratio: 1;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 10px;
  overflow: hidden;
  background: rgba(0, 0, 0, 0.2);
  cursor: pointer;
}

#upload-library button:hover,
#upload-library button:focus-visible {
  border-color: #fff;
}

#upload-library img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

#upload-library p {
  grid-column: 1 / -1;
  margin: 5px;
}

#file-upload-scope, #file-upload-more {
  display: none;
}

#upload-container.library-open > #upload-library {
  display: grid;
}

#upload-container.library-open > #link-insert,
#upload-container.library-open > #file-upload,
#upload-container.library-open > #upload-preview,
#upload-container.library-open > #file-upload-submit,
#upload-container.library-open > br {
  display: none !important;
}
`;
  (document.head || document.documentElement).appendChild(style);

  var container = document.createElement('div');
  container.id = 'upload-container';

  var link = document.createElement('input');
  link.id = 'link-insert';
  link.type = 'text';

  var file = document.createElement('input');
  file.id = 'file-upload';
  file.type = 'file';
  file.accept = 'image/*';

  var preview = document.createElement('img');
  preview.id = 'upload-preview';

  var submit = document.createElement('button');
  submit.id = 'file-upload-submit';
  submit.textContent = 'Upload';

  var cancel = document.createElement('button');
  cancel.id = 'file-upload-cancel';
  cancel.textContent = 'Cancel';

  var library = document.createElement('div');
  library.id = 'upload-library';

  function makeButton(id, text) {
    var button = document.createElement('button');
    button.id = id;
    button.type = 'button';
    button.textContent = text;
    return button;
  }

  container.appendChild(library);
  container.appendChild(link);
  container.appendChild(document.createElement('br'));
  container.appendChild(file);
  container.appendChild(document.createElement('br'));
  container.appendChild(preview);
  container.appendChild(submit);
  container.appendChild(makeButton('file-upload-library', 'My uploads'));
  container.appendChild(makeButton('file-upload-scope', ''));
  container.appendChild(makeButton('file-upload-more', 'Show more'));
  container.appendChild(cancel);
  document.body.appendChild(container);

  if (!document.__mediaUploadDelegationInstalled) {
    document.__mediaUploadDelegationInstalled = true;

    document.addEventListener('change', function(event) {
      if (event.target?.id === 'link-insert') setPreviewLink();
      else if (event.target?.id === 'file-upload') setPreview();
    });

    document.addEventListener('click', function(event) {
      if (event.target?.id === 'file-upload-submit') uploadMedia();
      else if (event.target?.id === 'file-upload-cancel') fileUploaded(null);
      else if (event.target?.id === 'file-upload-library') toggleLibrary();
      else if (event.target?.id === 'file-upload-scope') loadLibrary(!mediaLibrary.mine);
      else if (event.target?.id === 'file-upload-more') renderLibrary();
    });

    // Image error events do not bubble, so listen during capture.
    document.addEventListener('error', function(event) {
      if (event.target?.id === 'upload-preview') cancelImagePreview(event.target);
    }, true);
  }
})();

var mediaLibrary = { username: "", mine: true, items: [], shown: 0, request: 0 };

function toggleLibrary() {
  var container = document.querySelector('#upload-container');
  if (container.classList.contains('library-open')) return closeLibrary();
  container.classList.add('library-open');
  document.querySelector('#file-upload-library').textContent = 'Back';
  openLibrary();
}
function closeLibrary() {
  mediaLibrary.request++;
  document.querySelector('#upload-container').classList.remove('library-open');
  document.querySelector('#file-upload-library').textContent = 'My uploads';
  document.querySelector('#file-upload-scope').style.display = "none";
  document.querySelector('#file-upload-more').style.display = "none";
}
function libraryMessage(text) {
  var p = document.createElement('p');
  p.textContent = text;
  document.querySelector('#upload-library').replaceChildren(p);
}
async function openLibrary() {
  var ticket = ++mediaLibrary.request;
  libraryMessage("Loading\u2026");
  var username = "";
  try {
    var data = await (await fetch("/api/auth/check")).json();
    username = data.user?.username || "";
  } catch (error) {
    console.log(error);
  }
  if (ticket !== mediaLibrary.request) return;
  mediaLibrary.username = username;
  loadLibrary(!!username);
}
async function loadLibrary(mine) {
  var ticket = ++mediaLibrary.request;
  var scope = document.querySelector('#file-upload-scope');
  mediaLibrary.mine = mine;
  scope.textContent = mine ? "Show everyone's" : "Show mine";
  scope.style.display = mediaLibrary.username ? "inline-block" : "none";
  document.querySelector('#file-upload-more').style.display = "none";
  libraryMessage("Loading\u2026");
  try {
    var res = await fetch("/api/media/list" + (mine ? "?poster=" + encodeURIComponent(mediaLibrary.username) : ""));
    var data = await res.json();
    if (!res.ok) throw data;
    if (ticket !== mediaLibrary.request) return;
    mediaLibrary.items = data.media.slice().sort((a, b) => b.uploadedAt - a.uploadedAt);
    mediaLibrary.shown = 0;
    if (!mediaLibrary.items.length) return libraryMessage("Nothing uploaded yet.");
    document.querySelector('#upload-library').replaceChildren();
    renderLibrary();
  } catch (error) {
    console.log(error);
    if (ticket === mediaLibrary.request) libraryMessage("Couldn\u2019t load uploads. Press Back and try again.");
  }
}
function renderLibrary() {
  var grid = document.querySelector('#upload-library');
  mediaLibrary.items.slice(mediaLibrary.shown, mediaLibrary.shown + 30).forEach((item) => {
    var tile = document.createElement('button');
    tile.type = 'button';
    tile.title = item.name;
    var img = document.createElement('img');
    img.loading = 'lazy';
    img.alt = item.name;
    img.onerror = () => tile.remove();
    img.src = item.url;
    tile.onclick = () => fileUploaded(item.url);
    tile.appendChild(img);
    grid.appendChild(tile);
  });
  mediaLibrary.shown += 30;
  document.querySelector('#file-upload-more').style.display =
    mediaLibrary.shown < mediaLibrary.items.length ? "inline-block" : "none";
}
function getFileUpload(url) {
  var container = document.querySelector("#upload-container");
  container.style.display = "block";
  closeLibrary();
  var link = document.querySelector('#link-insert');
  link.value = url||"";
  if (url) setPreviewLink();
  else cancelImagePreview(document.querySelector('#upload-preview'));
  return new Promise((resolve)=>{
    window.onfileupload = resolve;
  });
}
async function uploadMedia() {
  var elem = document.querySelector('#file-upload');
  var link = document.querySelector('#link-insert');
  if (link.value || !elem.value) return fileUploaded(link.value);
  var file = elem.files[0];
  var buf = await file.arrayBuffer();
  var b64 = _arrayBufferToBase64(buf);
  var params = new URLSearchParams();
  params.set("image",b64);
  params.set("name",file.name.replace(/\.[^.]+$/,"") );
  try {
    var res = await fetch("/api/media/upload",{
      method: 'POST',
      body: params
    });
    var data = await res.json();
    if (res.status > 206) throw data;
    fileUploaded(data.media.url);
  } catch (error) {
    alert(JSON.stringify(error));
    console.log(error);
    fileUploaded(null);
  }
}
async function setPreview() {
  var link = document.querySelector('#link-insert');
  var elem = document.querySelector('#file-upload');
  var img = document.querySelector('#upload-preview');
  var file = elem.files[0];
  if (!file) return;
  var buf = await file.arrayBuffer();
  var b64 = _arrayBufferToBase64(buf);
  var url = "data:"+file.type+";base64,"+b64;
  img.src = url;
  img.style.display = "block";
  img.style.margin = "0px 0px 5px 0px";
  link.value = "";
}
async function setPreviewLink() {
  var link = document.querySelector('#link-insert');
  var elem = document.querySelector('#file-upload');
  var img = document.querySelector('#upload-preview');
  img.src = link.value;
  img.style.display = "block";
  img.style.margin = "0px 0px 5px 0px";
  elem.value = "";
}
function cancelImagePreview(img) {
  img.src = "";
  img.style.display = "none";
  img.style.margin = "0px 0px 0px 0px";
}
function fileUploaded(url) {
  var container = document.querySelector("#upload-container");
  var img = document.querySelector('#upload-preview');
  var elem = document.querySelector('#file-upload');
  container.style.display = "none";
  closeLibrary();
  cancelImagePreview(img);
  elem.value = "";
  if (typeof window.onfileupload === 'function') {
    var resolve = window.onfileupload;
    window.onfileupload = null;
    resolve(url);
  }
}
function _arrayBufferToBase64( buffer ) {
  var binary = '';
  var bytes = new Uint8Array( buffer );
  var len = bytes.byteLength;
  for (var i = 0; i < len; i++) {
    binary += String.fromCharCode( bytes[ i ] );
  }
  return window.btoa( binary );
}



/*
(function(){
  if (document.getElementById("upload-container")) return;

  var style = document.createElement('style');
  style.id = 'media-upload-style';
  style.textContent = `
#upload-container {
  color: #fff;
  text-decoration: none;
  background-color: #333;
  border-radius: 10px;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
  transition: transform 0.2s, box-shadow 0.2s;
  align-items: center;
  justify-content: center;
  overflow: show;
  padding: 5px;
  position: fixed;
  width: 72vmin;
  top: calc(50% + 1.75em);
  left: 50%;
  transform: translate(-50%, -50%);
  display: none;
  z-index: 1000;
}

#link-insert {
  margin: 0px 0px 5px 0px;
  width: calc(72vmin - 10px);
}

#file-upload {
  margin: 0px 0px 5px 0px;
  width: calc(72vmin - 10px);
}

#upload-preview {
  max-width: 72vmin;
  max-height: 72vmin;
}
`;
  (document.head || document.documentElement).appendChild(style);

  var container = document.createElement('div');
  container.id = 'upload-container';

  var link = document.createElement('input');
  link.id = 'link-insert';
  link.type = 'text';

  var file = document.createElement('input');
  file.id = 'file-upload';
  file.type = 'file';
  file.accept = 'image/*';

  var preview = document.createElement('img');
  preview.id = 'upload-preview';

  var submit = document.createElement('button');
  submit.id = 'file-upload-submit';
  submit.textContent = 'Upload';

  var cancel = document.createElement('button');
  cancel.id = 'file-upload-cancel';
  cancel.textContent = 'Cancel';

  container.appendChild(link);
  container.appendChild(document.createElement('br'));
  container.appendChild(file);
  container.appendChild(document.createElement('br'));
  container.appendChild(preview);
  container.appendChild(submit);
  container.appendChild(cancel);
  document.body.appendChild(container);

  if (!document.__mediaUploadDelegationInstalled) {
    document.__mediaUploadDelegationInstalled = true;

    document.addEventListener('change', function(event) {
      if (event.target?.id === 'link-insert') setPreviewLink();
      else if (event.target?.id === 'file-upload') setPreview();
    });

    document.addEventListener('click', function(event) {
      if (event.target?.id === 'file-upload-submit') uploadMedia();
      else if (event.target?.id === 'file-upload-cancel') fileUploaded(null);
    });

    // Image error events do not bubble, so listen during capture.
    document.addEventListener('error', function(event) {
      if (event.target?.id === 'upload-preview') cancelImagePreview(event.target);
    }, true);
  }
})();

function getFileUpload(url) {
  var container = document.querySelector("#upload-container");
  container.style.display = "block";
  var link = document.querySelector('#link-insert');
  link.value = url||"";
  if (url) setPreviewLink();
  else cancelImagePreview(document.querySelector('#upload-preview'));
  return new Promise((resolve)=>{
    window.onfileupload = resolve;
  });
}
async function uploadMedia() {
  var elem = document.querySelector('#file-upload');
  var link = document.querySelector('#link-insert');
  if (link.value || !elem.value) return fileUploaded(link.value);
  var file = elem.files[0];
  var buf = await file.arrayBuffer();
  var b64 = _arrayBufferToBase64(buf);
  var params = new URLSearchParams();
  params.set("image",b64);
  params.set("name",file.name.replace(/\.[^.]+$/,"") );
  try {
    var res = await fetch("/api/media/upload",{
      method: 'POST',
      body: params
    });
    var data = await res.json();
    if (res.status > 206) throw data;
    fileUploaded(data.media.url);
  } catch (error) {
    alert(JSON.stringify(error));
    console.log(error);
    fileUploaded(null);
  }
}
async function setPreview() {
  var link = document.querySelector('#link-insert');
  var elem = document.querySelector('#file-upload');
  var img = document.querySelector('#upload-preview');
  var file = elem.files[0];
  if (!file) return;
  var buf = await file.arrayBuffer();
  var b64 = _arrayBufferToBase64(buf);
  var url = "data:"+file.type+";base64,"+b64;
  img.src = url;
  img.style.display = "block";
  img.style.margin = "0px 0px 5px 0px";
  link.value = "";
}
async function setPreviewLink() {
  var link = document.querySelector('#link-insert');
  var elem = document.querySelector('#file-upload');
  var img = document.querySelector('#upload-preview');
  img.src = link.value;
  img.style.display = "block";
  img.style.margin = "0px 0px 5px 0px";
  elem.value = "";
}
function cancelImagePreview(img) {
  img.src = "";
  img.style.display = "none";
  img.style.margin = "0px 0px 0px 0px";
}
function fileUploaded(url) {
  var container = document.querySelector("#upload-container");
  var img = document.querySelector('#upload-preview');
  var elem = document.querySelector('#file-upload');
  container.style.display = "none";
  cancelImagePreview(img);
  elem.value = "";
  if (typeof window.onfileupload === 'function') {
    var resolve = window.onfileupload;
    window.onfileupload = null;
    resolve(url);
  }
}
function _arrayBufferToBase64( buffer ) {
  var binary = '';
  var bytes = new Uint8Array( buffer );
  var len = bytes.byteLength;
  for (var i = 0; i < len; i++) {
    binary += String.fromCharCode( bytes[ i ] );
  }
  return window.btoa( binary );
}
*/