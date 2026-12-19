  /* ==========================================================================
    WatermelonKatana mobile app script
    Sections:
      1. DOM references & shared state
      2. Utilities
      3. API layer & infinite lists
      4. Shared UI builders (project card, poster row, forum card)
      5. Home & Search
      6. Forum list
      7. Forum post view (comments, swipe-to-reply, delete)
      8. Auth state & notifications
      9. Profile (login / account)
    10. Settings
    11. Compose (new project / forum post)
    12. About view
    13. Page navigation & swipe between tabs
    14. Page mount / unmount lifecycle
    15. Touch behaviour tweaks
    16. Add-to-home-screen prompt
    17. Init
    ========================================================================== */
  //All this organized shit was purely Claude im honestly not tryna do allat

  /* ==========================================================================
    1. DOM REFERENCES & SHARED STATE
    (all `const`/`let` live up here so nothing is touched before it exists)
    ========================================================================== */

  // Overlays
  const aboutView = document.getElementById("about-view");
  const aboutScroll = document.getElementById("about-scroll");
  const postView = document.getElementById("post-view");
  const pvScroll = document.getElementById("pv-scroll");
  const notifView = document.getElementById("notif-view");
  const notifScroll = document.getElementById("notif-scroll");
  const notifBadge = document.getElementById("notif-badge");
  const composeView = document.getElementById("compose-view");
  const composeScroll = document.getElementById("compose-scroll");

  // Pages
  const profileRoot = document.getElementById("profile-root");
  const settingsRoot = document.getElementById("settings-root");
  const searchInput = document.getElementById("search-input");
  const forumSearch = document.getElementById("forum-search");
  const track = document.getElementById("track");
  const viewport = document.getElementById("viewport");
  const navIcons = document.querySelectorAll("#bottom-navbar .nav-btn");

  // Constants
  const PAGE_SIZE = 30;
  const SWIPE_TRIGGER = 64;
  const SWIPE_MAX = 90;
  const TOTAL_PAGES = 5;
  const TAB_PATHS = ["/", "/profile", "/search", "/forum", "/preferences"];
  const FORUM_PLACEHOLDERS = {
    all: "Search title, author, or tags…",
    title: "Search by post title…",
    author: "Search by author name…",
    tags: "Search by tags (e.g. game, help)…"
  };
  const STATUS_HINTS = {
    400: "The server rejected the request as malformed. The comment data may not match what it expects, or it failed a validation rule.",
    401: "You aren't logged in.",
    403: "You don't have permission to comment.",
    404: "The post or the comment route wasn't found.",
    405: "The server doesn't accept this request method on that route.",
    413: "The comment is too large.",
    429: "You're sending comments too fast. Wait a moment and try again.",
    500: "The server hit an internal error."
  };

  // API caches / infinite list bookkeeping
  const apiCache = new Map();
  const apiPageCache = new Map();
  const infiniteLists = new Map();
  const loadTokens = {};

  // Auth & notifications
  let authData = null;
  let authMode = "login";
  let notifs = [];
  let serverNotifs = [];
  let deleteChain = Promise.resolve();
  const pendingDeletes = new Set();
  const notifUsers = {};
  let mobileWidgetbotScript = null;

  // Search / forum
  let searchTimer = null;
  let browseSort = "score";
  let forumMode = "all";
  let forumTimer = null;

  // Post view
  let openPostId = null;
  let openPostData = null;
  let sw = null; // active comment swipe

  // Compose
  let composeMode = "project";

  // Page navigation
  let currentIndex = 0;
  let startX = 0, startY = 0, deltaX = 0;
  let isDragging = false;
  let axis = null;
  let justSwiped = false;
  let unloadTimer = null;
  let tapStart = null;
  let lastTap = 0;
  const mountedPages = new Set();
  
  let notifTab = "notifications"; // "notifications" | "newsletter"

  /* ==========================================================================
    2. UTILITIES
    ========================================================================== */

  function abs(url) {
    if (!url) return "";
    return /^https?:\/\//.test(url) ? url : (url.startsWith("/") ? url : "/" + url);
  }

  function safeSrc(url, fallback) {
    return /^(https?:\/\/|\/)/.test(url || "") && !/["'<>]/.test(url) ? url : fallback;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderText(str) {
    return window.convertMarkdown(str);
  }

  function stripFormat(str) {
    return String(str ?? "")
      .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|\/)[^\s)]+\)/g, "$1")
      .replace(/\*\*([\s\S]+?)\*\*/g, "$1")
      .replace(/__([\s\S]+?)__/g, "$1")
      .replace(/~~([\s\S]+?)~~/g, "$1")
      .replace(/\*([^\s*](?:[\s\S]*?[^\s*])?)\*/g, "$1");
  }

  function timeAgo(t) {
    t = Number(t) || 0;
    if (!t) return "";
    const s = (Date.now() - t) / 1000;
    const units = [["year", 31557600], ["month", 2629800], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
    for (const [name, secs] of units) {
      const n = Math.floor(s / secs);
      if (n >= 1) return n + " " + name + (n > 1 ? "s" : "") + " ago";
    }
    return "just now";
  }

  function tagLine(tags) {
    return (Array.isArray(tags) ? tags : []).map(t => "#" + t).join(", ");
  }

  function parseTags(str) {
    return String(str || "").split(",").map(t => t.trim().replace(/^#/, "")).filter(Boolean);
  }

  function splitTags(q) {
    return q.split(/[\s,]+/).map(t => t.replace(/^#/, "")).filter(Boolean);
  }

  function focalImg(url, pos, fallback) {
  pos = pos || {};
  const clamp = (v, lo, hi, d) => { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  const x = clamp(pos.x, 0, 100, 50), y = clamp(pos.y, 0, 100, 50), zoom = clamp(pos.zoom, 100, 400, 100);
  return `<img alt="" src="${esc(safeSrc(url, fallback))}" style="object-position:${x}% ${y}%;transform:scale(${zoom / 100});transform-origin:${x}% ${y}%;cursor:zoom-in;-webkit-tap-highlight-color:transparent" onclick="event.stopPropagation();openImgViewer(this.src)">`;
}

let imgViewer = null;
function openImgViewer(src) {
  if (imgViewer) return;

  // inject styles once
  if (!document.getElementById('iv-style')) {
    const st = document.createElement('style');
    st.id = 'iv-style';
    st.textContent = `
      .img-viewer{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.94);display:flex;align-items:center;justify-content:center;
        touch-action:none;overscroll-behavior:none;user-select:none;-webkit-user-select:none;height:100vh;height:100dvh;
        animation:ivFade .18s ease}
      .img-viewer .iv-img{max-width:100%;max-height:100%;object-fit:contain;will-change:transform;pointer-events:none;
        -webkit-touch-callout:none;transform-origin:center center}
      .img-viewer .iv-close{position:absolute;top:calc(env(safe-area-inset-top,0px) + 12px);right:calc(env(safe-area-inset-right,0px) + 12px);
        width:44px;height:44px;border-radius:50%;border:0;background:rgba(255,255,255,.16);color:#fff;font-size:28px;line-height:1;
        display:flex;align-items:center;justify-content:center;z-index:2;-webkit-tap-highlight-color:transparent;
        backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
      .img-viewer .iv-hint{position:absolute;bottom:calc(env(safe-area-inset-bottom,0px) + 18px);left:0;right:0;text-align:center;
        color:rgba(255,255,255,.55);font:13px system-ui,sans-serif;pointer-events:none;transition:opacity .4s}
      @keyframes ivFade{from{opacity:0}to{opacity:1}}`;
    document.head.appendChild(st);
  }

  const v = document.createElement('div');
  v.className = 'img-viewer';
  v.innerHTML = '<button class="iv-close" aria-label="Close">&times;</button><img class="iv-img" alt="" draggable="false"><div class="iv-hint">Pinch or double-tap to zoom</div>';
  const img = v.querySelector('.iv-img');
  const closeBtn = v.querySelector('.iv-close');
  const hint = v.querySelector('.iv-hint');
  img.src = src;
  document.body.appendChild(v);
  imgViewer = v;
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  setTimeout(() => { hint.style.opacity = 0; }, 1800);

  let s = 1, tx = 0, ty = 0;
  const MAX = 5;
  const pts = new Map();
  let lastDist = 0, lastTap = 0, lastTapX = 0, lastTapY = 0;
  let startX = 0, startY = 0, startT = 0, travel = 0;

  const apply = (animate) => {
    img.style.transition = animate ? 'transform .22s ease' : 'none';
    img.style.transform = `translate(${tx}px,${ty}px) scale(${s})`;
  };
  const clampPan = () => {
    const mx = Math.max(0, (img.clientWidth * s - v.clientWidth) / 2);
    const my = Math.max(0, (img.clientHeight * s - v.clientHeight) / 2);
    tx = Math.max(-mx, Math.min(mx, tx));
    ty = Math.max(-my, Math.min(my, ty));
  };
  const zoomAt = (ns, px, py) => {
    ns = Math.max(1, Math.min(MAX, ns));
    const r = v.getBoundingClientRect();
    const cx = px - r.left - r.width / 2, cy = py - r.top - r.height / 2;
    tx = cx - (cx - tx) * (ns / s);
    ty = cy - (cy - ty) * (ns / s);
    s = ns;
    if (s === 1) { tx = 0; ty = 0; }
  };
  const close = () => {
    document.removeEventListener('keydown', onKey);
    v.remove();
    imgViewer = null;
    document.body.style.overflow = prevOverflow;
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  closeBtn.addEventListener('click', (e) => { e.stopPropagation(); close(); });

  const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const mid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

  v.addEventListener('pointerdown', (e) => {
    if (e.target === closeBtn) return;
    v.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { startX = e.clientX; startY = e.clientY; startT = Date.now(); travel = 0; }
    if (pts.size === 2) { lastDist = dist(); travel = 999; }
  });

  v.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;

    if (pts.size === 2) {
      const d = dist(), m = mid();
      if (lastDist) zoomAt(s * (d / lastDist), m.x, m.y);
      lastDist = d;
      clampPan();
      apply(false);
    } else if (pts.size === 1) {
      travel += Math.abs(dx) + Math.abs(dy);
      if (s === 1) {
        // swipe-down-to-dismiss
        ty += dy;
        v.style.background = `rgba(0,0,0,${Math.max(0.3, 0.94 - Math.abs(ty) / 500)})`;
      } else {
        tx += dx; ty += dy;
        clampPan();
      }
      apply(false);
    }
  });

  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    const wasSingle = pts.size === 1;
    pts.delete(e.pointerId);
    lastDist = 0;

    if (pts.size === 1) return; // lifted one finger of a pinch

    if (wasSingle) {
      const isTap = travel < 10 && Date.now() - startT < 300;
      if (isTap) {
        const now = Date.now();
        if (now - lastTap < 300 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 40) {
          zoomAt(s > 1.05 ? 1 : 2.5, e.clientX, e.clientY);
          clampPan(); apply(true);
          lastTap = 0;
        } else {
          lastTap = now; lastTapX = e.clientX; lastTapY = e.clientY;
          if (e.target === v && s === 1) setTimeout(() => { if (lastTap === now) close(); }, 310);
        }
      } else if (s === 1) {
        if (Math.abs(ty) > 120) { close(); return; }
        ty = 0; v.style.background = ''; apply(true);
      } else {
        clampPan(); apply(true);
      }
    } else {
      if (s < 1.05) { s = 1; tx = 0; ty = 0; }
      clampPan(); apply(true);
    }
  };
  v.addEventListener('pointerup', end);
  v.addEventListener('pointercancel', end);

  // mouse wheel zoom (handy for desktop testing)
  v.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
    clampPan(); apply(false);
  }, { passive: false });
}

  function setMsg(el, text, ok) {
    el.textContent = text;
    el.className = "set-msg" + (text ? (ok ? " ok" : " err") : "");
  }

  async function jsonRequest(method, path, body) {
    const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let data = {};
    try { data = await res.json(); } catch (err) {}
    if (res.status >= 400) {
      throw new Error((data.message || "Something went wrong") + (data.error ? ". " + data.error : ""));
    }
    return data;
  }

  function extractList(data) {
    return Array.isArray(data) ? data : (data.projects || data.posts || data.results || data.list || data.data || []);
  }

  function themeNow() {
    try { return localStorage.getItem("color-scheme") === "light" ? "light" : "dark"; } catch (err) { return "dark"; }
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
  }

  function setTheme(theme) {
    try { localStorage.setItem("color-scheme", theme); } catch (err) {}
    applyTheme(theme);
    renderSettings();
  }


  /* ==========================================================================
    3. API LAYER & INFINITE LISTS
    ========================================================================== */

  function nextToken(id) {
    loadTokens[id] = (loadTokens[id] || 0) + 1;
    return loadTokens[id];
  }

  async function apiGet(path) {
    const hit = apiCache.get(path);
    if (hit && Date.now() - hit.time < 60000) return hit.list;
    const res = await fetch(path);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const list = extractList(await res.json());
    if (apiCache.size > 30) apiCache.delete(apiCache.keys().next().value);
    apiCache.set(path, { time: Date.now(), list });
    return list;
  }

  async function apiGetPage(path, page) {
    const url = path + (path.includes("?") ? "&" : "?") + "page=" + page;
    const hit = apiPageCache.get(url);
    if (hit && Date.now() - hit.time < 60000) return hit.result;

    const res = await fetch(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const list = extractList(await res.json());
    const result = { list, hasMore: list.length === PAGE_SIZE };

    if (apiPageCache.size > 60) apiPageCache.delete(apiPageCache.keys().next().value);
    apiPageCache.set(url, { time: Date.now(), result });
    return result;
  }

  function stopInfiniteList(id, invalidate = true) {
    const state = infiniteLists.get(id);
    if (state) {
      if (state.observer) state.observer.disconnect();
      if (state.root && state.onScroll) state.root.removeEventListener("scroll", state.onScroll);
      state.sentinel.remove();
    }
    infiniteLists.delete(id);
    if (invalidate) nextToken(id);
  }

  function startInfiniteList(options) {
    stopInfiniteList(options.id, false);
    const token = nextToken(options.id);
    const sentinel = document.createElement("div");
    sentinel.className = "infinite-sentinel";
    sentinel.setAttribute("aria-live", "polite");
    sentinel.style.minHeight = "1px";
    sentinel.style.margin = "6px 0 14px";
    sentinel.style.textAlign = "center";
    sentinel.style.opacity = ".7";
    options.list.insertAdjacentElement("afterend", sentinel);

    const state = {
      ...options,
      token,
      page: 1,
      hasMore: true,
      loading: false,
      awaitingRetry: false,
      seen: new Set(),
      sentinel,
      observer: null,
      onScroll: null
    };
    infiniteLists.set(options.id, state);

    if ("IntersectionObserver" in window) {
      state.observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) loadNextPage(state);
      }, { root: state.root, rootMargin: "500px 0px", threshold: 0 });
      state.observer.observe(sentinel);
    } else {
      state.onScroll = () => {
        if (state.root.scrollHeight - state.root.scrollTop - state.root.clientHeight < 500) {
          loadNextPage(state);
        }
      };
      state.root.addEventListener("scroll", state.onScroll, { passive: true });
    }

    loadNextPage(state);
    return state;
  }

  function showInfiniteRetry(state, error) {
    const target = state.page === 1 ? state.status : state.sentinel;
    target.style.display = "";
    target.textContent = "Couldn't load " + state.label + " (" + error.message + "). ";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Try again";
    button.addEventListener("click", () => {
      state.awaitingRetry = false;
      target.textContent = "Loading…";
      loadNextPage(state);
    }, { once: true });
    target.appendChild(button);
  }

  async function loadNextPage(state) {
    if (!state || infiniteLists.get(state.id) !== state || state.token !== loadTokens[state.id]) return;
    if (state.loading || state.awaitingRetry || !state.hasMore) return;

    const requestedPage = state.page;
    const firstPage = requestedPage === 1;
    state.loading = true;
    state.sentinel.hidden = false;
    state.sentinel.textContent = "";
    if (firstPage) {
      state.status.style.display = "";
      state.status.textContent = "Loading…";
    }

    try {
      const result = state.fetchPage ? await state.fetchPage(requestedPage) : await apiGetPage(state.path, requestedPage);
      if (infiniteLists.get(state.id) !== state || state.token !== loadTokens[state.id]) return;

      const fragment = document.createDocumentFragment();
      let added = 0;
      result.list.forEach(item => {
        const rawId = item && (item.id ?? item._id);
        const key = rawId == null ? null : String(rawId);
        if (key !== null && state.seen.has(key)) return;
        if (key !== null) state.seen.add(key);
        fragment.appendChild(state.renderItem(item));
        added++;
      });
      state.list.appendChild(fragment);

      state.page = requestedPage + 1;
      state.hasMore = result.hasMore;

      if (firstPage) {
        if (!added) {
          state.status.style.display = "";
          state.status.textContent = state.emptyText;
          state.hasMore = false;
          state.sentinel.hidden = true;
          return;
        }
        state.status.style.display = "none";
      }

      if (!state.hasMore) {
        state.sentinel.hidden = true;
        state.sentinel.textContent = "";
        if (state.observer) state.observer.unobserve(state.sentinel);
      } else {
        state.sentinel.textContent = "";
        state.sentinel.hidden = false;
        // If the sentinel is still near the viewport after rendering, keep loading
        requestAnimationFrame(() => {
          if (infiniteLists.get(state.id) !== state || state.loading || !state.hasMore) return;
          if (!state.sentinel.offsetParent) return;
          const rootBounds = state.root.getBoundingClientRect();
          const sentinelBounds = state.sentinel.getBoundingClientRect();
          if (sentinelBounds.top <= rootBounds.bottom + 500 && sentinelBounds.bottom >= rootBounds.top - 500) {
            loadNextPage(state);
          }
        });
      }
    } catch (error) {
      if (infiniteLists.get(state.id) !== state || state.token !== loadTokens[state.id]) return;
      console.error(error);
      state.awaitingRetry = true;
      showInfiniteRetry(state, error);
    } finally {
      state.loading = false;
    }
  }


  /* ==========================================================================
    4. SHARED UI BUILDERS
    ========================================================================== */

  function makeCard(p) {
    const a = document.createElement("a");
    a.className = "project-card" + (p.featured ? " featured" : "");
    a.href = "/project/" + encodeURIComponent(p.id);

    const thumb = document.createElement("div");
    thumb.className = "project-thumb";
    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.draggable = false;
    img.src = abs(p.thumbnail) || abs("/images/blank_project.png");
    img.onerror = () => { img.onerror = null; img.style.visibility = "hidden"; };
    thumb.appendChild(img);

    const info = document.createElement("div");
    info.className = "project-info";
    const title = document.createElement("div");
    title.className = "project-title";
    title.textContent = p.title || "Untitled";
    const author = document.createElement("div");
    author.className = "project-author";
    author.textContent = "By " + (p.poster || "unknown");
    const stats = document.createElement("div");
    stats.className = "project-stats";
    [["Score", p.score], ["Views", p.views], ["Plays", p.plays]].forEach(([label, value]) => {
      const item = document.createElement("span");
      item.textContent = label + " " + (value ?? 0);
      stats.appendChild(item);
    });
    info.append(title, author, stats);

    a.append(thumb, info);
    return a;
  }

  function posterRow(obj) {
    const name = obj.poster || obj.username || obj.author || "unknown";
    const fallback = "/images/default_pfp.png";
    const a = document.createElement("a");
    a.className = "poster-row";
    a.href = "/user/" + encodeURIComponent(name);
    a.addEventListener("click", e => e.stopPropagation());
    const img = document.createElement("img");
    img.className = "mini-avatar";
    img.alt = "";
    img.draggable = false;
    img.src = safeSrc(obj.avatar, fallback);
    img.onerror = () => { img.onerror = null; img.src = fallback; };
    const label = document.createElement("span");
    label.textContent = name;
    a.append(img, label);
    const id = obj.posterId || obj.userId || obj.authorId;
    if (id) {
      getNotifUser(id).then(u => {
        if (u && u.avatar) img.src = safeSrc(u.avatar, fallback);
      });
    }
    return a;
  }

  function makeForumCard(post) {
    const d = document.createElement("div");
    d.className = "forum-card";
    d.addEventListener("click", () => { if (!justSwiped) openPost(post.id); });
    const h = document.createElement("h4");
    h.textContent = post.title || "Untitled";
    const poster = document.createElement("div");
    poster.className = "fc-poster";
    poster.appendChild(posterRow(post));
    const pre = document.createElement("div");
    pre.className = "fc-preview";
    pre.textContent = stripFormat(post.content).slice(0, 160);
    const meta = document.createElement("div");
    meta.className = "fc-meta";
    meta.textContent = "Views " + (post.views ?? 0) + (post.activeAt ? " | Active " + timeAgo(post.activeAt) : "");
    d.append(h, poster, pre, meta);
    const tags = tagLine(post.tags);
    if (tags) {
      const t = document.createElement("div");
      t.className = "fc-tags";
      t.textContent = tags;
      d.appendChild(t);
    }
    return d;
  }


  /* ==========================================================================
    5. HOME & SEARCH
    ========================================================================== */

  function loadProjects(path, gridId, statusId, emptyText) {
    const grid = document.getElementById(gridId);
    const status = document.getElementById(statusId);
    const rootId = gridId === "featured-grid" || gridId === "latest-grid" ? "page-home" : "page-search";

    startInfiniteList({
      id: gridId,
      path,
      list: grid,
      root: document.getElementById(rootId),
      status,
      label: "projects",
      emptyText,
      renderItem: makeCard
    });
  }

  function refreshProjects() {
    loadProjects("/api/project/list?featured=true&sort=latest", "featured-grid", "featured-status", "No featured projects yet.");
    loadProjects("/api/project/list?sort=latest&page=1", "latest-grid", "latest-status", "No projects yet.");
  }

  function runSearch() {
    const q = searchInput.value.trim();
    document.getElementById("browse-tabs").hidden = q !== "";
    if (!q) {
      loadProjects("/api/project/list?sort=" + browseSort, "search-grid", "search-status", "No projects yet.");
      return;
    }
    loadProjects("/api/project/search?query=" + encodeURIComponent(q), "search-grid", "search-status", "No results for \u201c" + q + "\u201d.");
  }

  document.querySelectorAll("#home-tabs button").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll("#home-tabs button").forEach(x => x.classList.toggle("active", x === b));
    document.querySelectorAll(".home-tab-content").forEach(c => c.classList.toggle("active", c.id === "home-" + b.dataset.home));
    document.getElementById("page-home").scrollTop = 0;
  }));

  document.querySelectorAll("#browse-tabs button").forEach(b => b.addEventListener("click", () => {
    browseSort = b.dataset.sort;
    document.querySelectorAll("#browse-tabs button").forEach(x => x.classList.toggle("active", x === b));
    runSearch();
  }));

  searchInput.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 400); });
  searchInput.addEventListener("keydown", e => {
    if (e.key === "Enter") { clearTimeout(searchTimer); searchInput.blur(); runSearch(); }
  });


  /* ==========================================================================
    6. FORUM LIST
    ========================================================================== */

  function forumPaths(q) {
    return {
      title: "/api/forum/search?query=" + encodeURIComponent(q),
      author: "/api/forum/list?sort=active&poster=" + encodeURIComponent(q),
      tags: "/api/forum/list?sort=active&includeTags=" + encodeURIComponent(JSON.stringify(splitTags(q)))
    };
  }

  // "All" runs the three searches together and merges the results
  async function fetchForumAll(q, page) {
    const results = await Promise.allSettled(Object.values(forumPaths(q)).map(p => apiGetPage(p, page)));
    const ok = results.filter(r => r.status === "fulfilled").map(r => r.value);
    if (!ok.length) throw results[0].reason;
    const seen = new Set(), list = [];
    ok.forEach(r => r.list.forEach(post => {
      const key = String(post.id ?? post._id);
      if (seen.has(key)) return;
      seen.add(key);
      list.push(post);
    }));
    list.sort((a, b) => (b.activeAt || 0) - (a.activeAt || 0));
    return { list, hasMore: ok.some(r => r.hasMore) };
  }

  function loadForum() {
    const q = forumSearch.value.trim();
    const list = document.getElementById("forum-list");
    list.innerHTML = "";
    const opts = {
      id: "forum-list",
      list,
      root: document.getElementById("page-chat"),
      status: document.getElementById("forum-status"),
      label: "the forum",
      emptyText: q ? "No results for \u201c" + q + "\u201d." : "No forum posts yet.",
      renderItem: makeForumCard
    };
    if (!q) {
      opts.path = "/api/forum/list?sort=active";
    } else if (forumMode === "all") {
      opts.path = "forum-all:" + q;
      opts.fetchPage = page => fetchForumAll(q, page);
    } else {
      opts.path = forumPaths(q)[forumMode];
    }
    startInfiniteList(opts);
  }

  document.querySelectorAll("#forum-modes button").forEach(b => b.addEventListener("click", () => {
    forumMode = b.dataset.mode;
    forumSearch.placeholder = FORUM_PLACEHOLDERS[forumMode];
    document.querySelectorAll("#forum-modes button").forEach(x => x.classList.toggle("active", x === b));
    if (forumSearch.value.trim()) loadForum();
  }));

  forumSearch.addEventListener("input", () => { clearTimeout(forumTimer); forumTimer = setTimeout(loadForum, 400); });
  forumSearch.addEventListener("keydown", e => {
    if (e.key === "Enter") { clearTimeout(forumTimer); forumSearch.blur(); loadForum(); }
  });

  // Switch between the Chat and Forum tabs
  function openChatTab(evt, tabId) {
    document.querySelectorAll(".chat-tab-content").forEach(c => c.classList.remove("active"));
    document.querySelectorAll(".chat-tab-bar .chat-tab-btn").forEach(b => b.classList.remove("active"));
    document.getElementById(tabId).classList.add("active");
    evt.currentTarget.classList.add("active");
    const path = tabId === "chat-forum" ? "/forum" : "/chat";
    if (location.pathname !== path) history.pushState({ tab: 3 }, "", path);
  }

  function syncChatTab(path = location.pathname) {
    const forum = path === "/forum" || path.startsWith("/forum/discussion/");
    document.querySelectorAll(".chat-tab-content").forEach(c => c.classList.toggle("active", c.id === (forum ? "chat-forum" : "chat-messages")));
    document.querySelectorAll(".chat-tab-bar .chat-tab-btn").forEach(b => b.classList.toggle("active", b.getAttribute("onclick")?.includes(forum ? "chat-forum" : "chat-messages")));
  }


  /* ==========================================================================
    7. FORUM POST VIEW
    ========================================================================== */

  async function openPost(id) {
    openPostId = id;
    postView.classList.add("open");
    pvScroll.scrollTop = 0;
    pvScroll.innerHTML = '<div class="status">Loading…</div>';
    const postPath = "/forum/discussion/" + encodeURIComponent(id);
    if (location.pathname !== postPath) history.pushState({ post: id }, "", postPath);
    try {
      const res = await fetch("/api/forum/data/" + encodeURIComponent(id));
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (openPostId !== id) return;
      renderPost(data.post || data, data.comments);
    } catch (err) {
      console.error(err);
      pvScroll.innerHTML = '<div class="status">Couldn\u2019t load this post. </div>';
      const btn = document.createElement("button");
      btn.textContent = "Try again";
      btn.style.cssText = "background:#00e676;color:#222;border:0;border-radius:15px;padding:6px 16px;font-weight:bold";
      btn.onclick = () => openPost(id);
      pvScroll.firstChild.appendChild(btn);
    }
  }

  function closePost() {
    openPostId = null;
    postView.classList.remove("open");
  }

  function renderPost(post, extraComments) {
    openPostData = post;
    const comments = Array.isArray(post.comments) ? post.comments : (Array.isArray(extraComments) ? extraComments : []);
    const tags = tagLine(post.tags);
    pvScroll.innerHTML = `
      <div class="pv-title">${esc(post.title || "Untitled")}</div>
      <div class="pv-poster" id="pv-poster"></div>
      <div class="pv-meta">Views ${esc(post.views ?? 0)}${post.postedAt ? " | " + esc(timeAgo(post.postedAt)) : ""}</div>
      ${tags ? `<div class="pv-tags">${esc(tags)}</div>` : ""}
      <div class="pv-body">${renderText(post.content)}</div>
      <div class="pv-owner" id="pv-owner"></div>
      <h3>Comments (${comments.length})</h3>
      <div id="pv-comments"></div>
      <div class="pv-form">
        <textarea id="pv-input" placeholder="Write a comment…"></textarea>
        <div style="display: flex; flex-direction: row; gap: 8px; align-items: center;">
        <button id="pv-send">Post comment</button>
        <i data-lucide="image-up" id="pv-upload"></i>
        </div>
        <div class="pv-msg" id="pv-msg"></div>
      </div>`;
    document.getElementById("pv-poster").appendChild(posterRow(post));
    // Upload Media
    MobileUpload.attach('pv-upload', {
    onUpload: function(url) {
      const commentBox = document.getElementById('pv-input');
      const markdownImage = `![height=100](${url})`;
      
      // Adds a new line if the user already typed something
      commentBox.value += (commentBox.value ? '\n' : '') + markdownImage;
    },
    attachLink: true
  });

    const me = authData && authData.auth ? authData.user : null;
    const admin = me && (me.role === "Admin" || me.role === "Uni Lover");
    if (me && (post.posterId === me.id || admin)) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "auth-btn alt danger";
      del.textContent = "Delete post";
      del.addEventListener("click", () => deletePost(post.id || openPostId, del));
      document.getElementById("pv-owner").appendChild(del);
    }

    const box = document.getElementById("pv-comments");
    if (!comments.length) box.innerHTML = '<div class="status">No comments yet.</div>';
    comments.forEach((c, i) => box.appendChild(makeComment(c, i)));
    document.getElementById("pv-send").addEventListener("click", sendComment);
    if (window.lucide) lucide.createIcons();
  }

  function makeComment(c, index) {
    const wrap = document.createElement("div");
    wrap.className = "pv-cwrap";
    const hint = document.createElement("div");
    hint.className = "reply-hint";
    hint.innerHTML = '<i data-lucide="reply"></i>';

    const d = document.createElement("div");
    d.className = "pv-comment";
    d.dataset.user = c.poster || c.username || c.author || "unknown";
    const head = document.createElement("div");
    head.className = "pc-head";
    head.appendChild(posterRow(c));
    const when = timeAgo(c.postedAt || c.createdAt || c.time || c.date);
    if (when) {
      const t = document.createElement("span");
      t.textContent = "| " + when;
      head.appendChild(t);
    }
    const body = document.createElement("div");
    body.className = "pc-body";
    body.innerHTML = renderText(c.content);
    d.append(head, body);

    const u = authData && authData.auth ? authData.user : null;
    const isAdmin = u && (u.role === "Admin" || u.role === "Uni Lover");
    const canDelete = u && (c.posterId === u.id || (openPostData && openPostData.posterId === u.id) || isAdmin);
    if (canDelete) {
      const actions = document.createElement("div");
      actions.className = "pc-actions";
      const del = document.createElement("button");
      del.type = "button";
      del.className = "pc-del";
      del.setAttribute("aria-label", "Delete comment");
      del.innerHTML = '<i data-lucide="trash-2"></i>';
      del.addEventListener("click", () => deleteComment(index, del));
      actions.appendChild(del);
      d.appendChild(actions);
    }

    wrap.append(hint, d);
    return wrap;
  }

  /* ---- Sending comments ---- */

  // The server sometimes saves a comment but still errors, so poll to verify
  async function commentLanded(id, before) {
    for (let i = 0; i < 4; i++) {
      await new Promise(r => setTimeout(r, 1500));
      try {
        const res = await fetch("/api/forum/data/" + encodeURIComponent(id), { cache: "no-store" });
        if (!res.ok) continue;
        const data = await res.json();
        const post = data.post || data;
        const list = Array.isArray(post.comments) ? post.comments : (Array.isArray(data.comments) ? data.comments : []);
        if (list.length > before) return true;
      } catch (err) {}
    }
    return false;
  }

  function showErrorDetails(info) {
    const old = document.getElementById("err-modal");
    if (old) old.remove();

    const hint = info.status
      ? (STATUS_HINTS[info.status] || (info.status >= 500 ? "The server had a problem." : "The request was rejected."))
      : "The request never got a response. Check your connection.";

    const details = [
      "Status: " + (info.status ? info.status + " " + (info.statusText || "") : "No response"),
      "URL: " + info.url,
      "Method: POST",
      "Time: " + new Date().toLocaleString(),
      "Error: " + (info.message || "none"),
      "Server response: " + (info.body ? info.body.slice(0, 500) : "(empty)")
    ].join("\n");

    const overlay = document.createElement("div");
    overlay.id = "err-modal";
    overlay.className = "err-overlay";
    const box = document.createElement("div");
    box.className = "err-box";
    const h = document.createElement("h3");
    h.textContent = "Why your comment failed";
    const p = document.createElement("p");
    p.textContent = hint;
    const pre = document.createElement("pre");
    pre.textContent = details;
    const actions = document.createElement("div");
    actions.className = "err-actions";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "alt";
    copy.textContent = "Copy";
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(details); copy.textContent = "Copied"; }
      catch (e) { copy.textContent = "Copy failed"; }
    });
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    close.addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });
    actions.append(copy, close);
    box.append(h, p, pre, actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
  }

  async function sendComment() {
    const input = document.getElementById("pv-input");
    const btn = document.getElementById("pv-send");
    const msg = document.getElementById("pv-msg");
    const content = input.value.trim();
    if (!content || btn.disabled) return;
    const id = openPostId;
    const before = document.querySelectorAll("#pv-comments .pv-comment").length;
    const url = "/api/forum/comment/" + encodeURIComponent(id);
    const info = { url, status: 0, statusText: "", body: "", message: "" };
    btn.disabled = true;
    msg.textContent = "Posting…";
    try {
      await fetch("/forum/discussion/" + encodeURIComponent(id));
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content })
      });
      info.status = res.status;
      info.statusText = res.statusText;
      info.body = await res.text();
      if (res.status === 401 || res.status === 403) throw new Error("login");
      if (!res.ok) throw new Error("HTTP " + res.status);
      openPost(id);
    } catch (err) {
      console.error(err, info);
      info.message = err.message;
      if (err.message === "login") {
        msg.textContent = "You need to be logged in to comment.";
        btn.disabled = false;
        return;
      }
      msg.textContent = "Almost there...";
      if (await commentLanded(id, before)) {
        if (openPostId === id) openPost(id);
        return;
      }
      msg.textContent = "Couldn\u2019t post your comment.";
      const link = document.createElement("button");
      link.type = "button";
      link.className = "err-link";
      link.textContent = "Find out why";
      link.addEventListener("click", () => showErrorDetails(info));
      msg.appendChild(link);
      btn.disabled = false;
    }
  }

  /* ---- Deleting ---- */

  async function deletePost(id, btn) {
    if (!confirm("Delete this post? This is permanent.")) return;
    btn.disabled = true;
    try {
      await jsonRequest("DELETE", "/api/forum/delete/" + encodeURIComponent(id), {});
      apiCache.clear();
      apiPageCache.clear();
      if (history.state?.post) history.back(); else closePost();
      reloadPage(3);
    } catch (err) {
      console.error(err);
      btn.disabled = false;
      alert(err.message);
    }
  }

  async function deleteComment(index, btn) {
    if (!confirm("Delete this comment?")) return;
    btn.disabled = true;
    try {
      await jsonRequest("DELETE", "/api/forum/comment/" + encodeURIComponent(openPostId) + "/delete", { index });
      openPost(openPostId);
    } catch (err) {
      console.error(err);
      btn.disabled = false;
      alert(err.message);
    }
  }

  /* ---- Swipe left on a comment to reply ---- */

  function replyTo(name) {
    const input = document.getElementById("pv-input");
    if (!input) return;
    const tag = "@" + name + " ";
    if (!input.value.startsWith(tag)) input.value = tag + input.value;
    input.scrollIntoView({ block: "center", behavior: "smooth" });
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  function endSwipe(cancelled) {
    if (!sw) return;
    const { el, dx, lock } = sw;
    sw = null;
    el.style.transition = "";
    el.style.transform = "";
    const hint = el.parentNode.querySelector(".reply-hint");
    if (hint) hint.style.opacity = 0;
    if (!cancelled && lock === "x" && dx <= -SWIPE_TRIGGER) {
      if (navigator.vibrate) navigator.vibrate(10);
      replyTo(el.dataset.user);
    }
  }

  pvScroll.addEventListener("touchstart", e => {
    const el = e.target.closest(".pv-comment");
    if (!el || e.touches.length !== 1 || e.target.closest("a, button")) { sw = null; return; }
    const t = e.touches[0];
    sw = { el, x: t.clientX, y: t.clientY, dx: 0, lock: null };
    el.style.transition = "none";
  }, { passive: true });

  pvScroll.addEventListener("touchmove", e => {
    if (!sw) return;
    const t = e.touches[0];
    const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (!sw.lock && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      sw.lock = dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.5 ? "x" : "y";
    }
    if (sw.lock !== "x") return;
    sw.dx = Math.max(dx, -SWIPE_MAX);
    sw.el.style.transform = "translateX(" + sw.dx + "px)";
    const hint = sw.el.parentNode.querySelector(".reply-hint");
    if (hint) hint.style.opacity = Math.min(1, -sw.dx / SWIPE_TRIGGER);
  }, { passive: true });

  pvScroll.addEventListener("touchend", () => endSwipe(false));
  pvScroll.addEventListener("touchcancel", () => endSwipe(true));

  document.getElementById("pv-back").addEventListener("click", () => {
    if (history.state?.post) history.back(); else closePost();
  });


  /* ==========================================================================
    8. AUTH STATE & NOTIFICATIONS
    ========================================================================== */

  /* ---- Auth state ---- */

  async function loadAuth() {
    try {
      const res = await fetch("/api/auth/check");
      if (!res.ok) throw new Error("HTTP " + res.status);
      authData = await res.json();
    } catch (err) {
      console.error(err);
      authData = { auth: false };
    }
    const list = authData.auth && authData.user && Array.isArray(authData.user.notifications) ? authData.user.notifications : [];
    serverNotifs = list.slice().sort((a, b) => b.createdAt - a.createdAt);
    notifs = serverNotifs.filter(n => !pendingDeletes.has(notifKey(n)));
    updateBadge();
    renderMobileWidgetbot();
  }

  function renderMobileWidgetbot() {
    const container = document.getElementById("mobile-widgetbot-container");
    const status = document.getElementById("mobile-widgetbot-status");
    if (!container || !status) return;
    container.replaceChildren();
    if (!authData?.auth || !authData.user) {
      status.hidden = false;
      status.textContent = "Please sign in to use this feature.";
      return;
    }
    status.hidden = true;
    const widget = document.createElement("widgetbot");
    widget.setAttribute("server", "1250572359077724291");
    widget.setAttribute("channel", "1250572359467925570");
    widget.setAttribute("avatar", authData.user.avatar || "https://t4.ftcdn.net/jpg/03/59/58/91/360_F_359589186_JDLl8dIWoBNf1iqEkHxhUeeOulx0wOC5.jpg");
    widget.setAttribute("username", authData.user.username || "User");
    container.appendChild(widget);
    if (!customElements.get("widgetbot") && !mobileWidgetbotScript) {
      mobileWidgetbotScript = document.createElement("script");
      mobileWidgetbotScript.src = "https://cdn.jsdelivr.net/npm/@widgetbot/html-embed";
      mobileWidgetbotScript.async = true;
      document.body.appendChild(mobileWidgetbotScript);
    }
  }

  async function getNotifUser(id) {
    if (notifUsers[id]) return notifUsers[id];
    try {
      const res = await fetch("/api/auth/userdata?id=" + encodeURIComponent(id));
      const u = await res.json();
      notifUsers[id] = u && !u.error ? u : {};
    } catch (err) {
      notifUsers[id] = {};
    }
    return notifUsers[id];
  }

  /* ---- Notification bookkeeping ---- */

  function updateBadge() {
  const n = notifs.length;
  const s = unreadNewsCount();
  const total = n + s;
  notifBadge.hidden = total === 0;
  notifBadge.textContent = total > 9 ? "9+" : String(total);
  notifBadge.classList.toggle("badge-news", s > 0 && n === 0);  // green
  notifBadge.classList.toggle("badge-both", s > 0 && n > 0);    // half green, half red
}

  function notifKey(n) {
    return [n.createdAt, n.posterId, n.title, n.content].join("|");
  }

  // The server indexes notifications in reverse order
  function serverIndex(n) {
    const key = notifKey(n);
    const pos = serverNotifs.findIndex(x => notifKey(x) === key);
    return pos === -1 ? -1 : serverNotifs.length - pos - 1;
  }

  /* ---- Optimistic delete: UI updates instantly, server request runs in the background ---- */

  function queueDelete(n) {
    const key = notifKey(n);
    deleteChain = deleteChain.then(async () => {
      const idx = serverIndex(n);
      if (idx === -1) {
        pendingDeletes.delete(key);
        return;
      }
      try {
        const res = await fetch("/notification/" + idx, { redirect: "manual" });
        if (res.type !== "opaqueredirect" && res.status >= 400) throw new Error("HTTP " + res.status);
        const at = serverNotifs.findIndex(x => notifKey(x) === key);
        if (at !== -1) serverNotifs.splice(at, 1);
        pendingDeletes.delete(key);
      } catch (err) {
        console.error(err);
        restoreNotif(n);
      }
    });
  }

  function restoreNotif(n) {
    const key = notifKey(n);
    pendingDeletes.delete(key);
    if (!notifs.some(x => notifKey(x) === key)) {
      notifs.push(n);
      notifs.sort((a, b) => b.createdAt - a.createdAt);
    }
    updateBadge();
    if (notifView.classList.contains("open")) {
      renderNotifs().then(() => notifScroll.insertAdjacentHTML("afterbegin", '<div class="status">Couldn\u2019t delete a notification, so it was restored.</div>'));
    }
  }

  function removeNotif(n, row) {
    const i = notifs.indexOf(n);
    if (i === -1) return;
    notifs.splice(i, 1);
    pendingDeletes.add(notifKey(n));
    updateBadge();
    if (row) {
      row.style.maxHeight = row.offsetHeight + "px";
      row.getBoundingClientRect();
      row.classList.add("gone");
      setTimeout(() => {
        row.remove();
        if (!notifs.length && notifView.classList.contains("open")) renderNotifs();
      }, 280);
    }
    queueDelete(n);
  }

  function openNotif(n) {
    deleteChain.then(() => {
      const idx = serverIndex(n);
      if (idx !== -1) location.href = "/notification/" + idx;
    });
  }

  /* ---- Notification UI ---- */

  function attachSwipe(item, row, n) {
    let startX = 0, startY = 0, dx = 0, id = null, mode = null, moved = false;
    item.addEventListener("pointerdown", e => {
      if (e.target.closest("button")) return;
      id = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      dx = 0;
      mode = null;
      moved = false;
    });
    item.addEventListener("pointermove", e => {
      if (e.pointerId !== id) return;
      const mx = e.clientX - startX, my = e.clientY - startY;
      if (mode === null) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        mode = Math.abs(mx) > Math.abs(my) ? "x" : "y";
        if (mode === "x") {
          item.setPointerCapture(id);
          item.classList.add("dragging");
        }
      }
      if (mode !== "x") return;
      moved = true;
      dx = Math.min(0, mx);
      item.style.transform = "translateX(" + dx + "px)";
    });
    const finish = e => {
      if (e.pointerId !== id) return;
      id = null;
      item.classList.remove("dragging");
      if (mode === "x" && dx < -Math.min(110, row.offsetWidth * 0.35)) {
        item.style.transform = "translateX(-100%)";
        removeNotif(n, row);
      } else {
        item.style.transform = "";
      }
      mode = null;
    };
    item.addEventListener("pointerup", finish);
    item.addEventListener("pointercancel", finish);
    item.addEventListener("click", e => {
      if (e.target.closest("button")) return;
      if (moved) {
        moved = false;
        return;
      }
      openNotif(n);
    });
  }

  /* ---- Announcements ---- */

