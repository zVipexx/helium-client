const { initMenu } = require("./menu.js");
const { handleCreate } = require("../handlers/create.js");
const { handleFriends } = require("../handlers/friends.js");
const { handleIngame } = require("../handlers/ingame.js");
const { handleInspect } = require("../handlers/inspect.js");
const { handleInventory } = require("../handlers/inventory.js");
const { handleLobby } = require("../handlers/lobby.js");
const { handleProfile } = require("../handlers/profile.js");
const { handleServers } = require("../handlers/servers.js");
const { handleSettings } = require("../handlers/settings.js");
const { initCSL } = require("../addons/csl.js");
const { initWeaponMods } = require("../addons/weaponmods.js");
const { ipcRenderer } = require("electron");
const fs = require("fs");
const path = require("path");

let settings = ipcRenderer.sendSync("get-settings");

// fix frame pacing

function paceFrames() {
  const nativeRaf = window.requestAnimationFrame.bind(window);
  const callbacks = new Map();
  const { port1, port2 } = new MessageChannel();
  let lastId = 0;
  let scheduled = false;
  let waiting = false;
  let messageSentAt = 0;

  const gl = document.createElement("canvas").getContext("webgl2");
  const pixel = new Uint8Array(4);
  let queued = false;
  if (gl) {
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, gl.createBuffer());
    gl.bufferData(gl.PIXEL_PACK_BUFFER, 4, gl.STREAM_READ);
  }

  const waitForGpu = () => {
    if (queued) gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixel);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.flush();
    queued = true;
  };

  const runFrame = (time) => {
    scheduled = false;
    if (!messageSentAt) {
      messageSentAt = performance.now();
      port2.postMessage(null);
    }
    if (gl) waitForGpu();
    for (const id of [...callbacks.keys()]) {
      const callback = callbacks.get(id);
      callbacks.delete(id);
      try {
        callback?.(time);
      } catch (error) {
        reportError(error);
      }
    }
  };

  port1.onmessage = () => {
    messageSentAt = 0;
    if (!waiting) return;
    waiting = false;
    nativeRaf(runFrame);
  };

  window.requestAnimationFrame = (callback) => {
    callbacks.set(++lastId, callback);
    if (!scheduled) {
      scheduled = true;
      waiting = messageSentAt && performance.now() - messageSentAt > 8;
      if (!waiting) nativeRaf(runFrame);
    }
    return lastId;
  };
  window.cancelAnimationFrame = (id) => callbacks.delete(id);
}

paceFrames();

// force raw input

const lockPointer = Element.prototype.requestPointerLock;
Element.prototype.requestPointerLock = function () {
  return lockPointer.call(this, { unadjustedMovement: true });
};

// fix discord login
if (location.hostname.endsWith("discord.com")) delete window.require;

// helpers

window.waitForElement = (selector, callback) => {
  const start = Date.now();
  let cancelled = false;

  const tryApply = () => {
    if (cancelled) return;
    const el = document.querySelector(selector);
    if (el) return callback(el);
    if (Date.now() - start > 5000) return;
    setTimeout(tryApply, 0);
  };
  setTimeout(tryApply, 0);

  return { cancel: () => { cancelled = true; } };
};

// load user scripts

const scriptsPath = ipcRenderer.sendSync("get-scripts-path");
const scripts = fs.readdirSync(scriptsPath);

scripts.forEach((script) => {
  if (!script.endsWith(".js")) return;
  const scriptPath = path.join(scriptsPath, script);
  try {
    require(scriptPath);
    //prevent users from hiding scripts
    console.log(`${script} loaded`)
  } catch (error) {
    console.error(`${script} could't load:`, error);
  }
})

// preserve console

const originalConsole = {
  log: console.log.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  info: console.info.bind(console),
  trace: console.trace.bind(console),
};

//auto updater

ipcRenderer.on("download-progress", (_, progress) => {
  document.querySelector("#update-installing-modal .progress").style.background = `linear-gradient(90deg, rgb(var(--accent)) ${progress.percent}%, transparent ${progress.percent}%)`
})

ipcRenderer.on("download-error", (_, error) => {
  document.querySelector("#update-installing-modal #info").textContent = `An Error occurred: \n ${error}`
  document.querySelector("#do-not-close").remove();
})

// main stuff

