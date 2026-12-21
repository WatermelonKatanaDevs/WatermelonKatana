# WatermelonKatana Editor Guide

The WatermelonKatana Editor is a browser-based development workspace for creating, editing, running, previewing, and exporting projects. It brings a file explorer, code editor, browser, terminal, source control, creative tools, and an AI workspace together in one environment.

[Open the Editor](https://watermelonkatanadevs.github.io/Editor/)

## Getting started

You can create a project from a built-in template, open files from your computer, import a ZIP archive, or load a remote project.

- **New Project:** Start a Node.js project with a server, browser, and terminal, or a Static project for a static site and browser preview.
- **Open Local Project:** Open a project folder from your computer. Supported browsers can remember the selected folder for later sessions.
- **Upload ZIP:** Import a project archive into a workspace. Large imports display progress while files are processed.
- **Load Remote:** Open a project from a GitHub repository or an HTTP(S) project URL. With GitHub sign-in, browse repositories and choose a branch; public repositories can also be opened directly by URL.
- **Recent Projects:** Reopen recently used workspaces from the Welcome screen or clear the locally stored recent-project list.

## Workspace and file editing

The workbench keeps project files and editing tools together.

- **Explorer:** Browse the project tree; open, create, rename, move, copy, and delete files and folders; and use file context menus.
- **Workspace Search:** Search text across project source files, view matches grouped by file, and jump to the matching line and column.
- **Editor Tabs and Groups:** Keep multiple files open, move tabs between editor groups, split the workbench, and restore recently closed tabs.
- **Code Editor:** Edit text and source files in the integrated Monaco editor, with file-specific editing and preview views.
- **File Visibility:** Choose whether hidden files and `node_modules` appear in the Explorer. Source Control can also exclude `node_modules` from its change view.

## Previews and creative file formats

The Editor includes viewers and editing integrations for a range of project assets.

- **Web and document previews:** Preview HTML pages, Markdown, PDF documents, CSV data, SQLite databases, archives, WebAssembly, fonts, and raw or binary files.
- **Image previews and editing:** View regular and animated images, image metadata, HDR images, and icons. Open Piskel content in its sprite editor and save edits back into the project.
- **Audio and video:** Preview audio and video files, open audio in AudioMass, and edit supported music files with the 8-bit music editor.
- **3D previews:** Inspect OBJ and other supported 3D model content in the built-in model preview.

## Run, debug, and browse

Run projects and inspect their behavior without leaving the workbench.

- **Run:** Start the current project using its configured run settings. Node.js and Static workspaces use the matching project runner.
- **Run Configuration:** Set the project domain, path, root, static run file, or Node.js working directory and command.
- **Browser:** Open a browser inside the workbench, manage browser tabs, run the project, and use fullscreen mode.
- **Browser network and DevTools:** Inspect browser activity and configure search, proxy gateways, fallback proxy behavior, URL obscuring, XHR logging, tab restoration, and download behavior.
- **Terminal:** Run Node.js, npm, and supported shell commands in the project environment.
- **Run and Debug sidebar:** Inspect browser network endpoints and access available preview-deployment actions.
- **Peer Server:** Run a project through the PeerJS-backed server and share its generated Preview URL with another browser.

## GitHub and source control

GitHub integration and Source Control help manage repository-backed projects.

- **GitHub sign-in:** Connect a GitHub account to browse repositories and use GitHub-backed workspace features.
- **Source Control:** Inspect workspace changes and diffs, select branches, commit and push changes, review commit history, restore a workspace, and resolve merge conflicts.
- **GitHub Repository:** Manage the connected repository, including creating or renaming it and editing repository details such as its website, description, and topics.
- **Local Git identity:** Set the author name and email used for local commits. This identity is separate from your GitHub sign-in.
- **GitHub App access:** Install the Node Editor GitHub App when repository access is needed, and choose whether GitHub login should be remembered on the current device.

## Built-in creation tools

The Editor includes integrated tools for making more than code.

- **Blockbench:** Open the integrated 3D modeling tool.
- **PhotoCraft Image Editor:** Open the integrated image-editing workspace.
- **SoundCraft DAW:** Open the integrated digital audio workstation.
- **FilmCraft Video Editor:** Open the integrated video-editing workspace.
- **AI Asset Studio:** Generate images with registered image models, manage model downloads and browser caches, and save generated assets into the project.
- **HTML Compilation:** Compile a workspace into a standalone HTML download when the standalone compiler is available.

## AI workspace

The AI workspace can work with project files and development tools, rather than only producing text.

- **Project-aware AI assistant:** Use an AI agent with project context and tools for reading, searching, creating, editing, moving, copying, and deleting project files.
- **Provider and model settings:** Configure available local or remote chat providers and models, and manage provider-specific settings.
- **Permissions and tools:** Control which project and browser actions the assistant can use. Tool access is governed by the configured permissions.
- **Local model cache:** For supported local AI models, inspect browser-cached model files and reuse completed downloads.

## Environment, export, and preferences

Configure how a project runs and how the Editor behaves.

- **Environment Variables:** Define variables exposed as `process.env` to Node.js projects. Import variables, export a `.env` file, or save them with the project. Saving stores values in project files, so do not save secrets in a shared repository.
- **Save Project and Export ZIP:** Save workspace changes and export the project as a ZIP archive.
- **Deployment configuration:** Configure the repository branch, commit, project path, peer-server option, or an external deployment URL where supported by the host.
- **Editor Settings:** Configure auto-save on Run, terminal clearing, replace/delete confirmations, hidden-file visibility, `node_modules` visibility, closed-tab retention, media restoration, and Piskel auto-save.
- **File Picker Settings:** Choose whether file dialogs appear inside the active tab or as an Editor overlay, and whether the workspace picker handles browser uploads and downloads.
- **Browser Settings:** Configure the default tab, search engine, proxy gateways, fallback behavior, URL obscuring, browser-tab restoration, DevTools clearing, XHR logging, and automatic downloads.

## Extensions and embedding

The Editor can be embedded in another page and extended by its host.

- **Host-provided extensions:** An embedding page can load extensions and register custom Editor pages through `EditorExtensionAPI`. The Editor provides workspace APIs, events, built-in tools, and shared theming for integrations.
- **Integration boundaries:** Extensions are supplied by the page embedding the Editor. The Editor does not currently provide its own extension installation or removal marketplace.

## Quick-start workflow

1. Create a project, open a local folder, upload a ZIP, or load a remote project.
2. Use Explorer to open and edit files; use Workspace Search to find code across the project.
3. Select Run or configure the project in Run Configuration, then inspect it in the Browser.
4. Use the Terminal, previews, creative tools, or AI workspace as needed.
5. Save the project, export a ZIP, or use Source Control to commit and push changes.

## Learning resources

The Editor also links to documentation for the technologies commonly used in web and game development:

- **Web and JavaScript:** [MDN Web Docs](https://developer.mozilla.org/en-US/docs/Web), [W3Schools](https://www.w3schools.com/), [JavaScript.info](https://javascript.info/), [Canvas API](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API), and [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API).
- **Graphics and rendering:** [WebGL Fundamentals](https://webglfundamentals.org/), [WebGL2 Fundamentals](https://webgl2fundamentals.org/), [WebGPU Fundamentals](https://webgpufundamentals.org/webgpu/lessons/), [p5.js](https://p5js.org/reference/), [Three.js](https://threejs.org/docs/), [Babylon.js](https://doc.babylonjs.com/), and [PixiJS](https://pixijs.com/8.x/guides).
- **JavaScript, Node.js, and packages:** [Node.js Learn](https://nodejs.org/learn), [Node.js API](https://nodejs.org/api/), [npm](https://docs.npmjs.com/), [Express](https://expressjs.com/en/guide/), [TypeScript](https://www.typescriptlang.org/docs/), and [Socket.IO](https://socket.io/docs/v4/).
- **Game development and physics:** [Phaser](https://www.phaser.io/oss/docs/), [Matter.js](https://brm.io/matter-js/docs/), and [Game Programming Patterns](https://gameprogrammingpatterns.com/contents.html).

The available tools and integrations can vary with the browser, project type, and host page. Features described as conditional above depend on the relevant support being available.