/* ---- Newsletter read tracking ---- */

const NEWS_READ_KEY = "wk-read-newsletters";

// Unique key per newsletter. Add an `id` to an announcement if you ever reuse a title.
function newsKey(a) {
  return a.id || (a.title + "|" + a.time);
}

function readNewsSet() {
  try { return new Set(JSON.parse(localStorage.getItem(NEWS_READ_KEY) || "[]")); }
  catch (err) { return new Set(); }
}

function isNewsRead(a) {
  return readNewsSet().has(newsKey(a));
}

function markNewsRead(a) {
  const set = readNewsSet();
  set.add(newsKey(a));
  try { localStorage.setItem(NEWS_READ_KEY, JSON.stringify([...set])); } catch (err) {}
}

function unreadNewsCount() {
  const read = readNewsSet();
  return ANNOUNCEMENTS.filter(a => !read.has(newsKey(a))).length;
}

const ANNOUNCEMENTS = [
  {
    title: "WatermelonKatana Monthly Newsletter [Dec, 1, 2026]",
    time: new Date("2026-12-01T12:00:00").getTime(),
    html: `
  <header>
    <p>Hello users of WatermelonKatana,</p>
    <p>We have been working hard behind the scenes to make your experience on WatermelonKatana better than ever! Today, we are excited to summarize all of the new features we have rolled out over the past month.</p>
  </header>

  <hr>

  <section>
    <h4>1. Official WatermelonKatana Editor</h4>
    <p>We are excited to announce our very own web editor, available for all users who have a WatermelonKatana account!</p>
    <ul>
      <li><strong>What's better:</strong> You can now not only edit existing repositories, but you can also host your own GitHub code directly on the site as a project!</li>
      <li><strong>How to try it:</strong> Log in to your WatermelonKatana account and click the editor button <em>(keep in mind that this feature is only available to PC users)</em>.</li>
    </ul>
  </section>

  <section>
    <h4>2. New Landing Page</h4>
    <p>It has come to our attention that our main website link can sometimes go down. Because of this, we have created a new landing page that is more reliable and makes it easier to access all of our website links. Don't worry about the landing page going down, as it is a static site hosted on GitHub.</p>
    <ul>
      <li><strong>What's better:</strong> The new landing page will automatically redirect you to an available online link.</li>
      <li><strong>How to try it:</strong> <a href="https://watermelonkatanadevs.github.io/WatermelonKatana/Pages/index.html" target="_blank" rel="noopener noreferrer">View our new landing page here</a>.</li>
    </ul>
  </section>

  <section>
    <h4>3. Updated and Improved Mobile Experience</h4>
    <p>Our website now supports mobile devices! Additionally, on Code.org projects, a gaming overlay appears on-screen for mobile users to play games directly from their phones.</p>
    <ul>
      <li><strong>What's better:</strong> On mobile devices, you are now able to easily navigate the site, and (for some projects) you can even play games directly from your phone!</li>
      <li><strong>How to try it:</strong> Welp, if you're seeing this newsletter, you've already discovered it...</li>
    </ul>
  </section>

  <hr>

  <section>
    <h4>Bug Fixes and Improvements</h4>
    <p>We have also improved our site in other ways—our developer team is working hard to fix prominent bugs that users encounter.</p>
    <ul>
      <li>Fixed the issue preventing users from commenting on mobile forum posts.</li>
      <li>Fixed the glitched media uploader.</li>
      <li>Fixed mobile controls on Code.org projects.</li>
    </ul>
  </section>

  <footer>
    <p>If you encounter any other bugs, please report them in the <strong>Discord/Chat Tab</strong> or in the <strong>WatermelonKatana Forum</strong>.</p>
    <p>To view the full commit log for WatermelonKatana, <a href="https://github.com/WatermelonKatanaDevs/WatermelonKatana/commits/main/" target="_blank" rel="noopener noreferrer">click here</a>.</p>
    <p>Cheers,<br><strong>The WatermelonKatana Team</strong></p>
  </footer>
    `
  }
];

