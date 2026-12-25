(async function initWatermelonKatanaEditorIntegration() {
  if (window.__wkEditorIntegrationStarted) return;
  window.__wkEditorIntegrationStarted = true;

  const editor = window;
  const framedoc = document;
  const EditorHost = window.EditorHost;
  const WK_HOST_ORIGIN = new URL(window.EditorHostConfig?.origin || document.referrer).origin;
  const hostParams = new URLSearchParams(location.search);
  const pid = hostParams.get('projectId');
  const workspaceName = hostParams.get('workspaceName') || 'Workspace';
  const wait = t => new Promise(resolve => setTimeout(resolve, t));

  if (!EditorHost) throw new Error('WatermelonKatana host bridge is unavailable.');

  // These adapters represent host-owned File System Access handles without
  // sending the origin-bound native handles into the GitHub Pages frame.
  class WKHostFileHandle {
    constructor(sessionId, name, directoryPath = null) {
      this.sessionId = String(sessionId);
      this.name = String(name || 'file');
      this.kind = 'file';
      this.directoryPath = directoryPath == null ? null : String(directoryPath);
    }
    getFile() {
      return this.directoryPath == null
        ? EditorHost.readPickedFile(this.sessionId)
        : EditorHost.readDirectoryFile(this.sessionId, this.directoryPath);
    }
    queryPermission(options = {}) {
      return this.directoryPath == null
        ? EditorHost.queryPickedFilePermission(this.sessionId, options)
        : Promise.resolve('granted');
    }
    createWritable() {
      const chunks = [];
      let closed = false;
      const save = value => this.directoryPath == null
        ? EditorHost.writePickedFile(this.sessionId, value)
        : EditorHost.writeDirectoryFile(this.sessionId, this.directoryPath, value);
      return {
        async write(value) {
          if (closed) throw new Error('This file write stream is already closed.');
          chunks.push(value);
        },
        async close() {
          if (closed) return;
          closed = true;
          await save(new Blob(chunks));
        },
        async abort() {
          closed = true;
          chunks.length = 0;
        }
      };
    }
  }

  function appendHostPath(base, name) {
    const part = String(name || '');
    if (!part || part === '.' || part === '..' || part.includes('/') || part.includes(String.fromCharCode(92))) {
      throw new Error('Invalid local workspace entry name.');
    }
    return base ? String(base) + '/' + part : part;
  }

  class WKHostDirectoryHandle {
    constructor(sessionId, path = '', name = 'Folder') {
      this.__wkRemoteFileSystemHandleKind = 'directory';
      this.sessionId = String(sessionId);
      this.path = String(path || '');
      this.name = String(name || 'Folder');
      this.kind = 'directory';
    }
    async *values() {
      const entries = await EditorHost.listDirectory(this.sessionId, this.path);
      for (const entry of entries || []) {
        const childPath = appendHostPath(this.path, entry.name);
        if (entry.kind === 'directory') {
          yield new WKHostDirectoryHandle(this.sessionId, childPath, entry.name);
        } else if (entry.kind === 'file') {
          yield new WKHostFileHandle(this.sessionId, entry.name, childPath);
        }
      }
    }
    async getDirectoryHandle(name, options = {}) {
      const path = appendHostPath(this.path, name);
      await EditorHost.resolveDirectory(this.sessionId, path, !!options.create);
      return new WKHostDirectoryHandle(this.sessionId, path, name);
    }
    async getFileHandle(name) {
      const path = appendHostPath(this.path, name);
      return new WKHostFileHandle(this.sessionId, name, path);
    }
    removeEntry(name, options = {}) {
      return EditorHost.removeDirectoryEntry(this.sessionId, this.path, name, options);
    }
    queryPermission(options = {}) {
      return EditorHost.queryDirectoryPermission(this.sessionId, options);
    }
    requestPermission(options = {}) {
      return EditorHost.requestDirectoryPermission(this.sessionId, options);
    }
  }

  function installHostFilePicker(name, value) {
    try {
      Object.defineProperty(editor, name, {
        configurable:true,
        enumerable:false,
        writable:true,
        value
      });
    } catch (error) {
      console.error('[WatermelonKatana Editor] Could not install the host ' + name + ' bridge:', error);
    }
  }

  const hostPickerSupport = await EditorHost.getFilePickerSupport();
  if (hostPickerSupport?.showOpenFilePicker) {
    installHostFilePicker('showOpenFilePicker', options =>
      EditorHost.showOpenFilePicker(options || {})
    );
  }
  if (hostPickerSupport?.showSaveFilePicker) {
    installHostFilePicker('showSaveFilePicker', options =>
      EditorHost.showSaveFilePicker(options || {}).then(handle =>
        new WKHostFileHandle(handle.id, handle.name)
      )
    );
  }
  if (hostPickerSupport?.showDirectoryPicker) {
    installHostFilePicker('showDirectoryPicker', options =>
      EditorHost.showDirectoryPicker(options || {}).then(handle =>
        new WKHostDirectoryHandle(handle.id, '', handle.name)
      )
    );
  }

  editor.wkHostFileSystem = Object.freeze({
    createDirectoryHandle(handle) {
      return new WKHostDirectoryHandle(handle.id, '', handle.name);
    }
  });

  // The host executes authenticated requests in its own origin. Only WK API
  // requests are routed through the bridge; Editor/GitHub traffic stays local.
  async function wkHostFetch(input, options = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url, WK_HOST_ORIGIN);
    const normalizedHeaders = new Headers(options.headers || {});
    let body = options.body == null ? null : options.body;
    if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
      body = body.toString();
      if (!normalizedHeaders.has('Content-Type')) normalizedHeaders.set('Content-Type', 'application/x-www-form-urlencoded;charset=UTF-8');
    } else if (typeof FormData !== 'undefined' && body instanceof FormData) {
      body = {__wkFormData:true, entries:Array.from(body.entries())};
    }
    const headers = Array.from(normalizedHeaders.entries());
    const result = await EditorHost.fetch(url.href, {
      method: options.method || 'GET',
      headers,
      body,
      cache: options.cache || 'no-store'
    });
    const responseText = String(result.body ?? '');
    const responseHeaders = new Headers(result.headers || []);
    return {
      ok: !!result.ok,
      status: Number(result.status) || 0,
      statusText: String(result.statusText || ''),
      headers: responseHeaders,
      async text() { return responseText; },
      async json() { return JSON.parse(responseText); },
      async blob() { return new Blob([responseText]); }
    };
  }

  editor.getAuth = () => EditorHost.getAuth();
  const originalFetch = window.fetch.bind(window);
  window.fetch = function(input, options) {
    const raw = typeof input === 'string' ? input : input?.url;
    if (typeof raw === 'string' && (raw.startsWith('/api/') || raw.startsWith(WK_HOST_ORIGIN + '/api/'))) {
      return wkHostFetch(input, options || {});
    }
    return originalFetch(input, options);
  };

  while (!editor.__sharedBrowserNetwork?._requestObject) await wait(25);
  const originalRequestObject = editor.__sharedBrowserNetwork._requestObject;
  editor.__sharedBrowserNetwork._requestObject = async function(request, ...args) {
    let requestOrigin = '';
    try { requestOrigin = new URL(request.url, WK_HOST_ORIGIN).origin; } catch (_) {}
    if (requestOrigin !== WK_HOST_ORIGIN) return originalRequestObject.call(this, request, ...args);
    const headers = new request.headers.constructor(request.headers);
    if (!headers.has('X-From-Emulator')) headers.append('X-From-Emulator', '1');
    const modifiedRequest = new request.constructor(request, {headers});

    // Network._requestObject receives (request, type, filter), not fetch options.
    // Rebuild the fetch init from the Request itself so its method, headers,
    // and body survive the host bridge. Read a clone to leave the original
    // request body available to callers and DevTools.
    const method = modifiedRequest.method;
    const body = method === 'GET' || method === 'HEAD'
      ? null
      : await modifiedRequest.clone().arrayBuffer();

    return wkHostFetch.call(this, modifiedRequest, {
      method,
      headers: modifiedRequest.headers,
      body,
      cache: modifiedRequest.cache
    });
  };


      
      var nameplate = framedoc.getElementById("projectName");
       if (pid) {
        const projectOwner = new URLSearchParams(location.search).get('projectOwner') !== '0';
        const toolbarLeft = framedoc.getElementsByClassName("toolbar-left")[0];
        while (toolbarLeft.firstChild) toolbarLeft.removeChild(toolbarLeft.firstChild);
        const exitLink = framedoc.createElement("a");
        exitLink.href = new URL("/project/" + encodeURIComponent(pid), WK_HOST_ORIGIN).href;
        exitLink.target = "_top";
        const exitButton = framedoc.createElement("button");
        exitButton.textContent = "Exit";
        exitLink.appendChild(exitButton);
        toolbarLeft.prepend(exitLink);
        // Owners publish through WatermelonKatana; non-owners still need
        // the editor's local save and ZIP export for their detached remix.
        if (projectOwner) {
          framedoc.getElementById("saveProjectBtn").outerHTML = '';
          framedoc.getElementById("saveZipBtn").outerHTML = '';
        }
        nameplate.style['font-weight'] = "bold";
        nameplate.id = "";
        nameplate.innerText = workspaceName;
        
        var replaceRepo = (clear) => {
          var repoSelect = framedoc.querySelector('[data-repo]');
          if (!repoSelect || repoSelect.children.length === 1) return;
          repoSelect.innerHTML = `<option value=${repoSelect.value}>${repoSelect.value}</option>`;
          clear();
        }

        const logSidebarChange = (event) => {
          const sidebar = event?.sidebar || event?.name || event?.id || sidebarNames[event?.buttonId] || 'Unknown';
          replaceRepo(()=>{});
          const timer = setInterval(()=>replaceRepo(()=>clearInterval(timer)),1);
        };

        if (typeof editor.EditorApp?.onSidebarChange === 'function') {
          editor.EditorApp.onSidebarChange(logSidebarChange);
        } else if (typeof editor.EditorApp?.on === 'function') {
          editor.EditorApp.on('sidebarChange', logSidebarChange);
        }
      } else {
        const toolbarLeft = framedoc.getElementsByClassName("toolbar-left")[0];
        const exitLink = framedoc.createElement("a");
        exitLink.href = WK_HOST_ORIGIN + "/";
        exitLink.target = "_top";
        const exitButton = framedoc.createElement("button");
        exitButton.textContent = "Exit";
        exitLink.appendChild(exitButton);
        toolbarLeft.appendChild(exitLink);
      }

      // --- WatermelonKatana Extension ---------------------------------------

      const WK_EXTENSION = {
        id: 'watermelonkatana',
        name: 'WatermelonKatana',
        description: 'A WatermelonKatana extension. Allows you to edit and publish your projects from within the editor.',
        icon: '<img src="' + WK_HOST_ORIGIN + '/images/icon.png" alt="WatermelonKatana" style="width:100%;height:100%;object-fit:contain">',
        open() {
          return editor.EditorApp.openBuiltin('watermelonkatana');
        }
      };

      const factories =
        editor.EditorBuiltinFactories =
        editor.EditorBuiltinFactories || {};


      // --- WatermelonKatana Monaco theme -----------------------------------------
      // WatermelonKatana applies its own Monaco theme only after this extension loads.
      // The base Editor keeps its default theme; WK does not mutate EditorTheme.
      // This Monaco build styles semantic tokens through its token-theme `rules`
      // table (it does not consume `semanticTokenColors`), so semantic token
      // categories are deliberately represented as rules below.
      const WK_MONACO_THEME = {
        name: 'watermelonkatanatest-theme',
        base: 'vs-dark',
        inherit: true,
        semanticHighlighting: true,

        // Newer Monaco builds use semanticTokenColors for language-service
        // classifications; keep these alongside the token rules below so the
        // same WatermelonKatana palette works in both Monaco generations.
        semanticTokenColors: {
          class: '#00c23a',
          type: '#00c23a',
          interface: '#00c23a',
          struct: '#00c23a',
          enum: '#00c23a',
          namespace: '#65b782',
          function: '#3cdfa9',
          method: '#3cdfa9',
          parameter: '#de6c83',
          property: '#c98f9c',
          variable: '#d7eee0',
          number: '#82aaff',
          boolean: '#ff465d',
          operator: '#b8737f',
          keyword: '#de6c83',
          comment: '#6f7d74',
          string: '#d9536f'
        },

        colors: {
          'editor.background': '#181818',
          'editor.foreground': '#e8e8e8',
          'editorGutter.background': '#181818',
          'sideBar.background': '#181818',
          'sideBarSectionHeader.background': '#181818',
          'activityBar.background': '#181818',
          'panel.background': '#181818',
          'terminal.background': '#181818',
          'editorGroupHeader.tabsBackground': '#181818',
          'editorGroupHeader.tabsBorder': '#141414',
          'tab.border': '#141414',
          'tab.activeBorder': '#de6c8320',
          'tab.unfocusedActiveBorder': '#de6c8310',
          'editorWidget.background': '#181818',
          'editorHoverWidget.background': '#181818',
          'editorHoverWidget.border': '#de6c83aa',
          'editorWidget.border': '#de6c83aa',
          'input.background': '#181818',
          'inputOption.activeBackground': '#de6c8328',
          'inputOption.activeBorder': '#de6c83',
          'dropdown.background': '#181818',
          'dropdown.border': '#292929',
          'peekViewEditor.background': '#181818',
          'peekViewResult.background': '#181818',
          'peekViewBorder': '#de6c83aa',
          'editorCursor.foreground': '#3cdfa9',
          'editor.selectionBackground': '#de6c8366',
          'editor.inactiveSelectionBackground': '#de6c8338',
          'editor.selectionHighlightBackground': '#de6c8328',
          'editor.lineHighlightBackground': '#3cdfa90d',
          'editor.wordHighlightBackground': '#de6c8328',
          'editor.wordHighlightStrongBackground': '#de6c8338',
          'editorLineNumber.foreground': '#666666',
          'editorLineNumber.activeForeground': '#3cdfa9',
          'editorIndentGuide.background': '#ffffff12',
          'editorIndentGuide.activeBackground': '#de6c8355',
          'editorWhitespace.foreground': '#ffffff18',
          'editorBracketMatch.background': '#de6c8322',
          'editorBracketMatch.border': '#de6c83aa',
          'editor.findMatchBackground': '#3cdfa944',
          'editor.findMatchHighlightBackground': '#3cdfa922',
          'editorOverviewRuler.border': '#00000000',
          'minimap.background': '#181818',
          'scrollbarSlider.background': '#ffffff18',
          'scrollbarSlider.hoverBackground': '#ffffff2b',
          'scrollbarSlider.activeBackground': '#de6c8388'
        },

        rules: [
          // Semantic token categories. The bundled Monaco version resolves
          // semantic tokens through this same token-theme rule table.
          { token: 'class', foreground: '00c23a' },
          { token: 'type', foreground: '00c23a' },
          { token: 'interface', foreground: '00c23a' },
          { token: 'struct', foreground: '00c23a' },
          { token: 'enum', foreground: '00c23a' },
          { token: 'namespace', foreground: '65b782' },
          { token: 'function', foreground: '3cdfa9' },
          { token: 'method', foreground: '3cdfa9' },
          { token: 'parameter', foreground: 'de6c83' },
          { token: 'property', foreground: 'c98f9c' },
          { token: 'member', foreground: 'c98f9c' },
          { token: 'variable', foreground: 'd7eee0' },
          { token: 'number', foreground: '82aaff' },
          { token: 'boolean', foreground: 'ff465d' },
          { token: 'operator', foreground: 'c7c7c7' },
          { token: 'keyword', foreground: 'de6c83' },
          { token: 'comment', foreground: '6f7d74', fontStyle: 'italic' },
          { token: 'string', foreground: 'd9536f' },

          // More-specific JavaScript / TypeScript semantic or TextMate tokens.
          { token: 'function.declaration', foreground: '3cdfa9' },
          { token: 'method.declaration', foreground: '3cdfa9' },
          { token: 'class.declaration', foreground: '00c23a' },
          { token: 'type.declaration', foreground: '00c23a' },
          { token: 'parameter.declaration', foreground: 'de6c83' },
          { token: 'keyword.control', foreground: 'ff465d' },
          { token: 'keyword.control.flow', foreground: 'ff465d' },
          { token: 'keyword.control.conditional', foreground: 'ff465d' },
          { token: 'keyword.control.loop', foreground: 'ff465d' },
          { token: 'keyword.operator.logical', foreground: 'c7c7c7' },
          { token: 'keyword.operator.comparison', foreground: 'c7c7c7' },
          { token: 'keyword.operator.arithmetic', foreground: 'c7c7c7' },
          { token: 'keyword.declaration', foreground: 'de6c83' },
          { token: 'storage.type', foreground: 'de6c83' },
          { token: 'storage.type.function', foreground: 'de6c83' },
          { token: 'keyword.operator.new', foreground: 'de6c83' },
          { token: 'variable.language.this', foreground: 'de6c83' },
          { token: 'variable.readonly', foreground: 'd7eee0' },
          { token: 'constant.language.boolean', foreground: 'ff465d' },

          // Function/type names from TextMate tokenization, where available.
          { token: 'entity.name.function', foreground: '3cdfa9' },
          { token: 'support.function', foreground: '3cdfa9' },
          { token: 'meta.function-call', foreground: '3cdfa9' },
          { token: 'entity.name.type.class', foreground: '00c23a' },
          { token: 'entity.name.type', foreground: '00c23a' },
          { token: 'entity.name.class', foreground: '00c23a' },
          { token: 'support.type', foreground: '00c23a' },

          // JS / TS literals.
          { token: 'constant.numeric', foreground: '82aaff' },
          { token: 'number', foreground: '82aaff' },
          { token: 'boolean', foreground: 'ff465d' },
          { token: 'keyword.operator', foreground: 'c7c7c7' },
          { token: 'operator', foreground: 'b8737f' },
          { token: 'string', foreground: 'd9536f' },
          { token: 'string.escape', foreground: 'ff8097' },

          // HTML/XML.
          { token: 'entity.name.tag', foreground: '3f9b67' },
          { token: 'entity.name.tag.html', foreground: '3f9b67' },
          { token: 'tag', foreground: '3f9b67' },
          { token: 'tag.html', foreground: '3f9b67' },
          { token: 'tag.xml', foreground: '3f9b67' },
          { token: 'delimiter.html', foreground: 'd5d8d6' },
          { token: 'delimiter.xml', foreground: 'd5d8d6' },
          { token: 'delimiter.tag.html', foreground: 'd5d8d6' },
          { token: 'delimiter.tag.xml', foreground: 'd5d8d6' },
          { token: 'punctuation.definition.tag.begin.html', foreground: 'd5d8d6' },
          { token: 'punctuation.definition.tag.end.html', foreground: 'd5d8d6' },
          { token: 'punctuation.definition.tag.html', foreground: 'd5d8d6' },
          { token: 'attribute.name.html', foreground: 'ffb0bd' },
          { token: 'attribute.name.xml', foreground: 'ffb0bd' },
          { token: 'entity.other.attribute-name.html', foreground: 'ffb0bd' },
          { token: 'entity.other.attribute-name', foreground: 'ffb0bd' },
          { token: 'attribute.value.html', foreground: 'd9536f' },
          { token: 'attribute.value.xml', foreground: 'd9536f' },
          { token: 'string.quoted.double.html', foreground: 'd9536f' },
          { token: 'string.quoted.single.html', foreground: 'd9536f' },
          { token: 'metatag.html', foreground: '3f9b67' },
          { token: 'metatag.content.html', foreground: '3f9b67' },
          { token: 'type.css', foreground: '3f9b67' },
          { token: 'attribute.name.css', foreground: 'ffb0bd' },
          { token: 'attribute.value.css', foreground: 'd9536f' },

          { token: 'comment.doc', foreground: '789187', fontStyle: 'italic' }
        ]
      };

      // EditorTheme is the public extension override point. Assigning here intentionally
      // replaces the active theme while the base Editor remains WK-agnostic.
      // EditorTheme is the public extension override point.
      editor.EditorTheme = {
        id: WK_MONACO_THEME.name,
        monaco: WK_MONACO_THEME
      };

      function installWKHighlightStyles() {
        if (framedoc.getElementById('wk-monaco-semantic-styles')) return;
        const style = framedoc.createElement('style');
        style.id = 'wk-monaco-semantic-styles';
        style.textContent = [
          '.wk-monaco-function-token{color:#3cdfa9 !important;}',
          '.wk-monaco-keyword-token{color:#ff465d !important;}',
          '.wk-monaco-class-token{color:#00c23a !important;}',
          '.wk-monaco-variable-token{color:#d7eee0 !important;}',
          '.wk-monaco-object-key-token{color:#afcc8f !important;}',
          '.wk-monaco-property-token{color:#c98f9c !important;}',
          '.wk-monaco-operator-token{color:#c7c7c7 !important;}',
          '.wk-monaco-parameter-token{color:#de6c83 !important;}'
        ].join('');
        framedoc.head?.appendChild(style);
      }

      function isWKCodeModel(model) {
        const id = model?.getLanguageId?.();
        return id === 'javascript' || id === 'typescript' ||
          id === 'javascriptreact' || id === 'typescriptreact' || id === 'html';
      }

      function addWKRange(ranges, monaco, model, start, end, className) {
        if (end <= start) return;
        const a = model.getPositionAt(start);
        const b = model.getPositionAt(end);
        ranges.push({
          range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column),
          options: { inlineClassName: className, inlineClassNameAffectsLetterSpacing: false }
        });
      }

      function lexWKCode(text) {
        const tokens = [];
        let i = 0;
        while (i < text.length) {
          const ch = text[i], next = text[i + 1];
          if (/\s/.test(ch)) { i++; continue; }
          if (ch === '/' && next === '/') {
            const nl = text.indexOf('\n', i + 2);
            i = nl < 0 ? text.length : nl;
            continue;
          }
          if (ch === '/' && next === '*') {
            const close = text.indexOf('*/', i + 2);
            i = close < 0 ? text.length : close + 2;
            continue;
          }
          if (ch === '"' || ch === "'" || ch === String.fromCharCode(96)) {
            const quote = ch;
            i++;
            while (i < text.length) {
              if (text[i] === '\\') { i += 2; continue; }
              if (text[i] === quote) { i++; break; }
              i++;
            }
            continue;
          }
          if (/[A-Za-z_$]/.test(ch)) {
            const start = i++;
            while (i < text.length && /[A-Za-z0-9_$]/.test(text[i])) i++;
            tokens.push({value:text.slice(start,i),start,end:i,type:'id'});
            continue;
          }
          const two = text.slice(i, i + 2);
          const three = text.slice(i, i + 3);
          const multi = ['===','!==','>>>','=>','==','!=','<=','>=','++','--','+=','-=','*=','/=','%=','**','&&','||','??','?.','<<','>>','...'];
          const value = multi.includes(three) ? three : multi.includes(two) ? two : ch;
          tokens.push({value,start:i,end:i+value.length,type:'punct'});
          i += value.length;
        }
        return tokens;
      }

      function isWKOperator(value) {
        return new Set(['=','+','-','*','/','%','**','++','--','+=','-=','*=','/=','%=','==','===','!=','!==','<','>','<=','>=','&&','||','??','!','~','&','|','^','<<','>>','>>>','=>','?.','?',';',':']).has(value);
      }

      function isWKControlWord(value) {
        return new Set(['if','else','for','while','do','switch','case','catch','finally','try',
          'throw','return','break','continue','default','yield','await','with']).has(value);
      }

      function isWKNewExpression(tokens, index) {
        let i = index - 1;
        if (tokens[i]?.value === 'new') return true;
        while (i >= 0 && (tokens[i].type === 'id' || tokens[i].value === '.' || tokens[i].value === '?.')) {
          if (tokens[i].value === 'new') return true;
          i--;
        }
        return false;
      }

      function classifyWKCode(text) {
        const tokens = lexWKCode(text);
        const ranges = [];
        const braces = [];
        const prev = i => tokens[i - 1];
        const next = i => tokens[i + 1];

        for (let i = 0; i < tokens.length; i++) {
          const token = tokens[i], p = prev(i), n = next(i);

          // Explicitly decorate operators so the WK palette wins over Monaco's
          // language token colors, including the plain <, =, and > operators.
          if (token.type === 'punct' && isWKOperator(token.value)) {
            ranges.push({start:token.start,end:token.end,className:'wk-monaco-operator-token'});
            continue;
          }

          if (token.value === '{') {
            const pv = p?.value;
            const beforeP = prev(i - 1)?.value;
            let kind = 'object';
            if (!p || pv === '}' || pv === ')' || pv === '=>' || pv === ';' ||
                pv === 'else' || pv === 'try' || pv === 'finally' || pv === 'do' ||
                pv === 'catch' || (p?.type === 'id' && beforeP === 'class')) kind = 'block';
            braces.push(kind);
            continue;
          }
          if (token.value === '}') { braces.pop(); continue; }
          if (token.type !== 'id') continue;

          const add = className => ranges.push({start:token.start,end:token.end,className});

          // The JavaScript keyword itself is a keyword, not a function name.
          // In particular, in `this.position_N = function (...)` the word
          // `function` must stay red while actual function names/calls are green.
          if (token.value === 'function') {
            add('wk-monaco-keyword-token');
            continue;
          }

          // Variable declarations should never be treated as classes merely
          // because Monaco's semantic classifier guessed a class/type.
          if (p?.value === 'var' || p?.value === 'let' || p?.value === 'const') {
            add('wk-monaco-variable-token');
            continue;
          }

          // Color actual function parameters, not call-site arguments.
          // Parameters are detected from function declarations and arrow functions.
          let parameterList = false;
          let open = -1;
          for (let j = i - 1; j >= 0; j--) {
            if (tokens[j].value === '(') { open = j; break; }
            if (tokens[j].value === ')' || tokens[j].value === ';' || tokens[j].value === '{' || tokens[j].value === '}') break;
          }
          if (open >= 0) {
            const openerPrev = open > 0 ? tokens[open - 1] : null;
            if (openerPrev?.value === 'function' ||
                (open > 1 && tokens[open - 2]?.value === 'function')) {
              parameterList = true;
            } else {
              let depth = 1;
              let close = open + 1;
              while (close < tokens.length && depth > 0) {
                if (tokens[close].value === '(') depth++;
                else if (tokens[close].value === ')') depth--;
                close++;
              }
              if (depth === 0 && tokens[close]?.value === '=>') parameterList = true;
            }
          }
          if (!parameterList) {
            // Single-parameter arrow: x => ...
            if (n?.value === '=>' && p?.value !== '.' && p?.value !== '?.') {
              parameterList = true;
            }
          }
          if (parameterList &&
              p?.value !== '.' && p?.value !== '?.' &&
              p?.value !== 'class' && p?.value !== 'new' &&
              n?.value !== '(') {
            add('wk-monaco-parameter-token');
          }

          if (p?.value === 'class') { add('wk-monaco-class-token'); continue; }
          if (p?.value === 'new' || isWKNewExpression(tokens, i)) {
            // In `new ns.Class()`, only Class is the constructor; ns remains
            // an ordinary qualifier rather than becoming a class token.
            if ((p?.value === 'new' && n?.value !== '.' && n?.value !== '?.') ||
                (p?.value === '.' || p?.value === '?.') ||
                (isWKNewExpression(tokens, i) && n?.value === '(')) {
              add('wk-monaco-class-token');
              continue;
            }
          }
          if (p?.value === 'extends' || p?.value === 'implements' || p?.value === 'instanceof') {
            add('wk-monaco-class-token');
            continue;
          }

          if (n?.value === '(' && !isWKControlWord(token.value)) {
            add('wk-monaco-function-token');
            continue;
          }

          if (p?.value === '.' || p?.value === '?.') {
            add('wk-monaco-property-token');
            continue;
          }

          if (n?.value === ':' && braces[braces.length - 1] === 'object' && p?.value !== '?') {
            add('wk-monaco-object-key-token');
            continue;
          }

          if (n?.value === '=' && tokens[i + 2]?.value === '(') {
            let depth = 0;
            for (let j = i + 2; j < tokens.length && j < i + 24; j++) {
              if (tokens[j].value === '(') depth++;
              else if (tokens[j].value === ')') {
                depth--;
                if (depth === 0 && tokens[j + 1]?.value === '=>') {
                  add('wk-monaco-function-token');
                  break;
                }
              }
            }
          } else if (n?.value === '=' && tokens[i + 2]?.type === 'id' && tokens[i + 3]?.value === '=>') {
            add('wk-monaco-function-token');
          }
        }
        return ranges;
      }

      function collectWKCodeDecorations(monaco, model) {
        const languageId = model?.getLanguageId?.();
        const source = model.getValue();
        const decorations = [];

        const addClassified = (code, offset = 0) => {
          for (const item of classifyWKCode(code)) {
            const ranges = [];
            addWKRange(
              ranges,
              monaco,
              model,
              item.start + offset,
              item.end + offset,
              item.className
            );
            if (ranges[0]) decorations.push(ranges[0]);
          }
        };

        if (
          languageId === 'javascript' ||
          languageId === 'typescript' ||
          languageId === 'javascriptreact' ||
          languageId === 'typescriptreact'
        ) {
          addClassified(source);
          return decorations;
        }

        // Monaco uses an HTML model for .html files, including their embedded
        // <script> blocks. Run the WK JavaScript classifier over those blocks
        // only, so HTML tags/attributes keep Monaco's normal HTML highlighting.
        if (languageId === 'html') {
          const scriptPattern = /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi;
          let match;
          while ((match = scriptPattern.exec(source))) {
            const code = match[1] || '';
            const offset = match.index + match[0].indexOf(code);
            addClassified(code, offset);
          }
        }

        return decorations;
      }

      const wkEditorDecorations = new WeakMap();
      const wkEditorDisposables = new WeakMap();

      function updateWKEditorDecorations(instance) {
        const model = instance?.getModel?.();
        if (!model) return;
        installWKHighlightStyles();
        const monaco = editor.monaco;
        const ranges = isWKCodeModel(model) ? collectWKCodeDecorations(monaco, model) : [];
        const old = wkEditorDecorations.get(instance) || [];
        wkEditorDecorations.set(instance, instance.deltaDecorations(old, ranges));
      }

      function attachWKEditor(instance) {
        if (!instance || wkEditorDisposables.has(instance)) return;
        const store = [];
        store.push(instance.onDidChangeModel?.(() => {
          const old = wkEditorDisposables.get(instance) || [];
          for (const disposable of old) disposable?.dispose?.();
          wkEditorDisposables.delete(instance);
          attachWKEditor(instance);
        }));
        const model = instance.getModel?.();
        store.push(model?.onDidChangeContent?.(() => updateWKEditorDecorations(instance)));
        wkEditorDisposables.set(instance, store);
        updateWKEditorDecorations(instance);
      }

      function installWKHighlightPass() {
        const monaco = editor.monaco;
        if (!monaco?.editor?.getEditors) return false;
        installWKHighlightStyles();
        for (const instance of monaco.editor.getEditors()) attachWKEditor(instance);
        if (!monaco.editor.__wkCreateDecorationsHook &&
            typeof monaco.editor.onDidCreateEditor === 'function') {
          monaco.editor.__wkCreateDecorationsHook =
            monaco.editor.onDidCreateEditor(instance => attachWKEditor(instance));
        }
        return true;
      }

      if (!installWKHighlightPass()) {
        let attempts = 0;
        const wkHighlightTimer = setInterval(() => {
          attempts++;
          if (installWKHighlightPass() || attempts >= 120) clearInterval(wkHighlightTimer);
        }, 100);
      }

      // ---------------------------------------------------------------------------
      // Sidebar change logging
      // ---------------------------------------------------------------------------

      const sidebarNames = {
        activityExplorer: 'Explorer',
        activitySearch: 'Search',
        activitySourceControl: 'Source Control',
        activityRun: 'Run and Debug',
        activityExtensions: 'Extensions',
        activitySettings: 'Settings',
        activityProfile: 'Profile'
      };

      // --------------------------------------------------------------------------
      // Extension sidebar page
      // --------------------------------------------------------------------------

      factories.watermelonkatana = function () {
        return {
          title: WK_EXTENSION.name,
          icon: WK_EXTENSION.icon,

          render(g) {
            g.viewBody.innerHTML = '';

            const page = framedoc.createElement('div');

            page.className = 'watermelonkatana-page';

            page.style.cssText = `
              height: 100%;
              box-sizing: border-box;
              display: flex;
              align-items: center;
              justify-content: center;
              padding: 48px;
              overflow: auto;
            `;

            page.innerHTML = `
              <style>
                #openWatermelonKatanaEditor {
                  appearance:none;
                  padding:10px 18px;
                  border:1px solid #444;
                  border-radius:0;
                  background:#252525;
                  color:#eee;
                  cursor:pointer;
                  font-size:15px;
                }
                #openWatermelonKatanaEditor:hover {
                  background:#2f2f2f;
                  border-color:#666;
                }
              </style>
              <div style="max-width: 760px; width: 100%; text-align: center;">
                <img src="${WK_HOST_ORIGIN}/images/icon.png" alt="WatermelonKatana" style="display:block; width:220px; height:220px; object-fit:contain; margin:0 auto 28px;">

                <h1 style="margin:0 0 14px; font-size:32px;">WatermelonKatana</h1>

                <p style="margin:0 0 24px; color:#aaa; font-size:16px; line-height:1.6;">
                  ${WK_EXTENSION.description}
                </p>

                <button id="openWatermelonKatanaEditor" type="button">
                  Open WatermelonKatana Editor
                </button>
              </div>
            `;

            g.viewBody.appendChild(page);

            page.querySelector('#openWatermelonKatanaEditor')?.addEventListener('click', () => {
              editor.EditorApp.openBuiltin('watermelonkatanaEditor');
            });
          }
        };
      };

      // --------------------------------------------------------------------------
      // Separate custom editor page
      // This is NOT part of EditorExtensionAPI.
      // --------------------------------------------------------------------------

      // --------------------------------------------------------------------------
      // WatermelonKatana editor page.
      // This is the functional side of the extension. The description page above
      // intentionally stays small; this page owns the signed-in/repository/project
      // workflow while reusing the existing WatermelonKatana project APIs.
      // --------------------------------------------------------------------------

      const WK_EDITOR_STATE = {
        directProjectId: pid || null,
        currentProjectId: pid || null,
        renderToken: 0,
        repo: null,
        auth: null
      };

      const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
        '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
      }[ch]));

      function installWKProjectEditorHostStyles() {
        framedoc.body.classList.add('wk-editor-extension-host');
        if (framedoc.getElementById('wk-project-editor-host-style')) return;
        const style = framedoc.createElement('style');
        style.id = 'wk-project-editor-host-style';
        style.textContent = `
          /* The real /edit page receives these styles from WatermelonKatana's site CSS.
             The Node Editor deliberately has its own CSS, so the project editor needs
             a small scoped copy of the relevant controls instead of importing the
             entire website stylesheet into the workbench. */
          body.wk-editor-extension-host #upload-container {
            box-sizing:border-box !important;
            width:min(520px, calc(100vw - 32px)) !important;
            padding:10px !important;
            top:50% !important;
            left:50% !important;
            transform:translate(-50%, -50%) !important;
            background:#222 !important;
            color:#e0e0e0 !important;
            border:2px solid #de6c83 !important;
            border-radius:10px !important;
            box-shadow:0 14px 40px rgba(0,0,0,.55) !important;
            z-index:2147483000 !important;
            overflow:visible !important;
          }
          body.wk-editor-extension-host #upload-container input[type="text"],
          body.wk-editor-extension-host #upload-container input[type="file"] {
            box-sizing:border-box !important;
            width:100% !important;
            margin:0 0 8px 0 !important;
            padding:9px 10px !important;
            border:2px solid #de6c83 !important;
            border-radius:5px !important;
            background:#272727 !important;
            background-image:none !important;
            color:#e0e0e0 !important;
            font:14px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif !important;
          }
          body.wk-editor-extension-host #upload-container button {
            width:auto !important;
            min-width:0 !important;
            height:auto !important;
            display:inline-flex !important;
            align-items:center !important;
            justify-content:center !important;
            margin:4px 6px 0 0 !important;
            padding:8px 16px !important;
            border:1px solid #444 !important;
            border-radius:0 !important;
            background-color:#272727 !important;
            background-image:none !important;
            background-blend-mode:normal !important;
            color:#e0e0e0 !important;
            font:700 14px Tahoma,sans-serif !important;
            cursor:pointer !important;
          }
          body.wk-editor-extension-host #upload-container button:hover {
            background-color:#303030 !important;
            border-color:#555 !important;
          }
          body.wk-editor-extension-host #upload-preview {
            display:block !important;
            max-width:100% !important;
            max-height:55vh !important;
            margin:0 auto 8px !important;
            object-fit:contain !important;
          }

          body.wk-editor-extension-host .fg-emoji-container {
            box-sizing:border-box !important;
            background:#222 !important;
            color:#eee !important;
            border:1px solid #555 !important;
            box-shadow:0 14px 40px rgba(0,0,0,.6) !important;
            z-index:2147483000 !important;
          }
          body.wk-editor-extension-host .fg-emoji-picker-category-title {
            color:#ddd !important;
            border-bottom-color:#444 !important;
          }
          body.wk-editor-extension-host .fg-emoji-nav {
            background:#3a3a3a !important;
          }
          /* EmojiPicker.js uses orange for its external move/close controls.
             Keep those controls visually consistent with WatermelonKatana. */
          body.wk-editor-extension-host .fg-picker-special-buttons a {
            background-color:#de6c83 !important;
          }
          body.wk-editor-extension-host .fg-emoji-nav ul {
            border-bottom-color:#444 !important;
          }
          body.wk-editor-extension-host .fg-emoji-nav li a:hover,
          body.wk-editor-extension-host .fg-emoji-nav li.active a,
          body.wk-editor-extension-host .fg-emoji-nav li.emoji-picker-nav-active a {
            background:#555 !important;
          }
          body.wk-editor-extension-host .fg-emoji-list li a {
            background:#2d2d2d !important;
            color:#eee !important;
          }
          body.wk-editor-extension-host .fg-emoji-list li a:hover {
            background:#404040 !important;
          }
          body.wk-editor-extension-host .fg-emoji-picker-search input {
            width:calc(100% - 30px) !important;
            box-sizing:border-box !important;
            margin:0 !important;
            border:0 !important;
            border-radius:0 !important;
            background:#272727 !important;
            background-image:none !important;
            color:#eee !important;
          }

          .wk-description-layout { display:grid; grid-template-columns:minmax(0,1fr); gap:14px; align-items:start; }
          .wk-description-pane { min-width:0; }
          .wk-description-pane-title { color:#aaa; font-size:11px; text-transform:uppercase; letter-spacing:.08em; margin:0 0 7px; }
          .wk-description-edit { display:flex; flex-direction:column; min-width:0; }
          .wk-description-edit textarea.mk-textbox { margin:0 !important; min-height:240px !important; resize:vertical !important; }
          .wk-markdown-toolbar { display:flex !important; flex-wrap:wrap !important; align-items:center !important; gap:6px !important; margin-top:8px !important; }
          .wk-markdown-toolbar > button {
            flex:0 0 auto !important;
            width:auto !important;
            min-width:0 !important;
            height:auto !important;
            display:inline-flex !important;
            align-items:center !important;
            justify-content:center !important;
            margin:0 !important;
            padding:8px 12px !important;
            border:1px solid #444 !important;
            border-radius:6px !important;
            background-color:#272727 !important;
            background-image:none !important;
            background-blend-mode:normal !important;
            color:#e0e0e0 !important;
            cursor:pointer !important;
            font:700 14px Tahoma,sans-serif !important;
          }
          .wk-markdown-toolbar > button:hover { background-color:#303030 !important; border-color:#555 !important; }
          .wk-markdown-toolbar > button svg { width:18px !important; height:18px !important; display:block !important; }
          .wk-description-preview {
            min-height:240px;
            max-height:420px;
            overflow:auto;
            box-sizing:border-box;
            padding:12px;
            border:2px solid #444;
            border-radius:6px;
            background:#151515;
            color:#e0e0e0;
            font:14px/1.5 Tahoma,sans-serif;
          }
          .wk-description-preview:empty::before { content:'Nothing to preview yet.'; color:#777; }
          .wk-description-preview a { color:#ff9c9c; text-decoration:none; }
          .wk-description-preview a:hover { color:#39ff14; }
          .wk-description-preview img { max-width:100%; height:auto; }
          .wk-description-preview h1,.wk-description-preview h2,.wk-description-preview h3 { color:#fff; }
          .wk-description-preview p { margin:0 0 10px; }
          .wk-description-preview p:last-child { margin-bottom:0; }
          @media (max-width:800px) {
            .wk-description-preview { max-height:none; }
          }
        `;
        framedoc.head.appendChild(style);
      }

      function renderWKDescriptionPreview(preview, value) {
        const text = String(value ?? '');
        try {
          if (typeof convertMarkdown === 'function') {
            preview.innerHTML = convertMarkdown(text);
            return;
          }
        } catch (_) {}
        preview.innerHTML = escapeHTML(text).replace(/\n/g, '<br>');
      }

      function normalizeWKRepository(value) {
        try {
          const url = new URL(String(value || '').trim());
          if (!/^https?:$/i.test(url.protocol)) return '';
          if (!/^(www\.)?github\.com$/i.test(url.hostname)) return '';
          const parts = url.pathname.split('/').filter(Boolean);
          if (parts.length !== 2 || parts.some(part => !/^[A-Za-z0-9_.-]+$/.test(part))) return '';
          return `https://github.com/${parts[0]}/${parts[1]}`;
        } catch (_) {
          return '';
        }
      }

      function deploymentFromPreviewLabel(deployment) {
        if (!deployment?.commit) return 'No deployment configured.';
        const commit = escapeHTML(String(deployment.commit).slice(0, 12));
        const branch = escapeHTML(String(deployment.branch || ''));
        const thirdParty = deployment.thirdParty === true || deployment.mode === 'third-party';
        const mode = thirdParty
          ? 'Third Party'
          : 'Editor';
        const target = thirdParty
          ? String(deployment.externalUrl || '')
          : String(deployment.path || '');
        return `<strong>${mode}</strong> · ${escapeHTML(branch)} @ <code>${commit}</code><br><span style="color:#aaa;">${escapeHTML(target || 'No target URL')}</span>`;
      }

      function workspaceInfo() {
        try {
          return editor.EditorApp?.getWorkspaceInfo?.() || {};
        } catch (_) {
          return {};
        }
      }

      function workspaceRepository() {
        const info = workspaceInfo();
        const remote = info.gitRemote;
        if (remote?.provider !== 'github' || !remote.owner || !remote.repo) return null;
        return {
          owner: String(remote.owner),
          repo: String(remote.repo),
          branch: String(remote.branch || 'main'),
          url: normalizeWKRepository(`https://github.com/${remote.owner}/${remote.repo}`),
          name: String(remote.repo)
        };
      }

      function resolveWKThumbnailUrl(value) {
        const fallback = new URL('/images/blank_project.png', WK_HOST_ORIGIN).href;
        const raw = String(value || '').trim();
        if (!raw) return fallback;
        try {
          const url = new URL(raw, WK_HOST_ORIGIN);
          if (!['http:', 'https:', 'data:', 'blob:'].includes(url.protocol)) return fallback;
          return url.href;
        } catch (_) {
          return fallback;
        }
      }

      const WK_IMAGE_FILE_PATTERN = /\.(?:avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i;

      function getWKDraggedWorkspacePaths(dataTransfer) {
        if (!dataTransfer) return [];
        let raw = '';
        try { raw = dataTransfer.getData('application/x-editor-workspace-files'); } catch (_) {}
        if (!raw || raw.length > 262144) return [];
        try {
          const paths = JSON.parse(raw);
          if (!Array.isArray(paths) || !paths.length || paths.length > 500) return [];
          return paths.filter(value => typeof value === 'string' && value.trim()).map(value => value.trim());
        } catch (_) {
          return [];
        }
      }

      function resolveWKGitHubAssetUrl(path, repo) {
        const normalizedPath = String(path || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
        const segments = normalizedPath.split('/');
        if (!normalizedPath || segments.some(segment => !segment || segment === '.' || segment === '..')) {
          throw new Error('The dropped workspace path is not a valid repository-relative path.');
        }
        if (!WK_IMAGE_FILE_PATTERN.test(segments[segments.length - 1])) {
          throw new Error('Drop an image file from the Explorer to use it as the thumbnail.');
        }
        if (!repo?.owner || !repo?.repo || !repo?.branch) {
          throw new Error('The attached GitHub repository or branch could not be identified.');
        }
        const owner = encodeURIComponent(String(repo.owner));
        const repository = encodeURIComponent(String(repo.repo));
        const branch = encodeURIComponent(String(repo.branch));
        const assetPath = segments.map(segment => encodeURIComponent(segment)).join('/');
        return 'https://raw.githubusercontent.com/' + owner + '/' + repository + '/refs/heads/' + branch + '/' + assetPath;
      }

      function installWKMediaUploadPreviewFix() {
        if (editor.__wkMediaUploadPreviewFixInstalled) return;
        const originalSetPreviewLink = editor.setPreviewLink;
        if (typeof originalSetPreviewLink !== 'function') {
          throw new Error('WatermelonKatana media preview handler is unavailable.');
        }
        editor.setPreviewLink = function(...args) {
          const result = originalSetPreviewLink.apply(this, args);
          const link = framedoc.getElementById('link-insert');
          const preview = framedoc.getElementById('upload-preview');
          if (link && preview && link.value.trim()) {
            preview.src = resolveWKThumbnailUrl(link.value);
          }
          return result;
        };
        editor.__wkMediaUploadPreviewFixInstalled = true;
      }

      async function ensureWKProjectEditorTools() {
        if (editor.__wkProjectEditorToolsPromise) return editor.__wkProjectEditorToolsPromise;
        editor.__wkProjectEditorToolsPromise = (async () => {
          // Reuse the existing WatermelonKatana editing tools inside this iframe.
          // mediaupload.js is now DOM-safe and builds its UI with appendChild, so it
          // no longer rebuilds the Node Editor workbench while loading.
          const sources = [
            new URL('/scripts/markdown.js', WK_HOST_ORIGIN).href,
            new URL('/scripts/EmojiPicker.js', WK_HOST_ORIGIN).href,
            new URL('/scripts/markdowntextbox.js', WK_HOST_ORIGIN).href,
            new URL('/scripts/mediaupload.js', WK_HOST_ORIGIN).href
          ];
          for (const src of sources) {
            const exists = Array.from(framedoc.scripts).find(script => script.dataset?.wkProjectTool === src);
            if (exists) continue;
            await new Promise((resolve, reject) => {
              const script = framedoc.createElement('script');
              script.src = src;
              script.async = false;
              script.dataset.wkProjectTool = src;
              script.onload = resolve;
              script.onerror = () => reject(new Error(`Failed to load ${src}`));
              framedoc.head.appendChild(script);
            });
          }
          if (typeof editor.getFileUpload !== 'function') {
            throw new Error('WatermelonKatana media uploader is unavailable.');
          }
          installWKMediaUploadPreviewFix();
        })();
        try {
          await editor.__wkProjectEditorToolsPromise;
        } catch (e) {
          editor.__wkProjectEditorToolsPromise = null;
          throw e;
        }
      }

      function wkEditorShell(page, title, subtitle = '') {
        page.className = 'watermelonkatana-editor-page';
        page.style.cssText = `
          height:100%;
          width:100%;
          box-sizing:border-box;
          overflow:auto;
          padding:32px;
          background:#111;
          color:#eee;
          font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
        `;
        page.innerHTML = `
          <style>
            .wk-editor-wrap { width:100%; max-width:980px; min-width:0; margin:0 auto; box-sizing:border-box; }
            .wk-editor-heading { display:flex; align-items:flex-start; justify-content:space-between; gap:24px; margin-bottom:26px; }
            .wk-editor-heading h1 { margin:0 0 7px; font-size:25px; font-weight:600; letter-spacing:.1px; }
            .wk-editor-heading p { margin:0; color:#aaa; line-height:1.5; }
            .wk-editor-card { width:100%; max-width:100%; min-width:0; background:#1e1e1e; border:1px solid #333; border-radius:10px; padding:22px; box-sizing:border-box; container-type:inline-size; container-name:wk-editor-card; }
            .wk-editor-card > form { width:100%; max-width:100%; min-width:0; box-sizing:border-box; }
            .wk-editor-form-row, .wk-editor-form-row > * { min-width:0; max-width:100%; box-sizing:border-box; }
            .wk-field, .wk-description-layout, .wk-description-pane { min-width:0; max-width:100%; box-sizing:border-box; }
            .wk-editor-card + .wk-editor-card { margin-top:16px; }
            .wk-editor-actions { display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
            .wk-editor-button { appearance:none; border:1px solid #444; background:#252525; color:#eee; border-radius:0; padding:8px 13px; font-size:14px; cursor:pointer; }
            .wk-editor-button:hover { background:#303030 !important; border-color:#666 !important; color:#fff; }
            .wk-editor-button.primary { background:#252525; border-color:#555; color:#eee; }
            .wk-editor-button.primary:hover { background:#303030 !important; border-color:#666 !important; }
            .wk-editor-button.subtle { background:transparent; }
            .wk-editor-button:disabled { opacity:.55; cursor:default; }
            .wk-editor-empty { color:#aaa; padding:12px 0 2px; line-height:1.55; }
            .wk-editor-status { min-height:20px; margin-top:12px; color:#aaa; font-size:13px; }
            .wk-editor-error { color:#ff8f8f; }
            .wk-editor-success { color:#72e0af; }
            .wk-editor-repo { display:inline-flex; align-items:center; gap:8px; background:#181818; border:1px solid #333; border-radius:6px; padding:7px 10px; color:#ddd; font-size:13px; }
            .wk-editor-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(250px,1fr)); gap:14px; }
            .wk-project-row { display:grid; grid-template-columns:74px minmax(0,1fr) auto; gap:14px; align-items:center; padding:12px 0; border-top:1px solid #2b2b2b; }
            .wk-project-row:first-child { border-top:0; padding-top:0; }
            .wk-project-thumb { width:74px; height:54px; border-radius:6px; object-fit:cover; background:#151515; border:1px solid #333; }
            .wk-project-title { font-size:15px; font-weight:600; margin-bottom:4px; }
            .wk-project-desc { color:#999; font-size:13px; line-height:1.4; }
            .wk-field { display:flex; flex-direction:column; gap:7px; }
            .wk-field + .wk-field { margin-top:15px; }
            .wk-field label { color:#ddd; font-size:13px; }
            .wk-field input[type="text"], .wk-field textarea { width:100%; box-sizing:border-box; border:1px solid #444; background:#151515; color:#eee; border-radius:6px; padding:9px 10px; font:inherit; outline:none; }
            .wk-field input[type="text"]:focus, .wk-field textarea:focus { border-color:#4a86bd; box-shadow:0 0 0 2px #2563a633; }
            .wk-field textarea { min-height:220px; resize:vertical; line-height:1.5; }
            .wk-editor-form-row { display:grid; grid-template-columns:minmax(0,1fr) minmax(230px,320px); gap:18px; }
            .wk-thumbnail-box { display:flex; align-items:center; gap:12px; }
            .wk-thumbnail-button { appearance:none; border:1px solid #444; background:#181818; color:#ddd; border-radius:0; padding:9px; cursor:pointer; text-align:left; }
            .wk-thumbnail-button:hover { border-color:#666; background:#202020; }
            .wk-thumbnail-button.is-file-drop-target { outline:2px dashed #3cdfa9; outline-offset:4px; background:#17352b; }
            .wk-thumbnail-button img { display:block; width:130px; height:90px; object-fit:contain; background:#111; border:1px solid #333; border-radius:5px; }
            .wk-readonly { color:#aaa; font-size:13px; line-height:1.5; }
            .wk-checks { display:flex; gap:18px; flex-wrap:wrap; margin-top:16px; }
            .wk-check { display:inline-flex; gap:8px; align-items:center; color:#ddd; font-size:13px; }
            .wk-form-actions { display:flex; justify-content:space-between; gap:12px; align-items:center; margin-top:20px; padding-top:18px; border-top:1px solid #2b2b2b; }
            .wk-field textarea.mk-textbox { min-height:220px; }
            /* The embedded editor has less usable width than the browser window
               suggests because of the Node Editor chrome/sidebar. Stack the WK form
               before the workbench becomes cramped. */
            /* The project form lives inside the Node Editor center pane, so its
               usable width can be much smaller than the browser viewport. Respond to
               the card's real width rather than the outer iframe viewport. */
            @container wk-editor-card (max-width:760px) {
              .wk-editor-form-row { grid-template-columns:1fr; }
            }
            @media (max-width:1200px) {
              .wk-editor-heading { flex-direction:column; }
              .wk-editor-grid { grid-template-columns:1fr; }
              .wk-project-row { grid-template-columns:58px minmax(0,1fr); }
              .wk-project-row .wk-editor-button { grid-column:2; justify-self:start; }
              .wk-project-thumb { width:58px; height:44px; }
            }
            @media (max-width:560px) {
              .watermelonkatana-editor-page { padding:16px !important; }
              .wk-editor-card { padding:16px; }
              .wk-project-row { grid-template-columns:1fr; }
              .wk-project-row .wk-editor-button { grid-column:1; }
              .wk-project-thumb { width:74px; height:54px; }
              .wk-form-actions { flex-direction:column; align-items:stretch; }
            }
          </style>
          <div class="wk-editor-wrap"></div>
        `;
        const wrap = page.querySelector('.wk-editor-wrap');
        const heading = framedoc.createElement('div');
        heading.className = 'wk-editor-heading';
        heading.innerHTML = `<div><h1>${escapeHTML(title)}</h1>${subtitle ? `<p>${escapeHTML(subtitle)}</p>` : ''}</div>`;
        wrap.appendChild(heading);
        return wrap;
      }

      function appendRepoBadge(container, repo) {
        if (!repo) return;
        const badge = framedoc.createElement('div');
        badge.className = 'wk-editor-repo';
        badge.innerHTML = `<span style="opacity:.7">GitHub</span><strong>${escapeHTML(repo.owner)}/${escapeHTML(repo.repo)}</strong>`;
        container.appendChild(badge);
      }

      function renderSimpleMessage(page, title, message, buttonText, onClick) {
        const wrap = wkEditorShell(page, title, message);
        const card = framedoc.createElement('div');
        card.className = 'wk-editor-card';
        card.style.maxWidth = '700px';
        card.innerHTML = `<div class="wk-editor-empty">${message}</div>`;
        if (buttonText && onClick) {
          const actions = framedoc.createElement('div');
          actions.className = 'wk-editor-actions';
          actions.style.marginTop = '18px';
          const button = framedoc.createElement('button');
          button.type = 'button';
          button.className = 'wk-editor-button primary';
          button.textContent = buttonText;
          button.addEventListener('click', onClick);
          actions.appendChild(button);
          card.appendChild(actions);
        }
        wrap.appendChild(card);
      }

      async function getWKAuth() {
        try {
          return await EditorHost.getAuth();
        } catch (_) {
          return null;
        }
      }

      async function loadWKProjects(repo, username) {
        const params = new URLSearchParams({
          poster: username,
          sort: 'latest',
          showHidden: '1'
        });
        const response = await wkHostFetch('/api/project/list?' + params.toString(), {cache:'no-store'});
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error || data?.message || `Unable to load projects (${response.status}).`);
        const projects = Array.isArray(data?.projects) ? data.projects : [];
        return projects.filter(project => {
          if (!project?.editorProject) return false;
          return normalizeWKRepository(project.editorRepository || project.link) === repo.url;
        });
      }

      async function loadWKRevisionOptions(repo, branchValue = '', commitValue = 'latest') {
        const github = editor.GitHubService;
        if (!github?.listBranches || !github?.listCommits) throw new Error('GitHub support is unavailable.');
        let branches = [];
        try { branches = await github.listBranches(repo.owner, repo.repo); } catch (_) {}
        const branch = String(branchValue || repo.branch || branches[0] || 'main');
        if (!branches.includes(branch)) branches.unshift(branch);
        let commits = [];
        try { commits = await github.listCommits(repo.owner, repo.repo, branch, 30); } catch (_) {}
        const commit = String(commitValue || 'latest').trim() || 'latest';
        return {branches, commits, branch, commit};
      }

      async function renderSelectPublishOrEdit(g, page, auth, repo) {
        const token = ++WK_EDITOR_STATE.renderToken;
        const wrap = wkEditorShell(page, 'WatermelonKatana', 'Publish this repository or edit a project already attached to it.');
        const top = framedoc.createElement('div');
        top.className = 'wk-editor-card';
        appendRepoBadge(top, repo);
        top.insertAdjacentHTML('beforeend', `
          <div style="margin-top:15px;font-size:19px;font-weight:600;">Publish current repository</div>
          <div class="wk-editor-empty">Publish <strong>${escapeHTML(repo.name)}</strong> with its repository name as the project title.</div>
          <div class="wk-field" style="margin-top:14px;">
            <label>Branch</label>
            <select data-publish-branch></select>
          </div>
          <div class="wk-field">
            <label>Commit</label>
            <select data-publish-commit></select>
            <div class="wk-readonly">Latest tracks the newest commit on the selected branch.</div>
          </div>
          <div class="wk-field">
            <label class="wk-check"><input type="checkbox" data-publish-use-peer> Use peer server</label>
          </div>
        `);
        const publishActions = framedoc.createElement('div');
        publishActions.className = 'wk-editor-actions';
        publishActions.style.marginTop = '16px';
        const publishButton = framedoc.createElement('button');
        publishButton.type = 'button';
        publishButton.className = 'wk-editor-button primary';
        publishButton.textContent = 'Publish repository';
        publishActions.appendChild(publishButton);
        top.appendChild(publishActions);
        const publishStatus = framedoc.createElement('div');
        publishStatus.className = 'wk-editor-status';
        top.appendChild(publishStatus);
        wrap.appendChild(top);

        const publishBranch = top.querySelector('[data-publish-branch]');
        const publishCommit = top.querySelector('[data-publish-commit]');
        const publishUsePeer = top.querySelector('[data-publish-use-peer]');
        const publishOptions = await loadWKRevisionOptions(repo);
        publishBranch.innerHTML = publishOptions.branches.map(branch => `<option value="${escapeHTML(branch)}">${escapeHTML(branch)}</option>`).join('');
        publishBranch.value = publishOptions.branch;
        publishCommit.innerHTML =
          '<option value="latest">Latest</option>' +
          publishOptions.commits.map(commit => `<option value="${escapeHTML(commit.sha)}">${escapeHTML(commit.message || commit.sha.slice(0, 12))}</option>`).join('');
        publishCommit.value = publishOptions.commit;
        if (publishCommit.value !== publishOptions.commit) publishCommit.value = 'latest';
        publishBranch.addEventListener('change', async () => {
          try {
            const next = await loadWKRevisionOptions(repo, publishBranch.value, 'latest');
            publishBranch.innerHTML = next.branches.map(branch => `<option value="${escapeHTML(branch)}">${escapeHTML(branch)}</option>`).join('');
            publishBranch.value = next.branch;
            publishCommit.innerHTML =
              '<option value="latest">Latest</option>' +
              next.commits.map(commit => `<option value="${escapeHTML(commit.sha)}">${escapeHTML(commit.message || commit.sha.slice(0, 12))}</option>`).join('');
            publishCommit.value = 'latest';
          } catch (e) {
            publishStatus.textContent = e?.message || String(e);
          }
        });

        const projectsCard = framedoc.createElement('div');
        projectsCard.className = 'wk-editor-card';
        projectsCard.innerHTML = `<div style="font-size:19px;font-weight:600;">Projects attached to this repository</div><div class="wk-editor-status" data-project-status>Loading projects…</div><div data-project-list></div>`;
        wrap.appendChild(projectsCard);
        const list = projectsCard.querySelector('[data-project-list]');
        const projectStatus = projectsCard.querySelector('[data-project-status]');

        publishButton.addEventListener('click', async () => {
          if (publishButton.disabled) return;
          if (!publishBranch.value) {
            publishStatus.className = 'wk-editor-status wk-editor-error';
            publishStatus.textContent = 'Choose a GitHub branch.';
            return;
          }
          if (!publishCommit.value) {
            publishStatus.className = 'wk-editor-status wk-editor-error';
            publishStatus.textContent = 'Choose a commit on the selected branch before publishing.';
            return;
          }
          publishButton.disabled = true;
          publishStatus.className = 'wk-editor-status';
          publishStatus.textContent = 'Publishing repository…';
          try {
            const response = await wkHostFetch('/api/project/publish', {
              method: 'POST',
              headers: {'Content-Type':'application/json'},
              body: JSON.stringify({
                title: repo.name,
                link: repo.url,
                content: '',
                thumbnail: '',
                tags: [],
                mature: false,
                hidden: false,
                privateRecipients: [],
                editorProject: true,
                editorRepository: repo.url,
                editorDeployment: {
                  thirdParty: false,
                  externalUrl: '',
                  branch: publishBranch.value,
                  commit: publishCommit.value || 'latest',
                  path: '/',
                  usePeerServer: publishUsePeer.checked
                }
              })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data?.error ? `${data.message || 'Project not successfully published'}. ${data.error}` : (data?.message || `Project publish failed (${response.status}).`));
            WK_EDITOR_STATE.currentProjectId = String(data.id || '');
            publishStatus.className = 'wk-editor-status wk-editor-success';
            publishStatus.textContent = 'Published. Opening project editor…';
            await renderEditMode(g, page, WK_EDITOR_STATE.currentProjectId, repo);
          } catch (e) {
            publishButton.disabled = false;
            publishStatus.className = 'wk-editor-status wk-editor-error';
            publishStatus.textContent = e?.message || String(e);
          }
        });

        try {
          const projects = await loadWKProjects(repo, auth.user.username);
          if (token !== WK_EDITOR_STATE.renderToken) return;
          projectStatus.remove();
          if (!projects.length) {
            list.innerHTML = '<div class="wk-editor-empty">No WatermelonKatana projects are currently attached to this repository.</div>';
            return;
          }
          for (const project of projects) {
            const row = framedoc.createElement('div');
            row.className = 'wk-project-row';
            const thumbnail = resolveWKThumbnailUrl(project.thumbnail);
            const desc = String(project.content || '').replace(/\s+/g,' ').trim();
            row.innerHTML = `
              <img class="wk-project-thumb" src="${escapeHTML(thumbnail)}" alt="">
              <div><div class="wk-project-title">${escapeHTML(project.title || 'Untitled project')}</div><div class="wk-project-desc">${escapeHTML(desc ? (desc.length > 140 ? desc.slice(0,137) + '…' : desc) : 'No description')}</div></div>
            `;
            const thumbnailImage = row.querySelector('.wk-project-thumb');
            thumbnailImage.addEventListener('error', () => {
              thumbnailImage.onerror = null;
              thumbnailImage.src = resolveWKThumbnailUrl('');
            }, {once:true});
            const action = framedoc.createElement('button');
            action.type = 'button';
            action.className = 'wk-editor-button';
            action.textContent = 'Edit';
            action.addEventListener('click', () => {
              WK_EDITOR_STATE.currentProjectId = String(project.id);
              renderEditMode(g, page, WK_EDITOR_STATE.currentProjectId, repo).catch(err => editor.EditorApp?.logError?.(err));
            });
            row.appendChild(action);
            list.appendChild(row);
          }
        } catch (e) {
          projectStatus.className = 'wk-editor-status wk-editor-error';
          projectStatus.textContent = e?.message || String(e);
        }
      }

      async function renderEditMode(g, page, projectId, repo) {
        const token = ++WK_EDITOR_STATE.renderToken;
        // Render the shell immediately so tool-loading/API failures are visible
        // instead of leaving a blank builtin page.
        const wrap = wkEditorShell(page, 'Edit WatermelonKatana project', 'Edit the project metadata without leaving the editor.');
        const card = framedoc.createElement('div');
        card.className = 'wk-editor-card';
        card.innerHTML = `
          <div class="wk-editor-status" data-load-status>Loading project…</div>
          <form data-wk-project-form style="display:none;">
            <div class="wk-editor-form-row">
              <div>
                <div class="wk-field"><label for="wk-project-name">Name</label><input id="wk-project-name" type="text" required></div>
                <div class="wk-field wk-description-field">
                  <label for="wk-project-description">Description</label>
                  <div class="wk-description-layout">
                    <div class="wk-description-pane wk-description-edit">
                      <div class="wk-description-pane-title">Edit</div>
                      <textarea id="wk-project-description"></textarea>
                      <div class="wk-markdown-toolbar" data-description-toolbar></div>
                    </div>
                    <div class="wk-description-pane">
                      <div class="wk-description-pane-title">Preview</div>
                      <div class="wk-description-preview" data-description-preview></div>
                <div class="wk-field" style="margin-top:20px;">
                  <label>Optimal View Size</label>
                  <label class="wk-check"><input type="checkbox" id="wk-optimal-view-use"> Use custom view size</label>
                  <div id="wk-optimal-view-options" style="display:none; margin-top:10px; padding:12px; border:1px solid #444;">
                    <div style="display:flex; gap:10px; flex-wrap:wrap;">
                      <label>Width<br><input id="wk-optimal-view-width" type="number" min="1" max="10000" step="1"></label>
                      <label>Height<br><input id="wk-optimal-view-height" type="number" min="1" max="10000" step="1"></label>
                    </div>
                    <label style="display:block; margin-top:10px;">Scaling
                      <select id="wk-optimal-view-mode">
                        <option value="ratio">Scale to fit ratio</option>
                        <option value="fixed">Fixed pixel size</option>
                      </select>
                    </label>
                  </div>
                </div>
                    </div>
                  </div>
                </div>
              </div>
              <div>
                <div class="wk-field"><label>Thumbnail</label>
                  <div class="wk-thumbnail-box">
                    <button type="button" class="wk-thumbnail-button" data-upload-thumbnail><img data-thumbnail-preview src="${WK_HOST_ORIGIN}/images/blank_project.png" alt="Project thumbnail"></button>
                  </div>
                  <div class="wk-readonly">Click to upload or insert an image URL, or drop an image from the Explorer to use its GitHub asset URL.</div>
                </div>
                <div class="wk-field"><label for="wk-project-tags">Tags</label><input id="wk-project-tags" type="text" placeholder="comma, separated, tags"></div>
                <div class="wk-checks">
                  <label class="wk-check"><input type="checkbox" id="wk-project-mature"> Mature</label>
                  <label class="wk-check"><input type="checkbox" id="wk-project-hidden"> Hidden</label>
                  <div data-mature-lock-notice hidden style="font-size:12px;opacity:.7;">Mature status is locked by an administrator.</div>
                  <div data-visibility-lock-notice hidden style="font-size:12px;opacity:.7;">Visibility is locked by an administrator.</div>
                </div>
                <div class="wk-field" style="margin-top:20px;"><label>GitHub repository</label><div class="wk-readonly" data-repository></div></div>
                <div class="wk-field" style="margin-top:20px;">
                  <label>Deployment</label>
                  <div class="wk-field"><label>Mode</label><select data-deployment-mode><option value="editor">Editor</option><option value="third-party">Third Party</option></select></div>
                  <div data-deployment-editor-fields>
                    <div class="wk-field"><label>Branch</label><select data-deployment-branch></select></div>
                    <div class="wk-field"><label>Commit</label><select data-deployment-commit></select></div>
                    <div class="wk-field"><label>Deployment Path</label><input data-deployment-path type="text" placeholder="/"></div>
                    <label class="wk-check"><input type="checkbox" data-deployment-use-peer> Use peer server</label>
                  </div>
                  <div data-deployment-third-party-fields style="display:none;">
                    <div class="wk-field"><label>External URL</label><input data-deployment-external-url type="url" placeholder="https://example.com/"></div>
                  </div>
                  <div class="wk-readonly" data-deployment-summary>No deployment configured.</div>
                  <div class="wk-editor-actions" style="margin-top:10px;">
                    <button type="button" class="wk-editor-button" data-set-deployment-preview>Use Current Deployment Preview</button>
                  </div>
                  <div class="wk-readonly" style="margin-top:7px;">Uses the deployment selection from Run &amp; Debug. Save changes to publish it.</div>
                </div>

              </div>
            </div>
            <div class="wk-form-actions">
              <div class="wk-editor-actions"><button type="button" class="wk-editor-button subtle" data-reload-project>Discard changes</button></div>
              <div class="wk-editor-actions"><span class="wk-editor-status" data-save-status></span><button type="submit" class="wk-editor-button primary" data-save-project>Save changes</button></div>
            </div>
          </form>
        `;
        wrap.appendChild(card);

        const status = card.querySelector('[data-load-status]');
        const form = card.querySelector('[data-wk-project-form]');
        const nameInput = card.querySelector('#wk-project-name');
        const descInput = card.querySelector('#wk-project-description');
        const descriptionToolbar = card.querySelector('[data-description-toolbar]');
        const descriptionPreview = card.querySelector('[data-description-preview]');
        const tagsInput = card.querySelector('#wk-project-tags');
        const matureInput = card.querySelector('#wk-project-mature');
        const hiddenInput = card.querySelector('#wk-project-hidden');
        const matureLockNotice = card.querySelector('[data-mature-lock-notice]');
        const visibilityLockNotice = card.querySelector('[data-visibility-lock-notice]');
        const thumbPreview = card.querySelector('[data-thumbnail-preview]');
        const repoEl = card.querySelector('[data-repository]');
        const optimalUseInput = card.querySelector('#wk-optimal-view-use');
        const optimalOptions = card.querySelector('#wk-optimal-view-options');
        const optimalWidthInput = card.querySelector('#wk-optimal-view-width');
        const optimalHeightInput = card.querySelector('#wk-optimal-view-height');
        const optimalModeInput = card.querySelector('#wk-optimal-view-mode');
        const saveStatus = card.querySelector('[data-save-status]');
        const saveButton = card.querySelector('[data-save-project]');
        const uploadButton = card.querySelector('[data-upload-thumbnail]');
        const reloadButton = card.querySelector('[data-reload-project]');
        const deploymentSummary = card.querySelector('[data-deployment-summary]');
        const deploymentModeInput = card.querySelector('[data-deployment-mode]');
        const deploymentEditorFields = card.querySelector('[data-deployment-editor-fields]');
        const deploymentThirdPartyFields = card.querySelector('[data-deployment-third-party-fields]');
        const deploymentBranchInput = card.querySelector('[data-deployment-branch]');
        const deploymentCommitInput = card.querySelector('[data-deployment-commit]');
        const deploymentPathInput = card.querySelector('[data-deployment-path]');
        const deploymentUsePeerInput = card.querySelector('[data-deployment-use-peer]');
        const deploymentExternalUrlInput = card.querySelector('[data-deployment-external-url]');
        const setDeploymentPreviewButton = card.querySelector('[data-set-deployment-preview]');
        let thumbValue = '';
        let loadedProject = null;
        function syncDeploymentMode() {
          const thirdParty = deploymentModeInput.value === 'third-party';
          deploymentEditorFields.style.display = thirdParty ? 'none' : '';
          deploymentThirdPartyFields.style.display = thirdParty ? '' : 'none';
        }
        deploymentModeInput.addEventListener('change', syncDeploymentMode);
        function updateOptimalViewVisibility() {
          optimalOptions.style.display = optimalUseInput.checked ? '' : 'none';
        }
        optimalUseInput.addEventListener('change', updateOptimalViewVisibility);

        descInput.addEventListener('input', () => {
          renderWKDescriptionPreview(descriptionPreview, descInput.value);
        });

        function setThumbnail(url) {
          thumbValue = String(url || '');
          thumbPreview.onerror = () => {
            thumbPreview.onerror = null;
            thumbPreview.src = resolveWKThumbnailUrl('');
          };
          thumbPreview.src = resolveWKThumbnailUrl(thumbValue);
        }

        async function loadProject() {
          saveStatus.textContent = '';
          status.className = 'wk-editor-status';
          status.textContent = 'Loading project…';
          form.style.display = 'none';
          try {
            const response = await wkHostFetch('/api/project/data/' + encodeURIComponent(projectId), {cache:'no-store'});
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data?.error || data?.message || `Unable to load project (${response.status}).`);
            if (!data.editorProject) throw new Error('This project is not a Node Editor project.');
            loadedProject = data;
            const authResponse = await wkHostFetch('/api/auth/check', {cache:'no-store'});
            const authData = await authResponse.json().catch(() => ({}));
            const canOverrideContentLocks = !!(
              authResponse.ok &&
              authData.auth &&
              ['Admin', 'Uni Lover'].includes(authData.user?.role)
            );
            nameInput.value = data.title || '';
            descInput.value = data.content || '';
            tagsInput.value = Array.isArray(data.tags) ? data.tags.join(', ') : '';
            matureInput.checked = !!data.mature;
            hiddenInput.checked = !!data.hidden;
            matureInput.disabled = data.matureLocked === true && !canOverrideContentLocks;
            hiddenInput.disabled = data.visibilityLocked === true && !canOverrideContentLocks;
            matureLockNotice.hidden = data.matureLocked !== true;
            visibilityLockNotice.hidden = data.visibilityLocked !== true;
            matureLockNotice.textContent = canOverrideContentLocks
              ? 'Locked for the owner; administrators can still change this setting.'
              : 'Mature status is locked by an administrator.';
            visibilityLockNotice.textContent = canOverrideContentLocks
              ? 'Locked for the owner; administrators can still change this setting.'
              : 'Visibility is locked by an administrator.';
            const optimal = data.optimalViewSize || {};
            optimalUseInput.checked = !!optimal.enabled;
            optimalWidthInput.value = Number(optimal.width) > 0 ? Number(optimal.width) : 1;
            optimalHeightInput.value = Number(optimal.height) > 0 ? Number(optimal.height) : 1;
            optimalModeInput.value = optimal.mode === 'fixed' ? 'fixed' : 'ratio';
            updateOptimalViewVisibility();
            setThumbnail(data.thumbnail || '');
            repoEl.textContent = data.editorRepository || data.link || repo?.url || '';
            const loadedDeployment = data.editorDeployment || {thirdParty:false, externalUrl:'', branch:'main', commit:'latest', path:'/'};
            deploymentModeInput.value = loadedDeployment.thirdParty === true || loadedDeployment.mode === 'third-party' ? 'third-party' : 'editor';
            deploymentPathInput.value = loadedDeployment.path || '/';
            deploymentExternalUrlInput.value = loadedDeployment.externalUrl || '';
            syncDeploymentMode();
            const revisionOptions = await loadWKRevisionOptions(repo, loadedDeployment.branch || repo.branch || 'main', loadedDeployment.commit || 'latest');
            deploymentBranchInput.innerHTML = revisionOptions.branches.map(branch => `<option value="${escapeHTML(branch)}">${escapeHTML(branch)}</option>`).join('');
            deploymentBranchInput.value = revisionOptions.branch;
            deploymentCommitInput.innerHTML =
              '<option value="latest">Latest</option>' +
              revisionOptions.commits.map(commit => `<option value="${escapeHTML(commit.sha)}">${escapeHTML(commit.message || commit.sha.slice(0, 12))}</option>`).join('');
            if (loadedDeployment.commit !== 'latest' && !revisionOptions.commits.some(commit => commit.sha === loadedDeployment.commit)) {
              deploymentCommitInput.innerHTML += `<option value="${escapeHTML(loadedDeployment.commit)}">Pinned ${escapeHTML(String(loadedDeployment.commit).slice(0, 12))}</option>`;
            }
            deploymentCommitInput.value = loadedDeployment.commit || 'latest';
            if (deploymentCommitInput.value !== (loadedDeployment.commit || 'latest')) deploymentCommitInput.value = 'latest';
            loadedProject = {...data, editorDeployment:loadedDeployment};
            deploymentSummary.innerHTML = deploymentFromPreviewLabel(loadedProject.editorDeployment);
            status.remove();
            form.style.display = '';
            await ensureWKProjectEditorTools();
            if (!descInput.classList.contains('mk-textbox')) {
              editor.markdownTextbox?.('#wk-project-description', true);
            }
            if (descriptionToolbar && !descriptionToolbar.children.length) {
              let node = descInput.nextSibling;
              while (node) {
                const next = node.nextSibling;
                if (node.nodeType === 3 && !node.textContent.trim()) {
                  node.remove();
                } else if (node.nodeType === 1 && node.tagName === 'BUTTON') {
                  descriptionToolbar.appendChild(node);
                } else if (node.nodeType === 1 && node.tagName === 'BR') {
                  node.remove();
                } else {
                  break;
                }
                node = next;
              }
            }
            renderWKDescriptionPreview(descriptionPreview, descInput.value);
          } catch (e) {
            status.className = 'wk-editor-status wk-editor-error';
            status.textContent = e?.message || String(e);
          }
        }

        uploadButton.addEventListener('click', async () => {
          try {
            const url = await editor.getFileUpload?.(thumbValue);
            if (url != null) setThumbnail(url);
          } catch (e) {
            saveStatus.className = 'wk-editor-status wk-editor-error';
            saveStatus.textContent = e?.message || String(e);
          }
        });

        const thumbnailDropTarget = uploadButton;
        thumbnailDropTarget.title = 'Click to upload a thumbnail, or drop an image from the Explorer to use its GitHub URL.';
        thumbnailDropTarget.addEventListener('dragenter', event => {
          if (!Array.from(event.dataTransfer?.types || []).includes('application/x-editor-workspace-files')) return;
          event.preventDefault();
          event.stopPropagation();
          thumbnailDropTarget.classList.add('is-file-drop-target');
        });
        thumbnailDropTarget.addEventListener('dragover', event => {
          if (!Array.from(event.dataTransfer?.types || []).includes('application/x-editor-workspace-files')) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = 'copy';
          thumbnailDropTarget.classList.add('is-file-drop-target');
        });
        thumbnailDropTarget.addEventListener('dragleave', event => {
          if (!thumbnailDropTarget.contains(event.relatedTarget)) {
            thumbnailDropTarget.classList.remove('is-file-drop-target');
          }
        });
        thumbnailDropTarget.addEventListener('drop', event => {
          if (!Array.from(event.dataTransfer?.types || []).includes('application/x-editor-workspace-files')) return;
          event.preventDefault();
          event.stopPropagation();
          thumbnailDropTarget.classList.remove('is-file-drop-target');
          try {
            const paths = getWKDraggedWorkspacePaths(event.dataTransfer);
            const imagePaths = paths.filter(filePath => WK_IMAGE_FILE_PATTERN.test(filePath.split(/[\\/]/).pop() || ''));
            if (!imagePaths.length) {
              throw new Error('Drop an image file from the Explorer to use it as the thumbnail.');
            }
            if (imagePaths.length > 1) {
              throw new Error('Drop one image at a time to set the thumbnail.');
            }
            const assetUrl = resolveWKGitHubAssetUrl(imagePaths[0], repo);
            setThumbnail(assetUrl);
            saveStatus.className = 'wk-editor-status wk-editor-success';
            saveStatus.textContent = 'Using GitHub asset ' + imagePaths[0] + '. Save changes to publish the new thumbnail.';
          } catch (error) {
            saveStatus.className = 'wk-editor-status wk-editor-error';
            saveStatus.textContent = error?.message || String(error);
          }
        });
        thumbnailDropTarget.addEventListener('dragend', () => {
          thumbnailDropTarget.classList.remove('is-file-drop-target');
        });

        reloadButton.addEventListener('click', () => {
          if (WK_EDITOR_STATE.directProjectId) {
            loadProject();
            return;
          }
          renderWatermelonKatanaEditor(g).catch(error => {
            saveStatus.className = 'wk-editor-status wk-editor-error';
            saveStatus.textContent = error?.message || String(error);
          });
        });

        setDeploymentPreviewButton.addEventListener('click', async () => {
          if (!loadedProject || setDeploymentPreviewButton.disabled) return;
          setDeploymentPreviewButton.disabled = true;
          saveStatus.className = 'wk-editor-status';
          saveStatus.textContent = 'Reading Deployment Preview…';
          try {
            const preview = await editor.EditorApp?.getDeploymentPreview?.();
            const previewThirdParty = preview?.deploymentMode === 'third-party';
            if (!previewThirdParty && (!preview?.github || !preview.branch || !preview.commit)) {
              throw new Error('Configure a Deployment Preview with a GitHub repository, branch, and commit first.');
            }
            if (!previewThirdParty) {
              const repository = normalizeWKRepository(loadedProject.editorRepository || loadedProject.link || repo?.url);
              const previewRepository = normalizeWKRepository(preview.github);
              if (!repository || previewRepository !== repository) {
                throw new Error('The Deployment Preview must use this WatermelonKatana project’s GitHub repository.');
              }
            }
            const existingDeployment = loadedProject.editorDeployment || {};
            const previewDeployment = {
              thirdParty: previewThirdParty,
              externalUrl: String(preview.externalUrl || preview.url || existingDeployment.externalUrl || ''),
              branch: String(preview.branch || existingDeployment.branch || repo?.branch || 'main'),
              commit: String(preview.commitSelection || preview.commit || existingDeployment.commit || 'latest'),
              path: String(preview.path || existingDeployment.path || '/'),
              usePeerServer: preview?.usePeerServer === true || existingDeployment.usePeerServer === true
            };
            if (previewThirdParty && !previewDeployment.externalUrl) {
              throw new Error('Set a third-party deployment URL before copying Deployment Preview.');
            }
            const revisionOptions = await loadWKRevisionOptions(repo, previewDeployment.branch, previewDeployment.commit);
            deploymentBranchInput.innerHTML = revisionOptions.branches.map(branch => `<option value="${escapeHTML(branch)}">${escapeHTML(branch)}</option>`).join('');
            deploymentBranchInput.value = revisionOptions.branch;
            deploymentCommitInput.innerHTML =
              '<option value="latest">Latest</option>' +
              revisionOptions.commits.map(commit => `<option value="${escapeHTML(commit.sha)}">${escapeHTML(commit.message || commit.sha.slice(0, 12))}</option>`).join('');
            if (previewDeployment.commit !== 'latest' && !revisionOptions.commits.some(commit => commit.sha === previewDeployment.commit)) {
              deploymentCommitInput.innerHTML += `<option value="${escapeHTML(previewDeployment.commit)}">Pinned ${escapeHTML(previewDeployment.commit.slice(0, 12))}</option>`;
            }
            deploymentCommitInput.value = previewDeployment.commit;
            deploymentUsePeerInput.checked = previewDeployment.usePeerServer === true;
            loadedProject.editorDeployment = previewDeployment;
            deploymentSummary.innerHTML = deploymentFromPreviewLabel(previewDeployment);
            saveStatus.className = 'wk-editor-status wk-editor-success';
            saveStatus.textContent = 'Deployment preview copied into the project editor. Save changes to publish it.';
          } catch (e) {
            saveStatus.className = 'wk-editor-status wk-editor-error';
            saveStatus.textContent = e?.message || String(e);
          } finally {
            setDeploymentPreviewButton.disabled = false;
          }
        });

        form.addEventListener('submit', async event => {
          event.preventDefault();
          saveStatus.className = 'wk-editor-status';
          saveStatus.textContent = '';
          if (!loadedProject) return;
          const taglist = tagsInput.value.toLowerCase().replace(/[^,\w\d_-]/g, '').split(',');
          if (taglist.length < 3) {
            saveStatus.className = 'wk-editor-status wk-editor-error';
            saveStatus.textContent = 'Choose at least 3 tags';
            return;
          }
          if (taglist.length > 10) {
            saveStatus.className = 'wk-editor-status wk-editor-error';
            saveStatus.textContent = 'You can only choose a maximum of 10 tags';
            return;
          }
          saveButton.disabled = true;
          saveStatus.textContent = 'Saving…';
          try {
            const repository = normalizeWKRepository(loadedProject.editorRepository || loadedProject.link || repo?.url);
            if (!repository) throw new Error('This project does not have a valid GitHub repository.');
            const response = await wkHostFetch('/api/project/update/' + encodeURIComponent(projectId), {
              method:'PUT',
              headers:{'Content-Type':'application/json'},
              body:JSON.stringify({
                title:nameInput.value,
                link:repository,
                content:descInput.value,
                thumbnail:thumbValue,
                tags:taglist,
                mature:matureInput.checked,
                hidden:hiddenInput.checked,
                privateRecipients:[],
                editorProject:true,
                editorRepository:repository,
                editorDeployment: {
                  thirdParty: deploymentModeInput.value === 'third-party',
                  externalUrl: deploymentExternalUrlInput.value.trim(),
                  branch: deploymentBranchInput.value,
                  commit: deploymentCommitInput.value || 'latest',
                  path: deploymentPathInput.value || '/',
                  usePeerServer: deploymentUsePeerInput.checked
                },
                optimalViewSize:{
                  enabled:optimalUseInput.checked,
                  width:Math.max(1, Number(optimalWidthInput.value) || 1),
                  height:Math.max(1, Number(optimalHeightInput.value) || 1),
                  mode:optimalModeInput.value === 'fixed' ? 'fixed' : 'ratio'
                }
              })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data?.error ? `${data.message || 'Project not successfully updated'}. ${data.error}` : (data?.message || `Project update failed (${response.status}).`));
            saveStatus.className = 'wk-editor-status wk-editor-success';
            saveStatus.textContent = 'Saved successfully.';
            loadedProject = {...loadedProject, title:nameInput.value, content:descInput.value, thumbnail:thumbValue, tags:taglist, mature:matureInput.checked, hidden:hiddenInput.checked, editorRepository:repository, link:repository, optimalViewSize:{enabled:optimalUseInput.checked,width:Math.max(1, Number(optimalWidthInput.value)||1),height:Math.max(1, Number(optimalHeightInput.value)||1),mode:optimalModeInput.value === 'fixed' ? 'fixed' : 'ratio'}};
            document.title = `${nameInput.value || 'WatermelonKatana'} | Editor`;
          } catch (e) {
            saveStatus.className = 'wk-editor-status wk-editor-error';
            saveStatus.textContent = e?.message || String(e);
          } finally {
            saveButton.disabled = false;
          }
        });

        try {
          await ensureWKProjectEditorTools();
        } catch (e) {
          status.className = 'wk-editor-status wk-editor-error';
          status.textContent = e?.message || String(e);
          return;
        }
        if (token !== WK_EDITOR_STATE.renderToken) return;
        await loadProject();
      }

      async function renderWatermelonKatanaEditor(g) {
        installWKProjectEditorHostStyles();
        g.viewBody.innerHTML = '';
        const page = framedoc.createElement('div');
        g.viewBody.appendChild(page);

        const auth = await getWKAuth();
        WK_EDITOR_STATE.auth = auth;
        if (!auth?.user) {
          renderSimpleMessage(
            page,
            'Please sign in',
            'Please sign in to WatermelonKatana to use this extension.',
            'Sign in to WatermelonKatana',
            () => {
              const returnUrl = new URL(window.EditorHostConfig.hostUrl || (WK_HOST_ORIGIN + '/editor'));
              returnUrl.searchParams.set('wkExtension', '1');
              EditorHost.navigate(new URL('/login?redir=' + encodeURIComponent(returnUrl.href), WK_HOST_ORIGIN).href);
            }
          );
          return;
        }

        if (WK_EDITOR_STATE.directProjectId) {
          const info = workspaceInfo();
          const repo = workspaceRepository();
          if (!repo) {
            if (info.projectOwner === false) {
              renderSimpleMessage(
                page,
                'You are not the owner of this game',
                'You can view and modify the source code, but GitHub publishing is disabled until you sign in to GitHub and connect a repository of your own. You can also export the workspace as a ZIP.',
                'Connect GitHub repository',
                () => editor.EditorApp?.showSidebar?.('Profile')
              );
            } else {
              renderSimpleMessage(page, 'Please open a GitHub repository', 'Please open a GitHub repository to use the extension.');
            }
            return;
          }
          WK_EDITOR_STATE.repo = repo;
          if (info.projectOwner === false) {
            await renderSelectPublishOrEdit(g, page, WK_EDITOR_STATE.auth, repo);
          } else {
            await renderEditMode(g, page, WK_EDITOR_STATE.directProjectId, repo);
          }
          return;
        }

        const info = workspaceInfo();
        if (info.loading) {
          renderSimpleMessage(page, 'Loading workspace', 'The editor is still loading the current workspace. Open the extension again once the workspace has finished loading.');
          return;
        }
        const repo = workspaceRepository();
        if (!repo) {
          renderSimpleMessage(
            page,
            'Please open a GitHub repository',
            'Please open a GitHub repository with Source Control enabled to use the extension.',
            'Open GitHub repository',
            async () => {
              try {
                await editor.EditorApp?.openRemoteProject?.({skipGuard:true});
              } catch (e) {
                editor.EditorApp?.logError?.(e);
              }
            }
          );
          return;
        }
        WK_EDITOR_STATE.repo = repo;
        await renderSelectPublishOrEdit(g, page, auth, repo);
      }

      factories.watermelonkatanaEditor = function () {
        return {
          title: 'WatermelonKatana Editor',
          icon: WK_EXTENSION.icon,
          async render(g) {
            await renderWatermelonKatanaEditor(g);
          }
        };
      };

      // --------------------------------------------------------------------------
      // WatermelonKatana AI tools.
      // These are exposed to the Editor's built-in AI through the extension API.
      // Mutating operations use the Editor's extensionActions permission.
      // --------------------------------------------------------------------------

      async function wkAIAuth() {
        const auth = await getWKAuth();
        if (!auth?.user) throw new Error('Sign in to WatermelonKatana before using WatermelonKatana publication tools.');
        return auth;
      }

      async function wkAIRequest(path, options = {}) {
        const response = await wkHostFetch(path, {...options, cache:'no-store'});
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const detail = data?.error ? `${data.message || 'WatermelonKatana request failed'}. ${data.error}` : (data?.message || data?.error || `WatermelonKatana request failed (${response.status}).`);
          throw new Error(detail);
        }
        return data;
      }

      async function wkAIListPublications() {
        const auth = await wkAIAuth();
        const repo = workspaceRepository();
        if (!repo) throw new Error('Open a GitHub repository before using WatermelonKatana publication tools.');
        const projects = await loadWKProjects(repo, auth.user.username);
        return projects.map(project => ({
          id:String(project.id),
          title:project.title || '',
          description:project.content || '',
          thumbnail:project.thumbnail || '',
          tags:Array.isArray(project.tags) ? project.tags : [],
          mature:!!project.mature,
          hidden:!!project.hidden,
          repository:project.editorRepository || project.link || repo.url
        }));
      }

      async function wkAIPublishRepository(args = {}) {
        await wkAIAuth();
        const repo = workspaceRepository();
        if (!repo) throw new Error('Open a GitHub repository before publishing it to WatermelonKatana.');
        const data = await wkAIRequest('/api/project/publish', {
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({
            title:String(args.title || repo.name),
            link:repo.url,
            content:String(args.description || ''),
            thumbnail:String(args.thumbnail || ''),
            tags:Array.isArray(args.tags) ? args.tags : [],
            mature:!!args.mature,
            hidden:!!args.hidden,
            privateRecipients:[],
            editorProject:true,
            editorRepository:repo.url
          })
        });
        WK_EDITOR_STATE.currentProjectId = String(data.id || '');
        return {id:String(data.id || ''),title:data.title || args.title || repo.name,repository:repo.url,published:true};
      }

      async function wkAIUpdatePublication(args = {}) {
        await wkAIAuth();
        const projectId = String(args.projectId || '').trim();
        if (!projectId) throw new Error('projectId is required.');
        const current = await wkAIRequest('/api/project/data/' + encodeURIComponent(projectId));
        if (!current?.editorProject) throw new Error('The selected project is not a WatermelonKatana Editor publication.');
        const repository = normalizeWKRepository(args.repository || current.editorRepository || current.link || workspaceRepository()?.url);
        if (!repository) throw new Error('The publication does not have a valid GitHub repository.');
        const tags = args.tags == null ? (Array.isArray(current.tags) ? current.tags : []) : args.tags;
        const data = await wkAIRequest('/api/project/update/' + encodeURIComponent(projectId), {
          method:'PUT',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({
            title:args.title == null ? (current.title || '') : String(args.title),
            link:repository,
            content:args.description == null ? (current.content || '') : String(args.description),
            thumbnail:args.thumbnail == null ? (current.thumbnail || '') : String(args.thumbnail),
            tags:Array.isArray(tags) ? tags : [],
            mature:args.mature == null ? !!current.mature : !!args.mature,
            hidden:args.hidden == null ? !!current.hidden : !!args.hidden,
            privateRecipients:[],
            editorProject:true,
            editorRepository:repository
          })
        });
        WK_EDITOR_STATE.currentProjectId = projectId;
        return {id:projectId,title:data.title || args.title || current.title || '',updated:true};
      }

      const wkAITools = [
                {
                  name:'wk_list_publications',
                  description:'List the current user\'s WatermelonKatana publications attached to the open GitHub repository.',
                  permission:'extensionActions',
                  parameters:{type:'object',properties:{},additionalProperties:false},
                  execute:async () => ({publications:await wkAIListPublications()})
                },
                {
                  name:'wk_publish_project',
                  description:'Publish the currently open GitHub repository as a WatermelonKatana project. This creates a publication.',
                  permission:'extensionActions',
                  parameters:{type:'object',properties:{
                    title:{type:'string',description:'Publication title. Defaults to the repository name.'},
                    description:{type:'string'},
                    thumbnail:{type:'string'},
                    tags:{type:'array',items:{type:'string'}},
                    mature:{type:'boolean'},
                    hidden:{type:'boolean'}
                  },additionalProperties:false},
                  execute:wkAIPublishRepository
                },
                {
                  name:'wk_update_project',
                  description:'Edit an existing WatermelonKatana Editor publication. Only WatermelonKatana Editor publications can be changed with this tool.',
                  permission:'extensionActions',
                  parameters:{type:'object',required:['projectId'],properties:{
                    projectId:{type:'string'},
                    title:{type:'string'},
                    description:{type:'string'},
                    thumbnail:{type:'string'},
                    tags:{type:'array',items:{type:'string'}},
                    mature:{type:'boolean'},
                    hidden:{type:'boolean'},
                    repository:{type:'string'}
                  },additionalProperties:false},
                  execute:wkAIUpdatePublication
                }
              ];

      if (editor.EditorExtensionAPI) {
        editor.EditorExtensionAPI.register({
          ...WK_EXTENSION,
          ai:{tools:wkAITools},
          open() {
            editor.EditorApp.openBuiltin('watermelonkatana');
          }
        });
      }

      // --------------------------------------------------------------------------
      // Add the separate custom page to Welcome.
      // --------------------------------------------------------------------------

      if (editor.EditorApp?.addWelcomeBuiltin) {
        editor.EditorApp.addWelcomeBuiltin(
          'watermelonkatanaEditor',
          'WatermelonKatana Panel',
          {group:'repositories'}
        );
      }

      // After WatermelonKatana login, resume the panel only after the host's
      // cached GitHub workspace has finished restoring. The Editor is hosted
      // cross-origin, so URL cleanup must happen through the host capability.
      const hostPageUrl = new URL(window.EditorHostConfig?.hostUrl || (WK_HOST_ORIGIN + '/editor'));
      if (!pid && hostPageUrl.searchParams.get('wkExtension') === '1') {
        const autoOpenTimer = setInterval(async () => {
          const chooser = framedoc.querySelector('.startup-modal');
          const info = editor.EditorApp?.getWorkspaceInfo?.();
          if (!editor.EditorApp?.openBuiltin) return;

          // Startup can fall back to the project chooser when there is no
          // cached GitHub workspace. Leave the normal chooser visible.
          if (chooser && !info?.projectId && !info?.loading) {
            clearInterval(autoOpenTimer);
            return;
          }

          // projectId is set when restore starts; loading remains true until
          // filesystem, Git metadata, layout, and runtime initialization finish.
          if (!info?.projectId || info.loading) return;

          // The panel only operates on a GitHub-backed workspace.
          if (!info.hasGitHubRepository) {
            clearInterval(autoOpenTimer);
            return;
          }

          clearInterval(autoOpenTimer);
          chooser?.remove();
          hostPageUrl.searchParams.delete('wkExtension');
          try {
            await EditorHost.replaceUrl(hostPageUrl.href);
          } catch (error) {
            editor.EditorApp?.logError?.(error);
          }
          editor.EditorApp.openBuiltin('watermelonkatanaEditor');
        }, 100);

        // Safety valve if Editor startup fails before workspace state settles.
        setTimeout(() => clearInterval(autoOpenTimer), 120000);
      }

      // ---------------------------------------------------------------------------
      
      // Apply the WatermelonKatana accent to the embedded Piskel editor too.
      // Piskel is loaded in a same-origin iframe (and uses a few more nested
      // same-origin iframes), so the extension can skin it without changing
      // the generic Piskel preview for other users.
      function styleWKPiskelDocument(doc) {
        if (!doc?.head) return;
        if (doc.getElementById('wk-piskel-theme')) return;
        const css = doc.createElement('style');
        css.id = 'wk-piskel-theme';
        css.textContent = `
          :root { --wk-piskel-pink: rgb(221,109,127); --wk-piskel-pink-soft: rgba(221,109,127,.22); --wk-piskel-green: rgb(60,223,169); --wk-piskel-green-soft: rgba(60,223,169,.18); }
         
          #dialog-container, 
          .preview-tile.selected, 
          .tool-icon.selected:before,
          .add-frame-action:hover,
          .resize-origin-option.selected,
          .background-picker.selected:after,
          .create-palette-color.selected,
          .create-palette-color:hover,
          .preview-tile-drop-proxy
          { border-color: var(--wk-piskel-pink) !important; }

          .preview-tile-drop-proxy { background-color: var(--wk-piskel-pink-soft) !important; }

          .sp-palette .sp-thumb-el:hover, .sp-palette .sp-thumb-el.sp-thumb-active { border-color: #ed425e !important; }

          .cheatsheet-key,
          .create-palette-new-color {
            border-color: var(--wk-piskel-pink) !important; 
            color: var(--wk-piskel-pink) !important; 
          }
          
          .settings-title,
          .current-layer-item, .current-layer-item:hover,
          .layers-toggle-preview-enabled, .layers-toggle-preview-enabled:hover,
          .cheatsheet-link,
          .local-piskel-list-head,
          .import-image-file-name,
          .palettes-list-color:nth-child(-n+10):after,
          a, a:visited,
          tools-tooltip-shortcut,
          .layers-button:not([disabled]):hover,
          .palettes-list-button:not([disabled]):hover,
          .gif-upload-button:hover,
          .open-popup-preview-button:hover,
          .tools-tooltip-shortcut,
          .preview-toggle-onion-skin-enabled, .preview-toggle-onion-skin-enabled:hover
          { color: var(--wk-piskel-pink) !important; }

          .palettes-list-primary-color:before, .palettes-list-secondary-color:before {
            border-color: var(--wk-piskel-pink) !important;
            border-top-color: transparent !important;
          }

          .cheatsheet-link, .button-primary {
            /*filter: hue-rotate(90deg);*/
            filter: hue-rotate(-65deg) brightness(80%) saturate(130%);
          }

          input[type=range], input[type=checkbox] {
            filter: hue-rotate(-75deg) saturate(70%) brightness(180%);
          }
          
          .color-picker-slider * {
            filter: none !important;
          }

          .color-picker-slider input[type="range"]::-webkit-slider-thumb {
            -webkit-appearance: none; /* Required for WebKit custom styling */
            filter: hue-rotate(-75deg) saturate(70%) brightness(180%) !important;
          }
          
          .color-picker-slider input[type="range"]::-moz-range-thumb {
            filter: hue-rotate(-75deg) saturate(70%) brightness(180%) !important;
          }
          

          .sp-palette .sp-thumb-el.sp-thumb-active { border-color: var(--wk-piskel-pink) !important; box-shadow: 0 0 0px 1px var(--wk-piskel-pink) !important; }
          
          .dialog-head,
          .resize-origin-option.selected:before { background: var(--wk-piskel-pink) !important; }

          .resize-origin-option[data-neighbor="right"]:before, .right-sticky-section .tool-icon.has-expanded-drawer, .preview-tile.selected:after { border-left-color: var(--wk-piskel-pink) !important; }
          .resize-origin-option[data-neighbor="top"]:before { border-bottom-color: var(--wk-piskel-pink) !important; }
          .resize-origin-option[data-neighbor="left"]:before { border-right-color: var(--wk-piskel-pink) !important; }
          .resize-origin-option[data-neighbor="bottom"]:before { border-top-color: var(--wk-piskel-pink) !important; }

          [style*="color: gold"], [style*="color:gold"] { color: var(--wk-piskel-pink) !important; }
          [style*="background:gold"], [style*="background: gold"] { background: var(--wk-piskel-pink) !important; }
        `;
        doc.head.appendChild(css);
      }

      function skinWKPiskel(frame) {
        if (!frame?.contentDocument) return;
        const visit = doc => {
          try {
            styleWKPiskelDocument(doc);
            doc.querySelectorAll('iframe').forEach(child => {
              try { if (child.contentDocument) visit(child.contentDocument); } catch (_) {}
            });
          } catch (_) {}
        };
        visit(frame.contentDocument);
      }

      function watchWKPiskel() {
        const root = framedoc.body;
        if (!root || root.dataset.wkPiskelWatcher === '1') return;
        root.dataset.wkPiskelWatcher = '1';
        const apply = () => framedoc.querySelectorAll('iframe.editor-piskel').forEach(frame => {
          if (frame.contentDocument) skinWKPiskel(frame);
          if (frame.dataset.wkPiskelLoadHook !== '1') {
            frame.dataset.wkPiskelLoadHook = '1';
            frame.addEventListener('load', () => skinWKPiskel(frame));
          }
        });
        apply();
        const observer = new MutationObserver(apply);
        observer.observe(root, {childList:true, subtree:true});
        window.addEventListener('beforeunload', () => observer.disconnect(), {once:true});
      }
      watchWKPiskel();

      var style = framedoc.createElement('style');
      style.innerHTML = `
   /* WatermelonKatana-inspired accent skin for Node Editor. Add AFTER existing styles. */
:root{--wk-pink:rgb(221,109,127);--wk-pink-soft:rgba(221,109,127,.18);--wk-pink-faint:rgba(221,109,127,.08);--wk-green:rgb(60,223,169);--wk-green-hover:rgb(82,232,181);--wk-green-soft:rgba(60,223,169,.16);}

/* Pink = structure, borders, edges */
.border-indigo-500,.border-indigo-600{border-color:var(--wk-pink)!important}
.border-gray-500,.border-gray-600,.border-gray-700{border-color:rgba(221,109,127,.38)!important}
.modal-box,.modal-content,.dialog,.card,.panel,.welcome-card,.project-card{border-color:rgba(221,109,127,.38)!important}
.tab.active,.editor-tab.active,.tab[aria-selected="true"],.editor-tab[aria-selected="true"]{border-bottom-color:var(--wk-pink)!important}
.resizer:hover,.resize-handle:hover,.splitter:hover{background:var(--wk-pink)!important}

/* Green = actions and interactive accents */
button.bg-indigo-600,button.bg-indigo-500,.bg-indigo-600,.bg-indigo-500{background:var(--wk-green)!important;border-color:var(--wk-green)!important;color:#101512!important}
button.bg-indigo-600:hover,button.bg-indigo-500:hover{background:var(--wk-green-hover)!important;border-color:var(--wk-green-hover)!important}
input:focus,select:focus,textarea:focus{border-color:var(--wk-green)!important;box-shadow:0 0 0 2px var(--wk-green-soft)!important}

/* Selected UI */
.explorer .selected,.file-explorer .selected,.explorer [aria-selected="true"],.file-explorer [aria-selected="true"]{background:var(--wk-green-soft)!important;color:var(--wk-green)!important}
.explorer .selected::before,.file-explorer .selected::before{background:var(--wk-green)!important}

/* Replace blue/indigo text accents */
.text-indigo-300,.text-indigo-400,.text-indigo-500,.text-indigo-600{color:var(--wk-green)!important}
.modal-box h1,.modal-box h2,.modal-box h3,.modal-content h1,.modal-content h2,.modal-content h3,.dialog h1,.dialog h2,.dialog h3{color:var(--wk-pink)!important}
a{color:var(--wk-green)!important}a:hover{color:var(--wk-green-hover)!important}

/* Pink hover outlines */
button:hover:not(:disabled){border-color:rgba(221,109,127,.65) !important; background:rgba(221,109,127,.33) !important;}
button.bg-indigo-600:hover,button.bg-indigo-500:hover{border-color:var(--wk-green-hover)!important}

.workbench-tab:hover {background:rgba(221,109,127,.33) !important;}

/* Keep controls dark */
input:not[type=checkbox],select,textarea{background:#202124!important;color:#e5e7eb!important}
.address-bar,.browser-address{border-color:rgba(221,109,127,.45)!important}
.browser-tab.active{border-color:var(--wk-pink)!important}
.browser-tab.active::after{background:var(--wk-green)!important}

/* Menus */
.menu,.dropdown-menu,.context-menu,[role="menu"]{border-color:rgba(221,109,127,.42)!important}
.menu-item:hover,.dropdown-item:hover,.context-menu-item:hover,[role="menuitem"]:hover{background:var(--wk-green-soft)!important}

/* Terminal keeps its dark look, with a subtle pink edge */
.terminal,.console,#terminal,#console,.terminal-container,.console-container{border-color:rgba(221,109,127,.35)!important}
::selection{background:rgba(221,109,127,.35);color:white}

/* WK window/workbench selection and docking accents. Keep these pink/red
   rather than using the editor's green action accent. */
.monaco-sash.hover,.monaco-sash.active,.monaco-sash.disabled.active,
.sash.hover,.sash.active,.resizer.active,.resize-handle.active,.splitter.active{
  background:var(--wk-pink)!important;
}
.monaco-workbench .editor-group-container.dragged-over,
.monaco-workbench .editor-group-container.drop-target,
.editor-group-container.dragged-over,.editor-group-container.drop-target,
.editor-group-drop-target,.editor-drop-target,.window-drop-target{
  outline:1px solid var(--wk-pink)!important;
  background:var(--wk-pink-soft)!important;
}
.monaco-workbench .editor-group-container.dragged-over::before,
.monaco-workbench .editor-group-container.drop-target::before,
.editor-group-container.dragged-over::before,.editor-group-container.drop-target::before,
.editor-group-drop-target::before,.editor-drop-target::before,.window-drop-target::before{
  background:var(--wk-pink-soft)!important;
  border-color:var(--wk-pink)!important;
}
.monaco-workbench .drop-overlay,.monaco-workbench .editor-group-drop-overlay,
.drop-overlay,.editor-group-drop-overlay,.window-drop-overlay{
  background:var(--wk-pink-soft)!important;
  border:1px solid var(--wk-pink)!important;
}
.monaco-workbench .drop-overlay .drop-overlay-border,
.monaco-workbench .editor-group-drop-overlay .drop-overlay-border{
  border-color:var(--wk-pink)!important;
}

/* Monaco text selections use the same WK pink/red accent. */
.monaco-editor .selected-text,.monaco-editor .selected-text-overlay,
.monaco-editor .selectionHighlight{
  background:rgba(221,109,127,.38)!important;
}

/* Common Tailwind indigo replacements */
.bg-indigo-50,.bg-indigo-100,.bg-indigo-200{background:var(--wk-green-soft)!important}
.bg-indigo-600,.bg-indigo-500{background:var(--wk-green)!important}
.border-indigo-300,.border-indigo-400{border-color:var(--wk-pink)!important}
.ring-indigo-500,.focus\:ring-indigo-500:focus{--tw-ring-color:var(--wk-green)!important}

#statusBar { background-color: #00d18f; }
button.primary { background: #08a372 !important; border-color: #00d18f !important; }

/* Keep the WatermelonKatana extension's own controls flat and neutral. */
.wk-editor-button,
#openWatermelonKatanaEditor,
.wk-thumbnail-button,
.wk-markdown-toolbar > button {
  border-radius:0 !important;
  background:#252525 !important;
  background-image:none !important;
  box-shadow:none !important;
}
.wk-editor-button:hover,
#openWatermelonKatanaEditor:hover,
.wk-thumbnail-button:hover,
.wk-markdown-toolbar > button:hover {
  background:#303030 !important;
  border-color:#666 !important;
}

button.primary:hover:not(:disabled) { background: #02db97 !important; border-color: #00d18f !important; }

.welcome-group-create button { background: #08a372 !important; border-color: #00d18f !important; }
.welcome-group-create button:hover:not(:disabled) { background: #02db97 !important; border-color: #00d18f !important; }

.source-control-commit { background: #08a372 !important; border-color: #00d18f !important; }
.source-control-commit:hover:not(:disabled) { background: #02db97 !important; border-color: #00d18f !important; }

#tree li.selected-file { background: #003314; }
#tree li.selected-file:hover:not(:has(li:hover)) { background: #014d1e; }
input[type=checkbox]:checked { background-color: #08a372 !important; border-color: #00d18f !important; }
.ai-user .ai-bubble { background: #003314 !important; }
      `;
      framedoc.body.appendChild(style);
})();