window.addEventListener("DOMContentLoaded", async () => {
  console.log = originalConsole.log;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
  console.info = originalConsole.info;
  console.trace = originalConsole.trace;

  if (!location.hostname.startsWith("kirka.io")) {
    const back = document.createElement("div");
    back.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M20 12H4M4 12L10 18M4 12L10 6" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      BACK TO KIRKA
    `
    back.style = `
      position: absolute;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      bottom: 1rem;
      left: 1rem;
      padding: 1rem;
      background: black;
      color: white;
      cursor: pointer;
      border-radius: 8px;
      font-weight: 600;
    `

    back.addEventListener("click", () => {
      window.location.href = "https://kirka.io";
    })

    document.body.append(back);
  }

  initCSL(settings)
  initWeaponMods(settings);

  const { available, info } = await ipcRenderer.invoke("get-update-details");
  initMenu(available, info);

  const set = (key, data) => {
    const next = JSON.stringify(data);
    if (localStorage.getItem(key) !== next) localStorage.setItem(key, next);
  };

  const fetchAll = async () => {
    const [customizations, clancustomizations, ktiers] = await Promise.all([
      fetch("https://raw.githubusercontent.com/zVipexx/helium-client/refs/heads/main/src/assets/json/badges.json").then((r) => r.json()),
      fetch("https://raw.githubusercontent.com/zVipexx/helium-client/refs/heads/main/src/assets/json/clans.json").then((r) => r.json()),
      fetch("https://ktiers-production.up.railway.app/api/players").then((r) => r.json())
    ]);

    set("customizations", customizations);
    set("clancustomizations", clancustomizations);
    set("ktiers-list", ktiers);
  };
  fetchAll();

  const applyStyles = () => {
    const quickCSS = document.createElement("style");
    quickCSS.id = "helium-quick-css";
    document.head.append(quickCSS);

    const updateCSS = () => {
      if (settings.enable_quick_css && settings.quick_css) quickCSS.innerHTML = settings.quick_css;
      else quickCSS.innerHTML = "";
    }
    updateCSS();

    const styles = document.createElement("style");
    styles.innerHTML = fs.readFileSync(path.join(__dirname, "../assets/css/styles.css"), "utf8");
    document.head.append(styles);

    const configurableStyles = document.createElement("style");
    configurableStyles.id = "helium-configurable-styles";
    document.head.append(configurableStyles);

    const updateStyles = () => {
      const styles = []

      if (settings.menu_animation)
        styles.push(`.helium-menu .menu { transition: transform ${settings.menu_animation_duration}s ease-out, opacity ${settings.menu_animation_duration}s ease-in-out; }
                     .helium-menu { transition: transform ${settings.menu_animation_duration}s, opacity ${settings.menu_animation_duration}s }
                     .helium-menu .restart-now { transition: ${settings.menu_animation_duration}s }
                     .helium-menu .helium-modal { transition: ${settings.menu_animation_duration}s }`);
      if (settings.tab_animation)
        styles.push(`.helium-menu[data-active="true"] .options.fade-in { animation: ${settings.tab_animation_duration}s tab-in ease; }
                     .helium-menu[data-active="true"] .options.fade-out { animation: ${settings.tab_animation_duration}s tab-out ease forwards; }`);
      if (settings.menu_accent_tint)
        styles.push(`.helium-menu .main:after { content: ""; position: absolute; width: 100%; height: 100%; top: 0; pointer-events: none; background: radial-gradient(circle at 60% 120%, rgb(var(--accent), 0.1) 0%, transparent 100%); border-radius: 24px; }`)
      if (settings.menu_blur)
        styles.push(`.helium-menu[data-active="true"] { backdrop-filter: blur(${settings.menu_blur_strength}px) }`);
      if (settings.menu_opacity)
        styles.push(`.helium-menu .sidebar { background: rgba(19, 26, 34, ${settings.menu_opacity / 100}); }
                     .helium-menu .main { background: rgba(15, 21, 27, ${settings.menu_opacity / 100}); }`)
      if (settings.hide_chat)
        styles.push(".desktop-game-interface > #bottom-left > .chat { display: none !important; }")
      if (settings.skip_loading_scene)
        styles.push(".loading-scene { display: none !important; }")
      if (settings.skip_transitions)
        styles.push(".select-regions-cont, .view, .vm--modal { transition: 0s !important; }")
      if (!settings.assists_indicator)
        styles.push(".kill-death .assists { display: none; }")
      if (!settings.hsp_indicator)
        styles.push(".kill-death .hsp { display: none; }")
      if (settings.assists_indicator || settings.obj_indicator || settings.hsp_indicator)
        styles.push(".teammates-widget { margin-top: 1.1rem; }")
      if (settings.colored_killfeed)
        styles.push(`.desktop-game-interface .kill-bar-item { --red-kill: #FF4D42; --blue-kill: #0D6DC6 }`);
      if (!settings.lobby_keybind_reminder)
        styles.push(`#helium-keybind-reminder { display: none }`);

      configurableStyles.innerHTML = styles.join("");
    }
    updateStyles();

    document.addEventListener("helium-settings-changed", (e) => {
      const relevantSettings = [
        "menu_animation",
        "menu_animation_duration",
        "tab_animation",
        "tab_animation_duration",
        "menu_accent_tint",
        "menu_blur",
        "menu_blur_strength",
        "menu_opacity",
        "hide_chat",
        "skip_loading_scene",
        "skip_transitions",
        "lobby_keybind_reminder",
        "assists_indicator",
        "hsp_indicator",
        "colored_killfeed",
      ];
      if (relevantSettings.includes(e.detail.setting)) updateStyles();
      else if (e.detail.setting === "quick_css" || e.detail.setting === "enable_quick_css") updateCSS();
    });
  }

  const quickJoin = (text, spectate) => {
    const regions = ["EU~", "NA~", "ASIA~", "SA~", "OCEANIA~", "INDIA~"];

    const isValidLink = (text) => {
      text = (text || "").trim();
      return text.startsWith("https://kirka.io/") || regions.some((r) => text.startsWith(r));
    };

    if (!isValidLink(text)) {
      document.dispatchEvent(new CustomEvent("custom-notification", { detail: { message: "Not a valid lobby or game link" } }))
      return;
    }

    const joinBtn = document.querySelector("#join-btn");
    if (!joinBtn) return;

    joinBtn.click();
    waitForElement("#join-modal-modal .input", (input) => {
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      if (!spectate) document.querySelector(".btn")?.click();
      else document.querySelector(".btn:last-child")?.click()
    })
  }
  document.addEventListener("quickjoin", ({ detail: d }) => {
    quickJoin(d?.url ?? d, d?.spectate ?? false);
  });

  const customNotification = (data) => {
    const notifElement = document.createElement("div");
    notifElement.classList.add("vue-notification-wrapper");
    notifElement.innerHTML = `
    <div class="alert-default">
      ${data.icon ? `<img src="${data.icon}" style="min-width: 2rem; height: 2rem; margin-right: .9rem;" />` : ""}
      <span style="font-size: 1rem; font-weight: 600; text-align: left;" class="text"></span>
    </div>
    `;
    notifElement.querySelector(".text").textContent = data.message;

    if (typeof data.onclick === "function") notifElement.style.cursor = "pointer";

    const timeout = setTimeout(() => notifElement.remove(), 5000);

    notifElement.addEventListener("click", () => {
      clearTimeout(timeout);
      if (typeof data.onclick === "function") data.onclick();
      notifElement.style.transition = "0.3s ease";
      notifElement.style.opacity = "0";
      setTimeout(() => notifElement.remove(), 300);
    });

    const group = document.getElementsByClassName("vue-notification-group")[0];
    group?.children[0]?.appendChild(notifElement);
  };

  document.addEventListener("custom-notification", (e) => customNotification(e.detail));

  document.addEventListener("helium-settings-changed", () => {
    settings = ipcRenderer.sendSync("get-settings");
    initCSL(settings);
    initWeaponMods(settings);
  })

  // site navigation that cant be filtered by url

  const lobbyObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;

        switch (true) {
          case node.matches(".vm--container"):
            setTimeout(() => {
              if (document.querySelector("div[data-modal='create-modal']")) handleCreate();
              else if (document.querySelector("div[data-modal='settings']")) handleSettings();
            }, 0);
            break;
        }
      });
    }
  })

  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;

        switch (true) {
          case node.matches(".loading-scene"):
            waitForElement(".desktop-game-interface", () => handleIngame());
            break;
          case node.matches(".vm--container"):
            setTimeout(() => {
              if (document.querySelector("div[data-modal='inspect']")) handleInspect();
              else if (document.querySelector("div[data-modal='profile-modal']")) waitForElement(".card.statistics", () => handleProfile());
            }, 0);
            break;
          case node.matches(".interface"):
            lobbyObserver.observe(document.querySelector(".interface"), { childList: true });
            waitForElement(".auth-user .avatar", () => handleLobby());
            break;
        }
      });
    }
  }).observe(document.querySelector("#app"), { childList: true });

  // initial load

  waitForElement(".auth-user .avatar", () => handleLobby());
  lobbyObserver.observe(document.querySelector(".interface"), { childList: true });

  const handleResize = (_, size) => {
    const zoom = Math.min(size[0] / 1920, size[1] / 1080);
    document.body.style.setProperty("--zoom", Math.abs(zoom - 1) <= 0.01 ? "" : zoom)
  };
  handleResize(null, ipcRenderer.sendSync("get-size"));
  ipcRenderer.on("resize", handleResize);

  applyStyles();
})

// url changes

const base_url = "https://kirka.io/";
const handleUrlChange = (_, url) => {
  console.log = originalConsole.log;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
  console.info = originalConsole.info;
  console.trace = originalConsole.trace;

  if (url.startsWith(`${base_url}servers/`)) waitForElement(".servers .list", () => handleServers());
  if (url.startsWith(`${base_url}profile/`)) waitForElement(".card.statistics", () => handleProfile());
  if (url === `${base_url}friends`) waitForElement(".friends .allo", () => handleFriends())
  if (url === `${base_url}inventory`) waitForElement(".inventory .subject", () => handleInventory())
}
handleUrlChange(null, window.location.href)
ipcRenderer.on("url-change", handleUrlChange);