function openAnnouncement(a) {
  const old = document.getElementById("ann-modal");
  if (old) old.remove();

  const overlay = document.createElement("div");
  overlay.id = "ann-modal";
  overlay.className = "err-overlay";

  const box = document.createElement("div");
box.className = "err-box";
box.style.cssText = "width:min(92vw,520px);max-height:85vh;overflow-y:auto;overflow-x:hidden;box-sizing:border-box;-webkit-overflow-scrolling:touch;overscroll-behavior:contain";

const h = document.createElement("h3");
h.textContent = a.title || "Announcement";

const body = document.createElement("div");
body.className = "ann-body";
body.style.cssText = "overflow-wrap:anywhere;word-break:break-word;text-align:left";
body.innerHTML = a.html || "";

  const actions = document.createElement("div");
  actions.className = "err-actions";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Close";
  close.addEventListener("click", () => overlay.remove());
  actions.appendChild(close);

  overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });
  box.append(h, body, actions);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  if (window.lucide) lucide.createIcons();
}

function makeAnnouncement(a) {
  const row = document.createElement("div");
  row.className = "notif-row";

  const d = document.createElement("div");
  d.className = "notif-item";

  const text = document.createElement("div");
  text.className = "notif-text";
  const msg = document.createElement("div");
  msg.className = "notif-msg";
  msg.textContent = a.title || "Announcement";
  const time = document.createElement("div");
  time.className = "notif-time";
  time.textContent = a.time ? timeAgo(a.time) : "Announcement";
  text.append(msg, time);

  d.append(text);
  row.appendChild(d);

  if (!isNewsRead(a)) row.classList.add("unread");

  d.addEventListener("click", () => {
    markNewsRead(a);
    row.classList.remove("unread");
    updateBadge();
    openAnnouncement(a);
  });

  return row;
}

  

  function makeNotif(n, u) {
    const row = document.createElement("div");
    row.className = "notif-row";
    const bg = document.createElement("div");
    bg.className = "notif-bg";
    bg.innerHTML = '<i data-lucide="trash-2"></i>';
    const d = document.createElement("div");
    d.className = "notif-item";
    const av = document.createElement("img");
    av.className = "notif-avatar";
    av.alt = "";
    av.src = /^(https?:\/\/|\/)/.test(u.avatar || "") ? u.avatar : "/images/default_pfp.png";
    const text = document.createElement("div");
    text.className = "notif-text";
    const msg = document.createElement("div");
    msg.className = "notif-msg";
    msg.textContent = [n.title, n.content].filter(Boolean).join(" ");
    const time = document.createElement("div");
    time.className = "notif-time";
    time.textContent = timeAgo(n.createdAt);
    text.append(msg, time);
    const btn = document.createElement("button");
    btn.className = "notif-dismiss";
    btn.setAttribute("aria-label", "Dismiss");
    btn.innerHTML = '<i data-lucide="bell-off"></i>';
    btn.addEventListener("click", e => { e.stopPropagation(); removeNotif(n, row); });
    d.append(av, text, btn);
    row.append(bg, d);
    attachSwipe(d, row, n);
    return row;
  }

/* ---- Notification tabs ---- */

function makeNotifTabs() {
  const bar = document.createElement("div");
  bar.className = "auth-tabs notif-tabs";
  // Stop the flex column in #notif-scroll from squashing the bar into a line
  bar.style.cssText = "flex:0 0 auto;min-height:44px;height:auto;display:flex;gap:8px;margin:0 0 12px;border:0;overflow:visible";

  [["notifications", "Notifications"], ["newsletter", "Newsletter"]].forEach(([id, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chat-tab-btn" + (notifTab === id ? " active" : "");
    b.style.cssText = "flex:1 1 0;min-height:40px;padding:8px 12px;line-height:1.2;white-space:nowrap";
    b.textContent = label;
    b.addEventListener("click", () => {
      if (notifTab === id) return;
      notifTab = id;
      notifScroll.scrollTop = 0;
      renderNotifs();
    });
    bar.appendChild(b);
  });
  return bar;
}

function statusDiv(html) {
  const s = document.createElement("div");
  s.className = "status";
  s.innerHTML = html;
  return s;
}

async function renderNotifs() {
  const tab = notifTab;
  const frag = document.createDocumentFragment();
  frag.appendChild(makeNotifTabs());

  if (tab === "newsletter") {
    // Announcements show for everyone, logged in or not
    if (!ANNOUNCEMENTS.length) {
      frag.appendChild(statusDiv("No newsletters yet."));
    } else {
      ANNOUNCEMENTS.forEach(a => frag.appendChild(makeAnnouncement(a)));
    }
  } else if (!authData || !authData.auth) {
    frag.appendChild(statusDiv("Log in on the website to see your notifications."));
  } else if (!notifs.length) {
    frag.appendChild(statusDiv("No notifications."));
  } else {
    const users = await Promise.all(notifs.map(n => getNotifUser(n.posterId)));
    if (tab !== notifTab) return; // user switched tabs while loading
    notifs.forEach((n, i) => frag.appendChild(makeNotif(n, users[i] || {})));
  }

  notifScroll.innerHTML = "";
  notifScroll.appendChild(frag);
  if (window.lucide) lucide.createIcons();
}
  async function openNotifs() {
    notifView.classList.add("open");
    notifScroll.scrollTop = 0;
    notifScroll.innerHTML = '<div class="status">Loading…</div>';
    if (!history.state?.notif) history.pushState({ notif: true }, "");
    await loadAuth();
    renderNotifs();
  }

  function closeNotifs() {
    notifView.classList.remove("open");
  }

  document.getElementById("mail-btn").addEventListener("click", openNotifs);
  document.getElementById("nv-back").addEventListener("click", () => {
    if (history.state?.notif) history.back(); else closeNotifs();
  });


  /* ==========================================================================
    9. PROFILE (login / sign up / account)
    ========================================================================== */

  function renderProfile() {
    if (authData && authData.auth && authData.user) {
      renderAccount(authData.user);
    } else {
      renderAuthForm();
    }
  }

  function renderAuthForm() {
    const register = authMode === "register";
    const redirect = encodeURIComponent("/");
    profileRoot.innerHTML = `
      <h2>${register ? "Sign up" : "Login"}</h2>
      <div class="auth-tabs">
        <button class="chat-tab-btn ${register ? "" : "active"}" data-mode="login">Login</button>
        <button class="chat-tab-btn ${register ? "active" : ""}" data-mode="register">Sign up</button>
      </div>
      <div class="auth-error" id="auth-error" hidden></div>
      <div class="mobile-oauth-providers">
        <a class="auth-btn alt" href="/api/auth/oauth/google?redir=${redirect}">Continue with Google</a>
        <a class="auth-btn alt" href="/api/auth/oauth/github?redir=${redirect}">Continue with GitHub</a>
        <a class="auth-btn alt" href="/api/auth/oauth/microsoft?redir=${redirect}">Continue with Microsoft</a>
      </div>
      <div class="mobile-auth-divider">OR</div>
      <form class="auth-form" id="auth-form">
        <input class="auth-input" id="auth-username" type="text" placeholder="Username" required autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false">
        <input class="auth-input" id="auth-password" type="password" placeholder="Password" required autocomplete="${register ? "new-password" : "current-password"}">
        ${register ? '<input class="auth-input" id="auth-confirm" type="password" placeholder="Confirm password" required autocomplete="new-password"><label class="check-row"><input id="auth-terms" type="checkbox" required> I agree to the <a href="/faq?page=terms_of_service" target="_blank" rel="noopener">Terms of Service</a>.</label>' : ""}
        <button class="auth-btn" id="auth-submit" type="submit">${register ? "Create account" : "Login"}</button>
      </form>
      <div class="auth-links">
        <a href="/resetpass/email">Forgot password? Reset it</a>
      </div>`;
    profileRoot.querySelectorAll(".auth-tabs button").forEach(b => b.addEventListener("click", () => {
      authMode = b.dataset.mode;
      renderAuthForm();
    }));
    document.getElementById("auth-form").addEventListener("submit", submitAuth);
  }

  async function authRequest(path, username, password, acceptedTerms) {
    const body = { username, password };
    if (acceptedTerms !== undefined) body.acceptedTerms = acceptedTerms;
    const res = await fetch(path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" }
    });
    let data = {};
    try { data = await res.json(); } catch (err) {}
    if (res.status >= 400) {
      throw new Error((data.message || "Something went wrong") + (data.error ? ". " + data.error : ""));
    }
    return data;
  }

  async function submitAuth(e) {
    e.preventDefault();
    const errBox = document.getElementById("auth-error");
    const btn = document.getElementById("auth-submit");
    const username = document.getElementById("auth-username").value.trim();
    const password = document.getElementById("auth-password").value;
    errBox.hidden = true;
    if (authMode === "register" && password !== document.getElementById("auth-confirm").value) {
      errBox.textContent = "Passwords don\u2019t match.";
      errBox.hidden = false;
      return;
    }
    btn.disabled = true;
    try {
      if (authMode === "register") {
        if (!document.getElementById("auth-terms").checked) {
          throw new Error("You must agree to the Terms of Service.");
        }
        await authRequest("/api/auth/register", username, password, true);
      }
      await authRequest("/api/auth/login", username, password);
      await loadAuth();
      renderProfile();
      renderSettings();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
      btn.disabled = false;
    }
  }

  function renderAccount(u) {
    const joined = u.joinedAt ? new Date(Number(u.joinedAt)).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "";
    const count = a => Array.isArray(a) ? a.length : 0;
    profileRoot.innerHTML = `
      <div class="pf-card">
        <div class="pf-banner">${focalImg(u.banner, u.bannerpos, "/images/default_banner.png")}</div>
        <div class="pf-body">
          <div class="pf-avatar">${focalImg(u.avatar, u.avatarpos, "/images/default_pfp.png")}</div>
          <div class="pf-name">${esc(u.username)}</div>
          <div class="pf-role">${esc(u.role || "")}</div>
          <div class="pf-bio">${renderText(u.biography || "No biography yet.")}</div>
          <div class="pf-stats">
            <div><strong>${count(u.followers)}</strong><span>Followers</span></div>
            <div><strong>${count(u.following)}</strong><span>Following</span></div>
            <div><strong>${count(u.favorites)}</strong><span>Favorites</span></div>
          </div>
          ${joined ? `<div class="pf-joined">Joined ${esc(joined)}</div>` : ""}
          <div class="pf-actions">
            <a class="auth-btn" href="/user/${encodeURIComponent(u.username)}">View full profile</a>
            <button class="auth-btn alt" id="pf-settings" type="button">Settings</button>
          </div>
        </div>
      </div>`;
    document.getElementById("pf-settings").addEventListener("click", () => goToPage(4));
  }


  /* ==========================================================================
    10. SETTINGS
    ========================================================================== */

  function renderSettings() {
    const theme = themeNow();
    const u = authData && authData.auth && authData.user ? authData.user : null;
    const account = u ? `
      <div class="set-card">
        <div class="set-title">Account</div>
        <div class="set-row">Signed in as <strong>${esc(u.username)}</strong></div>
        <form class="auth-form" id="set-profile">
          <div class="field-label">Username</div>
          <input class="auth-input" name="username" type="text" required value="${esc(u.username)}" autocapitalize="none" autocorrect="off" spellcheck="false">
          <div class="field-label">Biography</div>
          <textarea class="auth-input" name="biography">${esc(u.biography || "")}</textarea>
          <label class="check-row"><input type="checkbox" name="mature" ${u.mature ? "checked" : ""}> Show mature content</label>
          <button class="auth-btn" type="submit">Save changes</button>
          <div class="set-msg" id="set-profile-msg"></div>
        </form>
      </div>
      <div class="set-card">
        <div class="set-title">Anonymous mode</div>
        <div class="set-row">Posts and comments you make while this is on are shown under an anonymous alias.</div>
        <label class="check-row"><input type="checkbox" id="set-anon" ${u.anonymous ? "checked" : ""}> Enable anonymous mode</label>
        <div class="set-msg" id="set-anon-msg"></div>
      </div>
      <div class="set-card">
        <div class="set-title">Connected accounts</div>
        <div class="set-row">Connect Google, GitHub, or Microsoft to sign in to this same WatermelonKatana account.</div>
        <div id="mobile-connected-accounts">Loading…</div>
        <div class="set-msg" id="mobile-connected-accounts-msg"></div>
      </div>
      <div class="set-card">
        <div class="set-title">${u.hasPassword ? "Change password" : "Set password"}</div>
        <form class="auth-form" id="set-password">
          ${u.hasPassword ? '<input class="auth-input" name="current" type="password" placeholder="Current password" required autocomplete="current-password">' : ""}
          <input class="auth-input" name="next" type="password" placeholder="New password" required autocomplete="new-password">
          <input class="auth-input" name="confirm" type="password" placeholder="Confirm new password" required autocomplete="new-password">
          <button class="auth-btn" type="submit">${u.hasPassword ? "Change password" : "Set password"}</button>
          <div class="set-msg" id="set-password-msg"></div>
        </form>
      </div>
      <button class="auth-btn alt" id="set-logout" type="button">Log out</button>
      <div class="set-msg" id="set-logout-msg"></div>` : `
      <div class="set-card">
        <div class="set-title">Account</div>
        <div class="set-row">You aren\u2019t logged in.</div>
        <button class="auth-btn" id="set-login" type="button">Go to login</button>
      </div>`;
    settingsRoot.innerHTML = `
      <h2>Settings</h2>
      <div class="set-card">
        <div class="set-title">Appearance</div>
        <div class="auth-tabs">
          <button class="chat-tab-btn ${theme === "dark" ? "active" : ""}" data-set-theme="dark" type="button">Dark</button>
          <button class="chat-tab-btn ${theme === "light" ? "active" : ""}" data-set-theme="light" type="button">Light</button>
        </div>
      </div>
      ${account}`;
    settingsRoot.querySelectorAll("[data-set-theme]").forEach(b => b.addEventListener("click", () => setTheme(b.dataset.setTheme)));
    const on = (id, type, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(type, fn); };
    on("set-login", "click", () => goToPage(1));
    on("set-profile", "submit", saveProfile);
    on("set-password", "submit", changePassword);
    on("set-logout", "click", logout);
    on("set-anon", "change", toggleAnonymous);
    if (u) loadMobileConnectedAccounts();
    const params = new URLSearchParams(location.search);
    if (params.get("accounts") === "linked") {
      setMsg(document.getElementById("mobile-connected-accounts-msg"), "Account connected.", true);
    }
    const oauthErrors = {
      identity_in_use: "That external account is already connected to another WatermelonKatana account.",
      provider_already_linked: "An account from that provider is already connected here.",
      failed: "The provider could not complete account linking.",
      cancelled: "Account linking was cancelled.",
    };
    if (oauthErrors[params.get("oauthError")]) {
      setMsg(document.getElementById("mobile-connected-accounts-msg"), oauthErrors[params.get("oauthError")], false);
    }
  }

  async function loadMobileConnectedAccounts() {
    const list = document.getElementById("mobile-connected-accounts");
    const message = document.getElementById("mobile-connected-accounts-msg");
    if (!list || !message) return;

    list.textContent = "Loading…";
    try {
      const response = await fetch("/api/auth/oauth/identities");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not load connected accounts.");

      list.replaceChildren();
      const linked = new Map(data.identities.map(identity => [identity.provider, identity]));
      const hasAnotherMethod = data.hasPassword || data.identities.length > 1;
      const providers = [
        { id: "github", name: "GitHub" },
        { id: "google", name: "Google" },
        { id: "microsoft", name: "Microsoft" },
      ];

      for (const provider of providers) {
        const identity = linked.get(provider.id);
        const row = document.createElement("div");
        row.className = "connected-account-row";

        const copy = document.createElement("div");
        copy.className = "connected-account-copy";
        const name = document.createElement("strong");
        name.textContent = provider.name;
        const detail = document.createElement("span");
        detail.textContent = identity
          ? (identity.displayName || identity.email || "Connected")
          : "Not connected";
        copy.append(name, detail);

        const action = identity ? document.createElement("button") : document.createElement("a");
        action.className = "auth-btn alt connected-account-action";
        if (identity) {
          action.type = "button";
          action.textContent = "Disconnect";
          action.disabled = !hasAnotherMethod;
          action.title = hasAnotherMethod
            ? "Disconnect " + provider.name
            : "Set a password or connect another provider first";
          action.addEventListener("click", async () => {
            if (!confirm("Disconnect " + provider.name + " from your WatermelonKatana account?")) return;
            action.disabled = true;
            try {
              const unlinkResponse = await fetch("/api/auth/oauth/" + provider.id, {
                method: "DELETE",
              });
              const unlinkData = await unlinkResponse.json();
              if (!unlinkResponse.ok) throw new Error(unlinkData.message || "Could not disconnect account.");
              setMsg(message, provider.name + " disconnected.", true);
              await loadMobileConnectedAccounts();
            } catch (error) {
              setMsg(message, error.message, false);
              action.disabled = false;
            }
          });
        } else {
          action.href = "/api/auth/oauth/" + provider.id + "/link";
          action.textContent = "Connect";
          action.setAttribute("aria-label", "Connect " + provider.name);
        }

        row.append(copy, action);
        list.append(row);
      }
    } catch (error) {
      console.error("Could not load connected accounts:", error);
      list.textContent = error.message || "Could not load connected accounts.";
    }
  }

  async function saveProfile(e) {
    e.preventDefault();
    const f = e.target;
    const u = authData.user;
    const msg = document.getElementById("set-profile-msg");
    setMsg(msg, "Saving…", true);
    try {
      await jsonRequest("PUT", "/api/auth/update", {
        username: f.elements.username.value.trim(),
        avatar: u.avatar,
        banner: u.banner,
        biography: f.elements.biography.value,
        mature: f.elements.mature.checked,
        avatarpos: u.avatarpos,
        bannerpos: u.bannerpos,
        flair: u.flair,
        anonymous: u.anonymous
      });
      await loadAuth();
      renderProfile();
      renderSettings();
      setMsg(document.getElementById("set-profile-msg"), "Saved.", true);
    } catch (err) {
      setMsg(msg, err.message, false);
    }
  }

  // Saves a single profile field (the update endpoint wants the full profile)
  async function savePref(key, value) {
    const u = authData && authData.auth ? authData.user : null;
    if (!u) throw new Error("Not signed in!");
    const body = {
      username: u.username,
      biography: u.biography,
      avatar: u.avatar,
      banner: u.banner,
      mature: u.mature,
      avatarpos: u.avatarpos,
      bannerpos: u.bannerpos,
      flair: u.flair
    };
    body[key] = value;
    await jsonRequest("PUT", "/api/auth/update", body);
    u[key] = value;
  }

  async function toggleAnonymous(e) {
    const box = e.target, want = box.checked;
    const msg = document.getElementById("set-anon-msg");
    box.disabled = true;
    setMsg(msg, "Saving…", true);
    try {
      await savePref("anonymous", want);
      setMsg(msg, want ? "Anonymous mode is on." : "Anonymous mode is off.", true);
      if (want) showAnonPopup();
    } catch (err) {
      box.checked = !want;
      setMsg(msg, err.message, false);
    } finally {
      box.disabled = false;
    }
  }

  function showAnonPopup() {
    const old = document.getElementById("anon-modal");
    if (old) old.remove();
    const overlay = document.createElement("div");
    overlay.id = "anon-modal";
    overlay.className = "err-overlay";
    overlay.innerHTML = `
      <div class="err-box">
        <h3 class="anon-title">Anonymous mode is on</h3>
        <p>Posts and comments you make while anonymous mode is on are shown under an anonymous alias instead of your username and profile picture.</p>
        <p><strong>Never reveal your identity while in anonymous mode.</strong> You only get <strong>one</strong> anonymous ID, so it stays the same every time. If anyone connects it to you, that link is permanent.</p>
        <div class="err-actions"><button type="button" id="anon-ok">I understand</button></div>
      </div>`;
    overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
    document.getElementById("anon-ok").addEventListener("click", () => overlay.remove());
  }

  async function changePassword(e) {
    e.preventDefault();
    const f = e.target;
    const msg = document.getElementById("set-password-msg");
    if (f.elements.next.value !== f.elements.confirm.value) return setMsg(msg, "Passwords don\u2019t match.", false);
    setMsg(msg, "Saving…", true);
    try {
      await jsonRequest("POST", "/api/auth/changePassword", {
        currentPassword: f.elements.current ? f.elements.current.value : undefined,
        newPassword: f.elements.next.value
      });
      f.reset();
      authData.user.hasPassword = true;
      setMsg(msg, "Password saved.", true);
      await loadMobileConnectedAccounts();
    } catch (err) {
      setMsg(msg, err.message, false);
    }
  }

  async function logout() {
    const btn = document.getElementById("set-logout");
    btn.disabled = true;
    try {
      await fetch("/logout", { redirect: "manual" });
    } catch (err) {
      console.error(err);
    }
    await loadAuth();
    renderProfile();
    renderSettings();
    if (authData.auth) {
      setMsg(document.getElementById("set-logout-msg"), "Couldn\u2019t log out. Try again.", false);
      document.getElementById("set-logout").disabled = false;
    }
  }


  /* ==========================================================================
    11. COMPOSE (new project / new forum post)
    ========================================================================== */

  async function openCompose(mode) {
    composeMode = mode;
    document.getElementById("cv-title").textContent = mode === "forum" ? "New forum post" : "New project";
    composeView.classList.add("open");
    composeScroll.scrollTop = 0;
    composeScroll.innerHTML = '<div class="status">Loading…</div>';
    if (!history.state?.compose) history.pushState({ compose: true, mode }, "", mode === "forum" ? "/forum/post" : "/publish");
    await loadAuth();
    renderCompose();
  }

  function closeCompose() {
    composeView.classList.remove("open");
  }

  function renderCompose() {
    if (!authData || !authData.auth) {
      composeScroll.innerHTML = '<div class="status">You need to be logged in to publish.<br><button id="cv-login">Go to login</button></div>';
      document.getElementById("cv-login").addEventListener("click", () => {
        if (history.state?.compose) history.back();
        goToPage(1);
      });
      return;
    }
    const project = composeMode === "project";
    const forum = composeMode === "forum";
    composeScroll.innerHTML = `
      <div class="auth-error" id="cv-error" hidden></div>
      <form class="auth-form" id="cv-form">
        <div class="field-label">Title</div>
        <input class="auth-input" name="title" type="text" required maxlength="100" autocomplete="off">
        ${project ? `
        <div class="field-label">Project link</div>
        <input class="auth-input" name="link" type="url" required placeholder="https://" autocapitalize="none" autocorrect="off">
        <div class="field-label">Thumbnail (optional)</div>
        <div class="file-pick">
          <label class="auth-btn alt" for="cv-thumb">Choose image</label>
          <input id="cv-thumb" name="thumbnail" type="file" accept="image/*" hidden>
          <img class="file-thumb" id="cv-preview" alt="" hidden>
        </div>
        ` : ""}
        <div class="field-label">${project ? "Description" : "Post"}</div>
        <textarea id="cv-content" class="auth-input" name="content" ${project ? "" : "required"}></textarea>
        <div class="field-label">Tags (separated by commas)</div>
        <input class="auth-input" name="tags" type="text" placeholder="game, platformer" autocapitalize="none" autocomplete="off">
        <label class="check-row"><input type="checkbox" name="mature"> Mature content</label>
        <label class="check-row"><input type="checkbox" name="hidden"> Hidden (unlisted)</label>
        ${forum ? `<i data-lucide="image-up" id="cv-image-up"></i>` : ""}
        <button class="auth-btn" id="cv-submit" type="submit">Publish</button>
      </form>`;
      
    document.getElementById("cv-form").addEventListener("submit", submitCompose);
        
    const thumbInput = document.getElementById("cv-thumb");
    if (thumbInput) {
      thumbInput.addEventListener("change", () => {
        const preview = document.getElementById("cv-preview");
        const file = thumbInput.files[0];
        if (preview.src.startsWith("blob:")) URL.revokeObjectURL(preview.src);
        if (file) {
          preview.src = URL.createObjectURL(file);
          preview.hidden = false;
        } else {
          preview.removeAttribute("src");
          preview.hidden = true;
        }
      });
    }

    if (window.lucide) lucide.createIcons();
    if (forum) {
      MobileUpload.attach('cv-image-up', {
    onUpload: function(url) {
      const commentBox = document.getElementById('cv-content');
      const markdownImage = `![height=100](${url})`;
      commentBox.value += (commentBox.value ? '\n' : '') + markdownImage;
    }
  });
    }

    

  }

    

  async function uploadThumbnail(file) {
    if (typeof _arrayBufferToBase64 !== "function") throw new Error("mediaupload.js didn't load, check its path.");
    const params = new URLSearchParams();
    params.set("image", _arrayBufferToBase64(await file.arrayBuffer()));
    params.set("name", file.name.replace(/\.[^.]+$/, ""));
    const res = await fetch("/api/media/upload", { method: "POST", body: params });
    let data = {};
    try { data = await res.json(); } catch (err) {}
    if (res.status > 206 || !data.media || !data.media.url) {
      throw new Error("Image upload failed: " + (data.message || "HTTP " + res.status) + (data.error ? ". " + data.error : ""));
    }
    return data.media.url;
  }

  async function submitCompose(e) {
    e.preventDefault();
    const form = e.target;
    const errBox = document.getElementById("cv-error");
    const btn = document.getElementById("cv-submit");
    const project = composeMode === "project";
    const val = name => form.elements[name] ? form.elements[name].value.trim() : "";
    const body = {
      title: val("title"),
      content: form.elements.content.value.trim(),
      tags: parseTags(val("tags")),
      mature: form.elements.mature.checked,
      hidden: form.elements.hidden.checked
    };
    if (project) {
      body.link = val("link");
      body.thumbnail = "";
    }
    errBox.hidden = true;
    btn.disabled = true;
    btn.textContent = "Publishing…";
    try {
      await fetch(project ? "/publish" : "/forum/post");
      const picked = project ? form.elements.thumbnail.files[0] : null;
      if (picked) {
        btn.textContent = "Uploading image…";
        body.thumbnail = await uploadThumbnail(picked);
        btn.textContent = "Publishing…";
      }
      const res = await fetch(project ? "/api/project/publish" : "/api/forum/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      let data = {};
      try { data = await res.json(); } catch (err) {}
      if (res.status >= 400) {
        throw new Error((data.message || "Something went wrong") + (data.error ? ". " + data.error : ""));
      }
      if (history.state?.compose) history.back(); else closeCompose();
      apiCache.clear();
      apiPageCache.clear();
      reloadPage(currentIndex);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
      btn.disabled = false;
      btn.textContent = "Publish";
      composeScroll.scrollTop = 0;
    }
  }

  document.getElementById("add-btn").addEventListener("click", () => openCompose(currentIndex === 3 ? "forum" : "project"));
  document.getElementById("cv-back").addEventListener("click", () => {
    if (history.state?.compose) history.back(); else closeCompose();
  });


  /* ==========================================================================
    12. ABOUT VIEW
    ========================================================================== */

  function openAbout() {
    aboutView.classList.add("open");
    aboutScroll.scrollTop = 0;
    if (!history.state?.about) history.pushState({ about: true }, "");
  }

  function closeAbout() {
    aboutView.classList.remove("open");
  }

  document.getElementById("app-title").addEventListener("click", openAbout);
  document.getElementById("av-back").addEventListener("click", () => {
    if (history.state?.about) history.back(); else closeAbout();
  });


  /* ==========================================================================
    13. PAGE NAVIGATION & SWIPE BETWEEN TABS
    ========================================================================== */

  function pageForPath(path = location.pathname) {
    if (path === "/forum" || path === "/chat" || path.startsWith("/forum/discussion/")) return 3;
    const page = TAB_PATHS.indexOf(path);
    return page === -1 ? 0 : page;
  }

  function updateSlidePosition() {
    track.style.transform = `translateX(${-currentIndex * viewport.clientWidth}px)`;
    navIcons.forEach((icon, idx) => icon.classList.toggle("active", idx === currentIndex));
    mountPage(currentIndex);
    clearTimeout(unloadTimer);
    unloadTimer = setTimeout(unloadInactive, 450);
  }

  function goToPage(index) {
    if (!Number.isInteger(index) || index < 0 || index >= TOTAL_PAGES) return;
    currentIndex = index;
    track.classList.add("animate");
    updateSlidePosition();
    const path = TAB_PATHS[index];
    if (location.pathname !== path) history.pushState({ tab: index }, "", path);
    if (index === 3) syncChatTab(path);
  }

  /* ---- Horizontal swipe between pages ---- */

  function point(e) {
    return e.touches ? (e.touches[0] || e.changedTouches[0]) : e;
  }

  function dragStart(e) {
    if (e.target.closest && e.target.closest("input, textarea, button")) return;
    const p = point(e);
    isDragging = true; axis = null; deltaX = 0;
    startX = p.clientX; startY = p.clientY;
  }

  function dragMove(e) {
    if (!isDragging) return;
    const p = point(e);
    const dx = p.clientX - startX, dy = p.clientY - startY;
    if (axis === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (axis === "x") {
        track.classList.remove("animate");
        clearTimeout(unloadTimer);
        mountPage(currentIndex - 1);
        mountPage(currentIndex + 1);
      }
    }
    if (axis !== "x") return;
    deltaX = dx;
    // Rubber-band at the edges
    if ((currentIndex === 0 && dx > 0) || (currentIndex === TOTAL_PAGES - 1 && dx < 0)) deltaX = dx / 3;
    track.style.transform = `translateX(${-currentIndex * viewport.clientWidth + deltaX}px)`;
  }

  function dragEnd() {
    if (!isDragging) return;
    isDragging = false;
    if (axis === "x") {
      track.classList.add("animate");
      const threshold = viewport.clientWidth * 0.2;
      if (deltaX < -threshold && currentIndex < TOTAL_PAGES - 1) currentIndex++;
      else if (deltaX > threshold && currentIndex > 0) currentIndex--;
      justSwiped = true;
      setTimeout(() => { justSwiped = false; }, 50);
      goToPage(currentIndex);
    }
    axis = null; deltaX = 0;
  }

  viewport.addEventListener("touchstart", dragStart, { passive: true });
  viewport.addEventListener("touchmove", dragMove, { passive: true });
  viewport.addEventListener("touchend", dragEnd);
  viewport.addEventListener("touchcancel", dragEnd);
  viewport.addEventListener("mousedown", dragStart);
  window.addEventListener("mousemove", dragMove);
  window.addEventListener("mouseup", dragEnd);
  viewport.addEventListener("click", e => { if (justSwiped) { e.preventDefault(); e.stopPropagation(); } }, true);

  window.addEventListener("resize", updateSlidePosition);

  // Browser back/forward: close overlays, then sync to the URL
  window.addEventListener("popstate", () => {
    closePost();
    closeNotifs();
    closeCompose();
    closeAbout();
    currentIndex = pageForPath();
    updateSlidePosition();
    syncChatTab();
    const match = location.pathname.match(/^\/forum\/discussion\/([^/]+)$/);
    if (match) openPost(decodeURIComponent(match[1]));
  });


  /* ==========================================================================
    14. PAGE MOUNT / UNMOUNT LIFECYCLE
    (only the current page and its neighbours keep their lists loaded)
    ========================================================================== */

  function resetStatus(statusId) {
    const status = document.getElementById(statusId);
    status.style.display = "";
    status.textContent = "Loading…";
  }

  function unloadHome() {
    stopInfiniteList("featured-grid");
    stopInfiniteList("latest-grid");
    document.getElementById("featured-grid").innerHTML = "";
    document.getElementById("latest-grid").innerHTML = "";
    resetStatus("featured-status");
    resetStatus("latest-status");
  }

  function unloadSearch() {
    stopInfiniteList("search-grid");
    document.getElementById("search-grid").innerHTML = "";
    resetStatus("search-status");
  }

  function unloadForum() {
    stopInfiniteList("forum-list");
    document.getElementById("forum-list").innerHTML = "";
    resetStatus("forum-status");
  }

  // Index matches TAB_PATHS: home, profile, search, forum, settings
  const pageHooks = [
    { mount: refreshProjects, unmount: unloadHome },
    null,
    { mount: runSearch, unmount: unloadSearch },
    { mount: loadForum, unmount: unloadForum },
    null
  ];

  function mountPage(i) {
    const hooks = pageHooks[i];
    if (!hooks || mountedPages.has(i)) return;
    mountedPages.add(i);
    hooks.mount();
  }

  function unmountPage(i) {
    const hooks = pageHooks[i];
    if (!hooks || !mountedPages.has(i)) return;
    mountedPages.delete(i);
    hooks.unmount();
  }

  function unloadInactive() {
    pageHooks.forEach((hooks, i) => { if (i !== currentIndex) unmountPage(i); });
  }

  function reloadPage(i) {
    const hooks = pageHooks[i];
    if (!hooks || !mountedPages.has(i)) return;
    hooks.unmount();
    hooks.mount();
  }


  /* ==========================================================================
    15. TOUCH BEHAVIOUR TWEAKS
    ========================================================================== */

  // Block pinch-zoom gestures (iOS)
  ["gesturestart", "gesturechange", "gestureend"].forEach(type => document.addEventListener(type, e => e.preventDefault()));

  // Block double-tap zoom (except inside form fields)
  document.addEventListener("touchstart", e => {
    const t = e.touches[0];
    tapStart = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, time: Date.now() } : null;
  }, { passive: true });

  document.addEventListener("touchend", e => {
    if (!tapStart) return;
    const t = e.changedTouches[0];
    const isTap = Date.now() - tapStart.time < 300 && Math.hypot(t.clientX - tapStart.x, t.clientY - tapStart.y) < 10;
    tapStart = null;
    if (!isTap) return;
    const now = Date.now();
    if (now - lastTap < 400 && !(e.target.closest && e.target.closest("input, textarea, select"))) e.preventDefault();
    lastTap = now;
  }, { passive: false });


  /* ==========================================================================
    16. ADD-TO-HOME-SCREEN PROMPT
    ========================================================================== */

  function homeScreenPrompt() {
    const box = document.getElementById("a2hs");
    const text = document.getElementById("a2hs-text");
    const standalone = window.navigator.standalone === true ||
      (window.matchMedia && matchMedia("(display-mode: standalone)").matches);
    let hidden = false;
    try { hidden = localStorage.getItem("wk-a2hs-hide") === "1"; } catch (err) {}
    if (standalone || hidden) return; // already installed or opted out

    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    text.textContent = ios
      ? "Tap the Share button in your browser, then choose “Add to Home Screen” to use WatermelonKatana like an app."
      : "Open your browser menu (⋮), then choose “Add to Home screen” or “Install app” to use WatermelonKatana like an app.";

    setTimeout(() => { box.hidden = false; }, 1500);

    document.getElementById("a2hs-ok").addEventListener("click", () => { box.hidden = true; });
    document.getElementById("a2hs-never").addEventListener("click", () => {
      try { localStorage.setItem("wk-a2hs-hide", "1"); } catch (err) {}
      box.hidden = true;
    });
  }


  /* ==========================================================================
    17. INIT
    ========================================================================== */

  function restoreTab() {
    currentIndex = pageForPath();
    track.classList.remove("animate"); // jump instantly, no slide on load
    updateSlidePosition();
    syncChatTab();
    const match = location.pathname.match(/^\/forum\/discussion\/([^/]+)$/);
    if (match) openPost(decodeURIComponent(match[1]));
    requestAnimationFrame(() => requestAnimationFrame(() => track.classList.add("animate")));
  }

  applyTheme(themeNow());
  if (window.lucide) lucide.createIcons();

  loadAuth().then(() => { renderProfile(); renderSettings(); });
  restoreTab();
  homeScreenPrompt();