const { ipcRenderer, nativeImage, webUtils } = require("electron");
const { default_settings } = require("../util/defaults.json")
const { version } = require("../../package.json")
const { pathToFileURL } = require("url");
const path = require("path");
const fs = require("fs");

let settings = ipcRenderer.sendSync("get-settings");
let updateInfo;

const createMenu = () => {
  const menu = document.createElement("div");
  menu.classList.add("helium-menu");
  menu.dataset.active = "false";
  menu.dataset.theme = "glass";
  menu.innerHTML = fs.readFileSync(path.join(__dirname, "../assets/html/menu.html"), "utf8");
  menu.style.setProperty("--accent", hexToRgb(settings.accent_color));

  menu.addEventListener("pointerup", (e) => { if (e.target === menu && settings.outside_closes_menu && !document.querySelector("input:focus") && !document.querySelector("textarea:focus")) toggleMenu(false); });
  menu.querySelector("#close").addEventListener("click", () => toggleMenu(false));

  const menuStyle = document.createElement("style");
  menuStyle.innerHTML = fs.readFileSync(path.join(__dirname, "../assets/css/menu.css"), "utf8");

  document.body.append(menu);
  menu.append(menuStyle);

  setupMenu();
  return menu;
}

// helpers

const writeImage = (image) => navigator.clipboard.write([
  new ClipboardItem({ "image/png": new Blob([image.toPNG()], { type: "image/png" }) })
]);

document.addEventListener("mouseup", (e) => {
  if (!document.querySelector(".helium-menu")) return;

  if (e.button === 3) {
    e.preventDefault();
    e.stopImmediatePropagation();
    navigateBack();
  } else if (e.button === 4) {
    e.preventDefault();
    e.stopImmediatePropagation();
    navigateForward();
  }
}, true);

let visibleTimer;
const toggleMenu = (state) => {
  let menu = document.querySelector(".helium-menu");
  const isActive = menu?.dataset.active === "true";
  const open = state ?? !isActive;

  clearTimeout(visibleTimer);

  const delay = settings.menu_animation ? settings.menu_animation_duration * 1000 : 0;

  if (open) {
    document.exitPointerLock();
    if (!menu) {
      menu = createMenu();
      void menu.offsetWidth;
    }
    menu.dataset.active = "true";
  } else if (menu) {
    menu.dataset.active = "false";
    document.activeElement.blur();
    visibleTimer = setTimeout(() => menu.remove(), delay);
  }

  localStorage.setItem("helium-menu", open);
};

const createModal = (callback) => {
  if (document.querySelector(".helium-modal")) return;

  const backdrop = document.createElement("div");
  backdrop.classList.add("helium-modal-backdrop");
  backdrop.style.animation = `fade-in ${settings.menu_animation_duration}s`
  backdrop.addEventListener("click", () => {
    backdrop.remove();
    modal.remove();
  })

  const modal = document.createElement("div");
  modal.classList.add("helium-modal");
  modal.style.animation = `helium-modal-in ${settings.menu_animation_duration}s`
  modal.addEventListener("click", (e) => {
    if (e.target.closest(".helium-modal-backdrop, #close-modal")) {
      backdrop.remove();
      modal.remove();
    }
  });

  document.querySelector(".helium-menu").append(modal);
  document.querySelector(".helium-menu").append(backdrop);
  callback?.(modal);
  return modal;
}

const hexToRgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
};

const soundCache = {};
const lastPlayed = {};
const playSound = (sound, requires) => {
  if (!settings.ui_sounds || !settings[requires]) return;

  const now = performance.now();
  if (now - (lastPlayed[sound] ?? 0) < 25) return;
  lastPlayed[sound] = now;

  soundCache[sound] ??= ipcRenderer.sendSync("get-sound", sound);
  if (!soundCache[sound]) return
  const audio = new Audio(soundCache[sound]);
  audio.volume = Math.min(1, Math.max(0, settings.ui_sounds_volume / 100));
  audio.play()
};

const clearFade = (el) => {
  clearTimeout(el.fadeTimeout);
  el.classList.remove("fade-in", "fade-out");
};

const startFade = (el, cls) => {
  clearFade(el);
  void el.offsetWidth;
  el.classList.add(cls);
  if (settings.tab_animation) el.fadeTimeout = setTimeout(() => el.classList.remove(cls), settings.tab_animation_duration * 1000);
  else el.classList.remove(cls);
};

const restartInitial = JSON.parse(sessionStorage.getItem("restartInitial") || "{}");
const updateRestartButton = () => {
  sessionStorage.setItem("restartInitial", JSON.stringify(restartInitial));
  const pending = Object.keys(restartInitial).some((k) => settings[k] !== restartInitial[k]);
  document.querySelector(".restart-now").style.display = pending ? "flex" : "none";
};

const navigateBack = () => {
  const menu = document.querySelector(".helium-menu");
  let history = JSON.parse(sessionStorage.getItem("helium-navigation-history") || "[]");
  let index = Number(sessionStorage.getItem("helium-navigation-index") || 0);

  if (index <= 0) return;

  index--;
  sessionStorage.setItem("helium-navigation-index", index);
  handleTabChange(menu.querySelector(`.tab[data-tab="${history[index]}"]`));
  updateNavButtons();
}

const navigateForward = () => {
  const menu = document.querySelector(".helium-menu");
  let history = JSON.parse(sessionStorage.getItem("helium-navigation-history") || "[]");
  let index = Number(sessionStorage.getItem("helium-navigation-index") || 0);

  if (index >= history.length - 1) return;

  index++;
  sessionStorage.setItem("helium-navigation-index", index);
  handleTabChange(menu.querySelector(`.tab[data-tab="${history[index]}"]`));
  updateNavButtons();
}

const updateNavButtons = () => {
  const backBtn = document.querySelector(".menu .navbar #back");
  const forwardBtn = document.querySelector(".menu .navbar #forward");

  const history = JSON.parse(sessionStorage.getItem("helium-navigation-history") || "[]");
  const index = Number(sessionStorage.getItem("helium-navigation-index") || 0);

  backBtn.classList.toggle("disabled", index <= 0);
  forwardBtn.classList.toggle("disabled", index >= history.length - 1 || history.length === 0);
};

// handlers

const handleUpdateAvailable = (updateInfo) => {
  const update = document.querySelector(".menu .update");
  update.classList.add("available");
  update.dataset.title = "Update available!";
  update.addEventListener("click", () => {
    createModal((modal) => {
      modal.id = "update-modal";
      modal.innerHTML = `
        <div class="wrapper spaced header">
          <span>Update Helium</span>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" class="button" id="close-modal">
            <path d="M17 7L7 17M7 7L17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <div class="wrapper content">
          <div class="changelog">
            <div class="wrapper spaced">
              <span>Helium v${version} -> v${updateInfo?.version}</span>
              <span id="date">Released on: ${new Date(updateInfo?.releaseDate).toLocaleDateString()}</span>
            </div>
            <div class="details">${(Array.isArray(updateInfo?.releaseNotes) ? updateInfo?.releaseNotes : String(updateInfo?.releaseNotes ?? "").split("\n")).map(l => l.replace(/<[^>]*>/g, "").trim().replace(/^[-*]\s+/, "")).filter(Boolean).map(l => `<div class="change">${l}</div>`).join("")}</div>
          </div>
        </div>
        <div class="wrapper spaced footer">
          <span>Currently expected to only work on Windows</span>
          <div class="wrapper" id="btns">
            <div class="wrapper button" id="close-modal">
              Cancel
            </div>
            <div class="wrapper button filled confirm" id="install">
              Install v${updateInfo?.version}
            </div>
          </div>
        </div>
      `

      handleConfirmation(modal.querySelector("#install"));
      playSound("button", "click_sounds");

      modal.querySelector("#install").addEventListener("click", () => {
        modal.remove();
        document.querySelector(".helium-modal-backdrop").remove();
        playSound("button", "click_sounds");
        createModal((modal2) => {
          document.querySelector(".helium-modal-backdrop").style.animation = "";
          const style = document.createElement("style");
          style.id = "do-not-close";
          style.innerHTML = "* { pointer-events: none !important }"
          document.body.append(style);

          window.addEventListener("keydown", (e) => {
            if (!document.querySelector("#do-not-close")) return;
            e.stopImmediatePropagation();
            e.preventDefault();
          }, true)

          modal2.id = "update-installing-modal";
          modal2.innerHTML = `
            <div class="wrapper column header">
              <span>Update Installing</span>
            </div>
            <div class="progress"></div>
            <span id="info">The Client will automatically restart once the download is complete</span>
          `

          ipcRenderer.send("download-update");
        })
      })
    });
  })
}

const handleHotkeys = () => {
  document.addEventListener("keydown", (e) => {
    const menu = document.querySelector(".helium-menu");
    if (!menu || e.code === settings.menu_keybind || !settings.instant_search || document.querySelector("input:focus, textarea:focus") || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    menu.querySelector(".search").focus();
  })

  document.addEventListener("keydown", async (e) => {
    if (document.querySelector(".menu .keybind.active")) return;
    switch (e.code) {
      case settings.menu_keybind:
        toggleMenu();
        break;

      case settings.screenshot_keybind:
        const dataURL = await ipcRenderer.invoke("screenshot");
        await writeImage(nativeImage.createFromDataURL(dataURL));
        document.dispatchEvent(new CustomEvent("custom-notification", { detail: { message: "Screenshot copied to clipboard!", icon: dataURL } }));
        break;

      case settings.reload_keybind:
        if (document.querySelector(".desktop-game-interface")) break;
        ipcRenderer.send("reload");
        break;

      case settings.restart_keybind:
        ipcRenderer.send("restart");
        break;

      case settings.fullscreen_keybind:
        ipcRenderer.send("toggle-fullscreen");
        break;

      case settings.devtools_keybind:
        ipcRenderer.send("toggle-devtools");
        break;

      case "AltLeft":
        document.addEventListener("keydown", (e) => {
          if (e.code === "F4") ipcRenderer.send("quit");
        }, { once: true })
        break;

      case "Escape":
        document.activeElement.blur();
        document.querySelectorAll(".helium-modal, .helium-modal-backdrop").forEach((el) => el.remove());
        break;
    }
  });
}

const handleKeybinds = () => {
  document.querySelectorAll(".menu .keybind").forEach((keybind) => {
    const setting = keybind.dataset.setting
    keybind.textContent = settings[setting];
    keybind.addEventListener("click", () => {
      if (document.querySelector(".keybind.active")) return;
      keybind.classList.add("active");
      keybind.textContent = "Press a key..."

      const keyHandler = (e) => {
        e.preventDefault();
        finish(e.code);
      };

      const mouseHandler = (e) => {
        e.preventDefault();
        e.stopPropagation();
        finish(`Mouse${e.button}`);
      };

      const finish = (newKey) => {
        document.removeEventListener("keydown", keyHandler);
        document.removeEventListener("mousedown", mouseHandler, true);
        keybind.textContent = newKey;
        ipcRenderer.send("update-setting", setting, newKey)
        settings = ipcRenderer.sendSync("get-settings");
        keybind.classList.remove("active");
        document.dispatchEvent(new CustomEvent("helium-settings-changed", { detail: { setting, newKey } }));
      };

      document.addEventListener("keydown", keyHandler);
      if (setting === "custom_inspect_keybind") document.addEventListener("mousedown", mouseHandler, true);
    })
  })
}

const handleMenuInputChange = (input, commit = true) => {
  const setting = input.dataset.setting;
  const type = input.type;

  const value = type === "checkbox" ? input.checked
    : type === "range" || type === "number" ? Number(input.value)
      : input.value;

  if (input.classList.contains("requires-restart") && !(setting in restartInitial)) {
    restartInitial[setting] = settings[setting];
  }

  settings[setting] = value;

  if (input.classList.contains("requires-restart")) updateRestartButton();

  playSound("button", "click_sounds");
  if (commit) ipcRenderer.send("update-setting", setting, value);
  document.dispatchEvent(new CustomEvent("helium-settings-changed", { detail: { setting, value } }));
};

const handleMenuInputChanges = () => {
  const inputs = document.querySelectorAll(".menu input[data-setting]:not([type='text'])");
  inputs.forEach((input) => {
    input.addEventListener("input", () => handleMenuInputChange(input, input.type !== "color"));

    if (input.type === "color") input.addEventListener("change", () => handleMenuInputChange(input, true));

    if (input.type === "range") {
      input.addEventListener("update", () => {
        const min = Number(input.min);
        const max = Number(input.max);
        const val = Number(input.value);
        const pct = ((val - min) / (max - min)) * 100;
        input.style.setProperty("--v", pct);
      })
    }
  });

  const textInputs = document.querySelectorAll(".menu input[data-setting][type='text'], .menu textarea[data-setting]");
  textInputs.forEach((el) => {
    el.addEventListener("change", () => handleMenuInputChange(el));
  });
};

const handleMenuSelectChange = (select) => {
  const setting = select.dataset.setting;
  const value = select.value;
  settings[setting] = value;

  playSound("button", "click_sounds");
  ipcRenderer.send("update-setting", setting, value);
  document.dispatchEvent(new CustomEvent("helium-settings-changed", { detail: { setting, value } }));
}

const handleMenuSelectChanges = () => {
  const selects = document.querySelectorAll(".menu select[data-setting]");
  selects.forEach((select) => {
    select.addEventListener("change", () => handleMenuSelectChange(select));
  });
}

const handleButtons = () => {
  const restartNow = document.querySelector(".helium-menu #restart");
  restartNow.addEventListener("click", () => {
    ipcRenderer.send("restart");
  })

  const clearKeybind = document.querySelectorAll(".menu .clear-keybind")
  clearKeybind.forEach((btn) => {
    const setting = btn.nextElementSibling.dataset.setting;
    btn.addEventListener("click", () => {
      settings[setting] = "None";
      ipcRenderer.send("update-setting", setting, "None");
      btn.nextElementSibling.textContent = "None";
    })
  })

  const openCSSFolder = document.querySelector(".menu #open-css-folder");
  openCSSFolder.addEventListener("click", () => {
    ipcRenderer.send("open", ipcRenderer.sendSync("get-css-path"))
  })

  const addCSSButton = document.querySelector(".menu #add-css");
  addCSSButton.addEventListener("click", () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".css";
    input.style.display = "none";

    input.addEventListener("change", () => {
      const file = input.files[0];
      if (!file) return;

      const cssDir = ipcRenderer.sendSync("get-css-path");
      const destPath = path.join(cssDir, file.name);
      fs.copyFileSync(webUtils.getPathForFile(file), destPath);

      addCSS(file.name);
      input.remove();
    });

    document.body.append(input);
    input.click();
  });
  addCSSButton.addEventListener("dragover", (e) => {
    e.preventDefault();
    const items = Array.from(e.dataTransfer.items);
    const isCSS = items.some((item) => item.kind === "file" && item.type === "text/css");

    if (isCSS) {
      addCSSButton.classList.add("dragover");
      addCSSButton.textContent = "Drop File";
    } else {
      addCSSButton.classList.add("dragover");
      addCSSButton.textContent = "Not a .css file";
    }
  })
  addCSSButton.addEventListener("dragleave", () => {
    addCSSButton.classList.remove("dragover");
    addCSSButton.innerHTML = "Add CSS <span class='description'>Or drag and drop</span>";
  })
  addCSSButton.addEventListener("drop", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    addCSSButton.classList.remove("dragover");
    addCSSButton.innerHTML = "Add CSS <span class='description'>Or drag and drop</span>";

    const cssFolder = ipcRenderer.sendSync("get-css-path");

    for (const file of Array.from(e.dataTransfer.files)) {
      if (!file.name.toLowerCase().endsWith(".css")) continue;

      try {
        const base = file.name.slice(0, -4);
        let fileName = file.name;
        let i = 1;
        while (fs.existsSync(path.join(cssFolder, fileName))) {
          fileName = `${base} (${i++}).css`;
        }

        const contents = await file.text();
        fs.writeFileSync(path.join(cssFolder, fileName), contents, "utf-8");

        addCSS(fileName);
      } catch (err) {
        alert(`failed to add css: ${err.message}`);
      }
    }
  });

  let openedfromback = false;
  const clientSettings = document.querySelector(".menu #client-settings");
  clientSettings.addEventListener("click", () => {
    createModal((modal) => {
      if (openedfromback) document.querySelector(".helium-modal-backdrop").style.animation = "";
      modal.style.width = "600px"
      modal.innerHTML = `
        <div class="wrapper spaced header">
          <span>Client Settings</span>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" class="button" id="close-modal">
            <path d="M17 7L7 17M7 7L17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <div class="settings">
          <div class="setting">
            <div class="wrapper">
              Uncapped FPS
              <span class="description">Disables the Frame Rate Limit</span>
            </div>
            <div class="checkbox">
              <input type="checkbox" id="uncapped_fps" data-setting="uncapped_fps" class="requires-restart">
              <label for="uncapped_fps"></label>
            </div>
          </div>
          <div class="setting">
            <div class="wrapper">
              In Process GPU
              <span class="description">Only enable for compatibility issues. Doesn't increase FPS.</span>
            </div>
            <div class="checkbox">
              <input type="checkbox" id="in_process_gpu" data-setting="in_process_gpu" class="requires-restart">
              <label for="in_process_gpu"></label>
            </div>
          </div>
          <div class="setting">
            <div class="wrapper">
              Discord Activity
              <span class="description">Display your activity as Discord Rich Presence</span>
            </div>
            <div class="checkbox">
              <input type="checkbox" id="discord_rpc" data-setting="discord_rpc" class="requires-restart">
              <label for="discord_rpc"></label>
            </div>
          </div>
        </div>
        <div class="settings-btns">
          <div class="wrapper button" id="export-settings">Export Settings</div>
          <div class="wrapper button" id="import-settings">Import Settings</div>
          <div class="wrapper button" id="reset-settings">Reset Settings</div>
        </div>
      `

      modal.querySelectorAll("input[data-setting]").forEach((input) => {
        input.checked = settings[input.dataset.setting];
        input.addEventListener("input", () => handleMenuInputChange(input));
      });

      const exportSettings = modal.querySelector("#export-settings");
      exportSettings.addEventListener("click", () => {
        modal.remove();
        document.querySelector(".helium-modal-backdrop").remove();
        createModal((modal2) => {
          document.querySelector(".helium-modal-backdrop").style.animation = "";
          modal2.style.width = "600px"
          modal2.innerHTML = `
            <div class="wrapper spaced header">
              <span>Export Settings</span>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" class="button" id="close-modal">
                <path d="M17 7L7 17M7 7L17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>
            <div class="wrapper content">
              <textarea readonly></textarea>
            </div>
            <div class="wrapper spaced footer">
              <div class="wrapper button" id="back-modal">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M20 12H4M4 12L10 18M4 12L10 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                Back
              </div>
              <div class="wrapper" id="btns">
                <div class="wrapper button" id="close-modal">
                  Cancel
                </div>
                <div class="wrapper button filled" id="copy-settings">
                  Copy
                </div>
              </div>
            </div>
          `

          modal2.querySelector("textarea").value = JSON.stringify(settings, null, 1);

          const copy = modal2.querySelector("#copy-settings");
          copy.addEventListener("click", () => {
            copy.textContent = "Copied!"
            copy.style.pointerEvents = "none";
            navigator.clipboard.writeText(JSON.stringify(settings))
            setTimeout(() => {
              copy.textContent = "Copy";
              copy.style.pointerEvents = "auto";
            }, 1500)
            playSound("button", "click_sounds");
          })

          const back = modal2.querySelector("#back-modal");
          back.addEventListener("click", () => {
            modal2.remove();
            document.querySelector(".helium-modal-backdrop").remove();
            openedfromback = true;
            clientSettings.dispatchEvent(new Event("click"));
            openedfromback = false;
          })

          playSound("button", "click_sounds");
        });
      });

      const importSettings = modal.querySelector("#import-settings");
      importSettings.addEventListener("click", () => {
        modal.remove();
        document.querySelector(".helium-modal-backdrop").remove();
        createModal((modal2) => {
          document.querySelector(".helium-modal-backdrop").style.animation = "";
          modal2.style.width = "600px"
          modal2.innerHTML = `
            <div class="wrapper spaced header">
              <span>Import Settings</span>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" class="button" id="close-modal">
                <path d="M17 7L7 17M7 7L17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>
            <div class="wrapper content">
              <textarea placeholder="Paste settings here"></textarea>
            </div>
            <div class="wrapper spaced footer">
              <div class="wrapper button" id="back-modal">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M20 12H4M4 12L10 18M4 12L10 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                Back
              </div>
              <div class="wrapper" id="btns">
                <div class="wrapper button" id="close-modal">
                  Cancel
                </div>
                <div class="wrapper button filled" id="import-settings">
                  Import
                </div>
              </div>
            </div>
          `

          const importSettings = modal2.querySelector("#import-settings");
          importSettings.addEventListener("click", () => {
            if (!modal2.querySelector("textarea").value) return;

            try {
              const newSettings = JSON.parse(modal2.querySelector("textarea").value);

              for (const key in newSettings) {
                settings[key] = newSettings[key];
                const value = newSettings[key];
                ipcRenderer.send("update-setting", key, value)
                document.dispatchEvent(new CustomEvent("helium-settings-changed", { detail: { setting: key, value: value } }));

                const inputs = document.querySelectorAll(`.menu input[data-setting=${key}]`);
                inputs.forEach((input) => {
                  const type = input.type;

                  if (type === "checkbox") input.checked = value;
                  else input.value = value;

                  const update = () => {
                    const min = Number(input.min);
                    const max = Number(input.max);
                    const val = Number(input.value);
                    const pct = ((val - min) / (max - min)) * 100;
                    input.style.setProperty("--v", pct);
                  };

                  if (type === "range") update();
                })

                const keybind = document.querySelector(`.keybind[data-setting=${key}]`);
                if (keybind) keybind.textContent = value;

                const select = document.querySelector(`select[data-setting=${key}]`);
                if (select) select.value = value;
              }
            } catch (error) {
              alert(error);
            }

            importSettings.textContent = "Imported!"
            importSettings.style.pointerEvents = "none";
            setTimeout(() => {
              importSettings.textContent = "Import";
              importSettings.style.pointerEvents = "auto";
            }, 1500)
            playSound("button", "click_sounds");
          })

          const back = modal2.querySelector("#back-modal");
          back.addEventListener("click", () => {
            modal2.remove();
            document.querySelector(".helium-modal-backdrop").remove();
            openedfromback = true;
            clientSettings.dispatchEvent(new Event("click"));
            openedfromback = false;
          })

          playSound("button", "click_sounds");
        });
      });

      const resetSettings = modal.querySelector("#reset-settings");
      resetSettings.addEventListener("click", () => {
        modal.remove();
        document.querySelector(".helium-modal-backdrop").remove();
        createModal((modal2) => {
          document.querySelector(".helium-modal-backdrop").style.animation = "";
          modal2.style.width = "600px"
          modal2.innerHTML = `
            <div class="wrapper spaced header">
              <span>Reset Settings</span>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" class="button" id="close-modal">
                <path d="M17 7L7 17M7 7L17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>
            <div class="wrapper content">
              <span style="color: rgb(178, 120, 62)">This action cannot be undone</span>
            </div>
            <div class="wrapper spaced footer">
              <div class="wrapper button" id="back-modal">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M20 12H4M4 12L10 18M4 12L10 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                Back
              </div>
              <div class="wrapper" id="btns">
                <div class="wrapper button" id="close-modal">
                  Cancel
                </div>
                <div class="wrapper button filled confirm" id="reset-settings">
                  Reset
                </div>
              </div>
            </div>
          `

          const reset = modal2.querySelector("#reset-settings");
          handleConfirmation(reset);
          reset.addEventListener("click", () => {
            settings = ipcRenderer.sendSync("reset-settings");
            for (const key in settings) {
              const value = settings[key];
              document.dispatchEvent(new CustomEvent("helium-settings-changed", { detail: { setting: key, value: value } }));

              const inputs = document.querySelectorAll(`.menu input[data-setting=${key}]`);
              inputs.forEach((input) => {
                const type = input.type;

                if (type === "checkbox") input.checked = value;
                else input.value = value;

                const update = () => {
                  const min = Number(input.min);
                  const max = Number(input.max);
                  const val = Number(input.value);
                  const pct = ((val - min) / (max - min)) * 100;
                  input.style.setProperty("--v", pct);
                };

                if (type === "range") update();
              })

              const keybind = document.querySelector(`.keybind[data-setting=${key}]`);
              if (keybind) keybind.textContent = value;

              const select = document.querySelector(`select[data-setting=${key}]`);
              if (select) select.value = value;
            }

            reset.textContent = "Done!"
            reset.style.pointerEvents = "none";
            setTimeout(() => {
              reset.textContent = "Reset";
              reset.style.pointerEvents = "auto";
            }, 1500)
            playSound("button", "click_sounds");
          });

          const back = modal2.querySelector("#back-modal");
          back.addEventListener("click", () => {
            modal2.remove();
            document.querySelector(".helium-modal-backdrop").remove();
            openedfromback = true;
            clientSettings.dispatchEvent(new Event("click"));
            openedfromback = false;
          })

          playSound("button", "click_sounds");
        });
      });
    })
    playSound("button", "click_sounds");
  })

  const addFolderButton = document.querySelector(".menu #add-folder");
  addFolderButton.addEventListener("click", () => {
    const list = document.querySelector(".menu .fx-list");

    let n = list.children.length;
    while (document.getElementById(`Folder ${n}`)) {
      n++;
    }

    addFolder(`Folder ${n}`);
    list.lastElementChild.click();
    document.getElementById(`Folder ${n}`).querySelector("input").select();
    playSound("button", "click_sounds");
  });
}

const handleInputs = () => {
  const cssUrl = document.querySelector(".menu #css-url");
  cssUrl.addEventListener("change", async () => {
    let value = cssUrl.value.trim();
    if (!value) return;

    if (!value.endsWith(".css")) {
      cssUrl.style.border = "2px solid rgb(255, 0, 0, .3)";
      setTimeout(() => cssUrl.style.border = "2px solid rgb(var(--border))", 1000)
      return;
    }

    const setting = "css_url";

    try {
      const response = await fetch(value);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const cssText = await response.text();

      const cssDir = ipcRenderer.sendSync("get-css-path");
      const name = path.basename(new URL(value).pathname);
      const destPath = path.join(cssDir, name);
      fs.writeFileSync(destPath, cssText);

      addCSS(name);

      value = "";
      cssUrl.value = value;
      settings[setting] = value;
      ipcRenderer.send("update-setting", setting, value);
    } catch (error) {
      cssUrl.style.border = "2px solid rgb(255, 0, 0, .3)";
      setTimeout(() => cssUrl.style.border = "2px solid rgb(var(--border))", 1000)
    }
  })
}

const handleConfirmations = () => document.querySelectorAll(".helium-menu .confirm").forEach((btn) => {
  handleConfirmation(btn);
});

const confirmationTime = 1000;
const handleConfirmation = (btn) => {
  let timer = null;

  btn.addEventListener("click", (e) => {
    if (!settings.hold_to_confirm) return;
    if (btn.classList.contains("confirmed")) {
      btn.classList.remove("confirmed");
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true)

  const start = () => {
    if (timer || !settings.hold_to_confirm) return;
    btn.classList.add("holding");
    timer = setTimeout(() => {
      timer = null;
      btn.classList.add("confirmed");
    }, confirmationTime);
  };

  const stop = () => {
    clearTimeout(timer);
    timer = null;
    btn.classList.remove("holding");
  };

  const reset = () => {
    stop();
    btn.classList.remove("confirmed");
  };

  btn.addEventListener("pointerdown", (e) => { if (e.button === 0) start(); });

  btn.addEventListener("pointerup", () => {
    stop();
    setTimeout(() => btn.classList.remove("confirmed"), 100);
  });

  ["pointerleave", "pointercancel"].forEach((t) => btn.addEventListener(t, reset));
}

const handleDropdowns = () => {
  const state = JSON.parse(localStorage.getItem("helium-dropdowns") || "{}");

  document.querySelectorAll(".menu .dropdown").forEach(d => {
    const top = d.querySelector(".top");

    const apply = (open, instant) => {
      d.classList.toggle("active", open);
      d.open = open;

      [...d.children].forEach((c, i) => {
        const delay = Math.max(0, (i - 1) * 40);

        if (instant) {
          if (c === top) return;
          c.classList.remove("open");
          c.style.display = open ? "flex" : "none";
          return;
        }

        if (open) {
          setTimeout(() => {
            if (d.open !== open) return;
            c.classList.remove("gone");
            if (c !== top) c.style.display = "flex";
            c.classList.add("open");
            setTimeout(() => c.classList.remove("open"), 10);
          }, delay);
        } else {
          if (c === top) return;
          setTimeout(() => {
            if (d.open !== open) return;
            c.classList.add("open");
            setTimeout(() => {
              if (d.open !== open) return;
              c.style.display = "none";
              c.classList.remove("open");
            }, 200);
          }, delay);
        }
      });
    };

    apply(state[d.id] ?? true, true);
    top.addEventListener("click", () => {
      apply(state[d.id] = !d.classList.contains("active"));
      localStorage.setItem("helium-dropdowns", JSON.stringify(state));
    });
  });
};

const handleThemes = () => document.querySelectorAll(".menu .theme:not(.disabled)").forEach((theme) => {
  theme.addEventListener("click", () => {
    if (theme.classList.contains("active")) return;
    document.querySelector(".menu .theme.active").classList.remove("active");
    theme.classList.add("active");
    playSound("interface", "click_sounds");
  })
})

const handleNavbar = () => {
  const menu = document.querySelector(".helium-menu");
  let active = menu.querySelector(".tab.active").textContent.trim();
  const noResults = menu.querySelector(".no-results");

  const title = menu.querySelector(".navbar .title")

  const updateNavbar = () => {
    active = menu.querySelector(".tab.active").textContent.trim();
    if (!search.value) noResults.style.display = "none";

    if (!settings.instant_search) search.placeholder = `Search ${active.toLowerCase()}...`
    else search.placeholder = "Type to search...";

    title.textContent = active;
  }

  const checkForResults = () => {
    const raw = search.value.trim();
    const query = raw.toLowerCase();
    let matches = 0;

    document.querySelectorAll(".menu .options.active .option").forEach((option) => {
      const input = option.querySelector('input:not([type="checkbox"])');
      const isMatch = option.textContent.toLowerCase().includes(query) || (input?.value.toLowerCase().includes(query) ?? false);

      option.classList.toggle("search-hidden", !isMatch);
      option.dataset.match = isMatch;
      if (isMatch) matches++;
    });

    document.querySelectorAll(".menu .options.active .option-group").forEach((group) => {
      const hasMatch = group.querySelector('.option[data-match="true"]') !== null;
      group.classList.toggle("search-hidden", !hasMatch);
    });

    noResults.textContent = `No results for "${raw}"`;
    noResults.style.display = matches ? "none" : "flex";

    updateNavbar();
  };

  const search = document.querySelector(".menu .navbar .search");
  search.addEventListener("input", () => {
    checkForResults();
  });

  document.addEventListener("helium-tab-changed", () => {
    updateNavbar();
    checkForResults();
  });

  const backBtn = document.querySelector(".menu .navbar #back");
  backBtn.addEventListener("click", () => {
    navigateBack();
    playSound("button", "click_sounds");
  })

  const forwardBtn = document.querySelector(".menu .navbar #forward");
  forwardBtn.addEventListener("click", () => {
    navigateForward();
    playSound("button", "click_sounds");
  })
}

const handleTabs = () => {
  document.querySelectorAll(".menu .tab").forEach((tab) => tab.addEventListener("click", () => {
    handleTabChange(tab)
    playSound("button", "click_sounds");
  }))
}

handleTabChange = (tab, hideFade) => {
  const tabName = tab.dataset.tab;
  const active = document.querySelector(".menu .tab.active");
  if (hideFade) active.style.transition = "0s";
  else active.style.transition = "box-shadow 0.2s, color 0.2s, background 0.2s";
  active.classList.remove("active");
  tab.classList.add("active");
  localStorage.setItem("helium-active-tab", tabName);

  let history = JSON.parse(sessionStorage.getItem("helium-navigation-history") || "[]");
  let index = Number(sessionStorage.getItem("helium-navigation-index") || 0);

  if (history[index] !== tabName) {
    if (index < history.length - 1) history.splice(index + 1);
    history.push(tabName);
    index = history.length - 1;
    sessionStorage.setItem("helium-navigation-history", JSON.stringify(history));
    sessionStorage.setItem("helium-navigation-index", index);
  }

  const fadeFrom = document.querySelector(".menu .options.active");
  const fadeTo = document.querySelector(`.menu #${tabName}-options`);

  document.querySelectorAll(".menu .options").forEach(clearFade);

  fadeFrom.classList.remove("active");
  if (!hideFade) startFade(fadeFrom, "fade-out");
  fadeTo.classList.add("active");
  if (!hideFade) startFade(fadeTo, "fade-in");

  document.dispatchEvent(new Event("helium-tab-changed", { bubbles: true }));
  updateNavButtons();
}

const updateDependent = (option) => {
  const dependency = option.dataset.requires;
  const d = document.querySelector(`.menu [data-setting="${dependency}"]`);
  let dd = d?.closest(".option");
  const ddd = dd?.dataset.requires;
  option.classList.remove("disabled");
  if (!settings[dependency] || (ddd && !settings[ddd])) option.classList.add("disabled");

  const value = option.dataset.value;
  if (!value) return;
  option.classList.remove("disabled");
  const isBool = value === "true" || value === "false";
  const expected = isBool ? value === "true" : value;
  if (settings[dependency] !== expected || (ddd && !settings[ddd])) option.classList.add("disabled");
}

const updateDependents = () => document.querySelectorAll(".menu [data-requires]").forEach((dependent) => {
  updateDependent(dependent);
});

const handleLinkedInputs = () => {
  const groups = {};
  document.querySelectorAll(".menu input[data-setting]").forEach((input) => {
    (groups[input.dataset.setting] ??= []).push(input);
  });

  Object.entries(groups).forEach(([setting, inputs]) => {
    if (inputs.length < 2) return;
    inputs.forEach((input) => {
      input.addEventListener("input", () => {
        inputs.forEach((other) => {
          if (other === input) return;
          other.value = input.value;
          if (other.type === "range") other.dispatchEvent(new Event("update"));
        });
      });
    });
  });
};

const syncAllCSS = () => {
  const cssList = document.querySelector(".menu #css-list");
  const checkboxes = cssList.querySelectorAll("input[type='checkbox']");

  checkboxes.forEach(checkbox => {
    const rawCSS = checkbox.dataset.rawCss;
    const style = document.getElementById(`user-css-${rawCSS}`);
    if (!style) return;

    if (settings.enable_css && checkbox.checked) {
      const cssPath = path.join(ipcRenderer.sendSync("get-css-path"), rawCSS);
      style.textContent = fs.readFileSync(cssPath, "utf-8");
    } else {
      style.textContent = "";
    }
  });
};

const getCSSStyle = (rawCSS) => {
  let style = document.getElementById(`user-css-${rawCSS}`);
  if (style) return style;

  style = document.createElement("style");
  style.id = `user-css-${rawCSS}`
  document.head.append(style);

  const states = JSON.parse(localStorage.getItem("helium-css-states") || "{}");
  if (states[rawCSS] && settings.enable_css) {
    style.textContent = fs.readFileSync(path.join(ipcRenderer.sendSync("get-css-path"), rawCSS), "utf-8");
  }
  return style;
}

const addCSS = (rawCSS) => {
  const cssList = document.querySelector(".menu #css-list");
  const rawName = rawCSS.slice(0, -4)

  const existingInputs = cssList.querySelectorAll("input[type='text']");
  for (let input of existingInputs) {
    if (input.value.trim() === rawName) return;
  }

  const cssFolder = ipcRenderer.sendSync("get-css-path");
  let cssPath = path.join(cssFolder, rawCSS);

  const css = document.createElement("div");
  css.innerHTML = `
    <div class="option" data-requires="enable_css">
      <div class="wrapper row">
        <input type="text" value="${rawName}">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" class="open-css hover" data-title="Open CSS">
          <path d="M21 9L21 3M21 3H15M21 3L13 11M10 5H7.8C6.11984 5 5.27976 5 4.63803 5.32698C4.07354 5.6146 3.6146 6.07354 3.32698 6.63803C3 7.27976 3 8.11984 3 9.8V16.2C3 17.8802 3 18.7202 3.32698 19.362C3.6146 19.9265 4.07354 20.3854 4.63803 20.673C5.27976 21 6.11984 21 7.8 21H14.2C15.8802 21 16.7202 21 17.362 20.673C17.9265 20.3854 18.3854 19.9265 18.673 19.362C19 18.7202 19 17.8802 19 16.2V14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </div>
      <div class="wrapper row">
        <div class="checkbox">
          <input type="checkbox" id="css-${rawName}">
          <label for="css-${rawName}"></label>
        </div>
        <div class="wrapper button empty confirm delete-css">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" class="button">
            <path d="M16 6V5.2C16 4.0799 16 3.51984 15.782 3.09202C15.5903 2.71569 15.2843 2.40973 14.908 2.21799C14.4802 2 13.9201 2 12.8 2H11.2C10.0799 2 9.51984 2 9.09202 2.21799C8.71569 2.40973 8.40973 2.71569 8.21799 3.09202C8 3.51984 8 4.0799 8 5.2V6M10 11.5V16.5M14 11.5V16.5M3 6H21M19 6V17.2C19 18.8802 19 19.7202 18.673 20.362C18.3854 20.9265 17.9265 21.3854 17.362 21.673C16.7202 22 15.8802 22 14.2 22H9.8C8.11984 22 7.27976 22 6.63803 21.673C6.07354 21.3854 5.6146 20.9265 5.32698 20.362C5 19.7202 5 18.8802 5 17.2V6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
      </div>
    </div>
  `
  updateDependent(css.querySelector(".option"))

  // apply css

  const style = getCSSStyle(rawCSS);

  // buttons

  const openCSS = css.querySelector(".open-css");
  openCSS.addEventListener("click", () => {
    ipcRenderer.send("open", cssPath);
    playSound("button", "click_sounds");
  })

  const deleteCSS = css.querySelector(".delete-css");
  handleConfirmation(deleteCSS);
  deleteCSS.addEventListener("click", () => {
    try {
      fs.unlinkSync(cssPath);
      css.classList.add("gone");
      const states = JSON.parse(localStorage.getItem("helium-css-states") || "{}");
      delete states[rawCSS];
      localStorage.setItem("helium-css-states", JSON.stringify(states));

      setTimeout(() => {
        css.remove();
        style.remove();
      }, 200)
    } catch (err) {
      alert(`failed to delete css: ${err}`)
    }
  })

  // name change

  const name = css.querySelector("input[type='text']");
  name.addEventListener("change", () => {
    const newName = name.value.trim();
    if (!newName || newName === rawName) {
      name.value = rawName;
      return;
    }

    const newRawCss = `${newName}.css`;
    const newCssPath = path.join(ipcRenderer.sendSync("get-css-path"), newRawCss);

    if (fs.existsSync(newCssPath)) {
      alert(`${newName} is already taken`);
      name.value = rawName;
      return;
    }

    try {
      fs.renameSync(cssPath, newCssPath);

      style.id = `user-css-${newRawCss}`;

      const checkbox = css.querySelector("input[type='checkbox']");
      const label = css.querySelector("label");
      const newCheckboxId = `css-${newName}`;
      checkbox.id = newCheckboxId;
      label.htmlFor = newCheckboxId;
      checkbox.dataset.rawCss = newRawCss;

      const states = JSON.parse(localStorage.getItem("helium-css-states") || "{}");
      if (states[rawCSS]) {
        states[newRawCss] = true;
        delete states[rawCSS];
        localStorage.setItem("helium-css-states", JSON.stringify(states));
      }

      rawCSS = newRawCss;
      cssPath = path.join(cssFolder, rawCSS);
    } catch (err) {
      alert(`failed to rename css: ${err.message}`);
      name.value = rawName;
    }
  })

  // toggle

  const checkbox = css.querySelector("input[type='checkbox']");
  checkbox.dataset.rawCss = rawCSS;

  const savedStates = JSON.parse(localStorage.getItem("helium-css-states") || "{}");
  if (savedStates[rawCSS] && settings.enable_css) checkbox.checked = true;

  checkbox.addEventListener("change", () => {
    playSound("button", "click_sounds")

    const states = JSON.parse(localStorage.getItem("helium-css-states") || "{}");
    const currentRawCss = checkbox.dataset.rawCss;
    const currentCssPath = path.join(ipcRenderer.sendSync("get-css-path"), currentRawCss);
    if (checkbox.checked) {
      states[currentRawCss] = true;
      style.textContent = fs.readFileSync(currentCssPath, "utf-8");
    } else {
      delete states[currentRawCss];
      style.textContent = "";
    }
    localStorage.setItem("helium-css-states", JSON.stringify(states));
  })

  cssList.insertBefore(css, cssList.children[1])
}

const handleCSS = () => {
  const cssList = fs.readdirSync(ipcRenderer.sendSync("get-css-path"));
  cssList.forEach((css) => {
    if (!css.endsWith(".css")) return;
    getCSSStyle(css);
  });
}

const handleCSSList = () => {
  const cssList = fs.readdirSync(ipcRenderer.sendSync("get-css-path"));
  cssList.forEach((css) => {
    if (!css.endsWith(".css")) return;
    addCSS(css);
  });
}

const addFolder = (name) => {
  let folderName = name.trim();

  const list = document.querySelector(".menu .fx-list");
  const entry = document.createElement("div");
  entry.classList.add("fx-folder");
  entry.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M13 7L11.8845 4.76892C11.5634 4.1268 11.4029 3.80573 11.1634 3.57116C10.9516 3.36373 10.6963 3.20597 10.4161 3.10931C10.0992 3 9.74021 3 9.02229 3H5.2C4.0799 3 3.51984 3 3.09202 3.21799C2.71569 3.40973 2.40973 3.71569 2.21799 4.09202C2 4.51984 2 5.0799 2 6.2V7M2 7H17.2C18.8802 7 19.7202 7 20.362 7.32698C20.9265 7.6146 21.3854 8.07354 21.673 8.63803C22 9.27976 22 10.1198 22 11.8V16.2C22 17.8802 22 18.7202 21.673 19.362C21.3854 19.9265 20.9265 20.3854 20.362 20.673C19.7202 21 18.8802 21 17.2 21H6.8C5.11984 21 4.27976 21 3.63803 20.673C3.07354 20.3854 2.6146 19.9265 2.32698 19.362C2 18.7202 2 17.8802 2 16.2V7Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
    <span class="name">${folderName}</span>
    <span class="count">0</span>
  `

  const folder = document.createElement("div");
  folder.id = folderName;
  folder.classList.add("folder");
  folder.entry = entry;

  folder.innerHTML = `
    <div class="top">
      <input type="text" value="${folderName}">
      <div class="wrapper button empty" id="open-folder">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M21 9L21 3M21 3H15M21 3L13 11M10 5H7.8C6.11984 5 5.27976 5 4.63803 5.32698C4.07354 5.6146 3.6146 6.07354 3.32698 6.63803C3 7.27976 3 8.11984 3 9.8V16.2C3 17.8802 3 18.7202 3.32698 19.362C3.6146 19.9265 4.07354 20.3854 4.63803 20.673C5.27976 21 6.11984 21 7.8 21H14.2C15.8802 21 16.7202 21 17.362 20.673C17.9265 20.3854 18.3854 19.9265 18.673 19.362C19 18.7202 19 17.8802 19 16.2V14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        Open Folder
      </div>
      <div class="wrapper button filled" id="add-file">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 5V19M5 12H19" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        Add File
      </div>
    </div>
    <div class="files">
      <div class="drop-zone" id="add-file">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 5V19M5 12H19" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>Drop files here</span>
        <span class="description">or click to browse</span>
      </div>
    </div>
  `
  handleTooltips();

  const filesPath = ipcRenderer.sendSync("get-files-path");
  let folderPath = path.join(filesPath, `${folderName}`)
  if (!fs.existsSync(folderPath)) fs.mkdirSync(folderPath, { recursive: true });

  const addFile = (f) => {
    if (folder.querySelector(`.file[id="${CSS.escape(f)}"]`)) return;

    let filePath = path.join(folderPath, f);
    const filesList = folder.querySelector(".files");

    let type = "text";
    if (f.endsWith(".png") || f.endsWith(".webp") || f.endsWith(".jpg") || f.endsWith(".jpeg")) type = "image";
    else if (f.endsWith(".mp3") || f.endsWith(".ogg")) type = "sound";
    else if (f.endsWith(".mp4")) type = "video";
    else if (f.endsWith(".exe")) type = "executable";

    const file = document.createElement("div");
    file.id = f;
    file.className = "option file";
    file.innerHTML = `
      <div class="preview">
        ${type === "image" ? `<img class="img-preview" loading="lazy" src="${pathToFileURL(filePath).href}">` : type === "sound" ? `
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M9 18V5L21 3V16M9 18C9 19.6569 7.65685 21 6 21C4.34315 21 3 19.6569 3 18C3 16.3431 4.34315 15 6 15C7.65685 15 9 16.3431 9 18ZM21 16C21 17.6569 19.6569 19 18 19C16.3431 19 15 17.6569 15 16C15 14.3431 16.3431 13 18 13C19.6569 13 21 14.3431 21 16Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <div class="sound-preview">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M5 4.98951C5 4.01835 5 3.53277 5.20249 3.2651C5.37889 3.03191 5.64852 2.88761 5.9404 2.87018C6.27544 2.85017 6.67946 3.11953 7.48752 3.65823L18.0031 10.6686C18.6708 11.1137 19.0046 11.3363 19.1209 11.6168C19.2227 11.8621 19.2227 12.1379 19.1209 12.3832C19.0046 12.6637 18.6708 12.8863 18.0031 13.3314L7.48752 20.3418C6.67946 20.8805 6.27544 21.1498 5.9404 21.1298C5.64852 21.1124 5.37889 20.9681 5.20249 20.7349C5 20.4672 5 19.9817 5 19.0105V4.98951Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        ` : type === "video" ? `
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect x="3" y="5" width="18" height="14" rx="3" stroke="currentColor" stroke-width="2" />
          <path d="M10 9.5V14.5L14.5 12Z" fill="currentColor" />
        </svg>
        ` : `
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M14 2.26946V6.4C14 6.96005 14 7.24008 14.109 7.45399C14.2049 7.64215 14.3578 7.79513 14.546 7.89101C14.7599 8 15.0399 8 15.6 8H19.7305M20 9.98822V17.2C20 18.8802 20 19.7202 19.673 20.362C19.3854 20.9265 18.9265 21.3854 18.362 21.673C17.7202 22 16.8802 22 15.2 22H8.8C7.11984 22 6.27976 22 5.63803 21.673C5.07354 21.3854 4.6146 20.9265 4.32698 20.362C4 19.7202 4 18.8802 4 17.2V6.8C4 5.11984 4 4.27976 4.32698 3.63803C4.6146 3.07354 5.07354 2.6146 5.63803 2.32698C6.27976 2 7.11984 2 8.8 2H12.0118C12.7455 2 13.1124 2 13.4577 2.08289C13.7638 2.15638 14.0564 2.27759 14.3249 2.44208C14.6276 2.6276 14.887 2.88703 15.4059 3.40589L18.5941 6.59411C19.113 7.11297 19.3724 7.3724 19.5579 7.67515C19.7224 7.94356 19.8436 8.2362 19.9171 8.5423C20 8.88757 20 9.25445 20 9.98822Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        `}
      </div>
      <div class="wrapper row actions">
        <div class="wrapper button empty" id="open-file">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M21 9L21 3M21 3H15M21 3L13 11M10 5H7.8C6.11984 5 5.27976 5 4.63803 5.32698C4.07354 5.6146 3.6146 6.07354 3.32698 6.63803C3 7.27976 3 8.11984 3 9.8V16.2C3 17.8802 3 18.7202 3.32698 19.362C3.6146 19.9265 4.07354 20.3854 4.63803 20.673C5.27976 21 6.11984 21 7.8 21H14.2C15.8802 21 16.7202 21 17.362 20.673C17.9265 20.3854 18.3854 19.9265 18.673 19.362C19 18.7202 19 17.8802 19 16.2V14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <div class="wrapper button empty" id="copy-file">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M5 15C4.06812 15 3.60218 15 3.23463 14.8478C2.74458 14.6448 2.35523 14.2554 2.15224 13.7654C2 13.3978 2 12.9319 2 12V5.2C2 4.0799 2 3.51984 2.21799 3.09202C2.40973 2.71569 2.71569 2.40973 3.09202 2.21799C3.51984 2 4.0799 2 5.2 2H12C12.9319 2 13.3978 2 13.7654 2.15224C14.2554 2.35523 14.6448 2.74458 14.8478 3.23463C15 3.60218 15 4.06812 15 5M12.2 22H18.8C19.9201 22 20.4802 22 20.908 21.782C21.2843 21.5903 21.5903 21.2843 21.782 20.908C22 20.4802 22 19.9201 22 18.8V12.2C22 11.0799 22 10.5198 21.782 10.092C21.5903 9.71569 21.2843 9.40973 20.908 9.21799C20.4802 9 19.9201 9 18.8 9H12.2C11.0799 9 10.5198 9 10.092 9.21799C9.71569 9.40973 9.40973 9.71569 9.21799 10.092C9 10.5198 9 11.0799 9 12.2V18.8C9 19.9201 9 20.4802 9.21799 20.908C9.40973 21.2843 9.71569 21.5903 10.092 21.782C10.5198 22 11.0799 22 12.2 22Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <div class="wrapper button empty confirm" id="delete-file">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M16 6V5.2C16 4.0799 16 3.51984 15.782 3.09202C15.5903 2.71569 15.2843 2.40973 14.908 2.21799C14.4802 2 13.9201 2 12.8 2H11.2C10.0799 2 9.51984 2 9.09202 2.21799C8.71569 2.40973 8.40973 2.71569 8.21799 3.09202C8 3.51984 8 4.0799 8 5.2V6M10 11.5V16.5M14 11.5V16.5M3 6H21M19 6V17.2C19 18.8802 19 19.7202 18.673 20.362C18.3854 20.9265 17.9265 21.3854 17.362 21.673C16.7202 22 15.8802 22 14.2 22H9.8C8.11984 22 7.27976 22 6.63803 21.673C6.07354 21.3854 5.6146 20.9265 5.32698 20.362C5 19.7202 5 18.8802 5 17.2V6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
      </div>
      <div class="wrapper meta">
        <input type="text" value="${f}">
      </div>
    `

    const preview = file.querySelector(".sound-preview");
    preview?.addEventListener("click", () => {
      if (preview.classList.contains("playing")) return;
      preview.classList.add("playing");
      preview.innerHTML = `
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M7 5V19M17 5V19" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      `
      preview.style.padding = "0";

      const audio = new Audio(pathToFileURL(filePath).href)
      audio.addEventListener("ended", () => {
        preview.classList.remove("playing");
        preview.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M5 4.98951C5 4.01835 5 3.53277 5.20249 3.2651C5.37889 3.03191 5.64852 2.88761 5.9404 2.87018C6.27544 2.85017 6.67946 3.11953 7.48752 3.65823L18.0031 10.6686C18.6708 11.1137 19.0046 11.3363 19.1209 11.6168C19.2227 11.8621 19.2227 12.1379 19.1209 12.3832C19.0046 12.6637 18.6708 12.8863 18.0031 13.3314L7.48752 20.3418C6.67946 20.8805 6.27544 21.1498 5.9404 21.1298C5.64852 21.1124 5.37889 20.9681 5.20249 20.7349C5 20.4672 5 19.9817 5 19.0105V4.98951Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        `
        preview.style.padding = "0 0 0 4px";
      })
      audio.play();
    })

    file.querySelector(".img-preview")?.addEventListener("click", () => {
      createModal((modal) => {
        modal.id = "image-modal";
        modal.innerHTML = `
          <img src="${pathToFileURL(filePath).href}">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" class="button" id="close-modal">
            <path d="M17 7L7 17M7 7L17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span class="description">Press Ctrl + C to copy</span>
        `

        const copyImage = async (e) => {
          if (!modal.isConnected) return document.removeEventListener("keydown", copyImage);
          if (!e.ctrlKey || e.code !== "KeyC") return;
          await writeImage(nativeImage.createFromPath(filePath));
          document.dispatchEvent(new CustomEvent("custom-notification", { detail: { message: "Image copied to clipboard!", icon: encodeURI(filePath) } }));
        }
        document.addEventListener("keydown", copyImage);
      });
      playSound("button", "click_sounds");
    })

    const renameFile = file.querySelector("input");
    renameFile.addEventListener("change", () => {
      const newName = renameFile.value.trim();
      if (!newName || newName === f) return;
      const newPath = path.join(folderPath, newName);
      try {
        if (fs.existsSync(newPath)) return;
        fs.renameSync(filePath, newPath);
        file.id = newName;
        filePath = newPath;
        f = newName;
      } catch {
        renameFile.value = f;
      }
    })

    const openFile = file.querySelector("#open-file");
    openFile.addEventListener("click", () => {
      ipcRenderer.send("open", filePath);
      playSound("button", "click_sounds");
    })

    const copyFile = file.querySelector("#copy-file");
    copyFile.addEventListener("click", () => {

      try {
        if (type === "text") {
          navigator.clipboard.writeText(fs.readFileSync(filePath, "utf8"));
        } else if (type === "image") {
          navigator.clipboard.writeText(filePath);
        } else {
          alert("Cant copy this file type");
        }

        if (type === "text" || type === "image") {
          const copyIcon = copyFile.innerHTML;
          copyFile.innerHTML = `
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M20 6L9 17L4 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          `
          copyFile.style.pointerEvents = "none";

          setTimeout(() => {
            copyFile.innerHTML = copyIcon;
            copyFile.style.pointerEvents = "auto";
          }, 1000);
        }

      } catch (error) {
        alert("Failed to copy file:", error);
      }
      playSound("button", "click_sounds");
    })

    const deleteFile = file.querySelector("#delete-file");
    handleConfirmation(deleteFile);
    deleteFile.addEventListener("click", () => {
      try {
        fs.unlinkSync(filePath);
        file.remove();
        entry.querySelector(".count").textContent = folder.querySelectorAll(".file").length;
      } catch (error) {
        alert("Couldnt delete file:", error);
      }
      playSound("button", "click_sounds");
    })

    filesList.insertBefore(file, filesList.lastElementChild);
    entry.querySelector(".count").textContent = filesList.children.length - 1;
  }

  fs.readdirSync(folderPath, { withFileTypes: true }).forEach((f) => {
    if (f.isDirectory()) return;
    addFile(f.name);
  })
  const folderWatcher = fs.watch(folderPath, (e, filename) => {
    if (!filename) return;
    const full = path.join(folderPath, filename);
    if (!fs.existsSync(full)) {
      [...folder.querySelectorAll(".file")].find(el => el.id === filename)?.remove();
      entry.querySelector(".count").textContent = folder.querySelectorAll(".file").length;
    } else {
      addFile(filename);
    }
  })

  folder.watcher = folderWatcher;

  folder.addEventListener("dragover", (e) => {
    e.preventDefault();
    folder.classList.add("dragover");
  })

  folder.addEventListener("dragleave", (e) => {
    if (!folder.contains(e.relatedTarget)) folder.classList.remove("dragover");
  })

  folder.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    folder.classList.remove("dragover");

    const files = [...e.dataTransfer.files];
    if (!files.length) return;

    for (const file of files) {
      const destPath = path.join(folderPath, file.name);
      try {
        fs.copyFileSync(webUtils.getPathForFile(file), destPath);
        addFile(file.name);
      } catch (error) {
        console.error("Failed to copy dropped file:", error);
      }
    }
  })

  entry.addEventListener("click", (e) => {
    document.querySelector(".menu .fx-folder.active")?.classList.remove("active");
    document.querySelector(".menu .folder.active")?.classList.remove("active");
    entry.classList.add("active");
    folder.classList.add("active");
    localStorage.setItem("helium-files-folder", folderName);
    if (e.isTrusted) playSound("button", "click_sounds");
  })

  const input = folder.querySelector("input");
  input.addEventListener("change", () => {
    const newName = input.value.trim();

    const existing = fs.existsSync(path.join(filesPath, `${newName}`));
    if (existing) {
      input.value = folderName;
      return;
    };

    if (fs.existsSync(folderPath)) {
      try {
        fs.renameSync(folderPath, path.join(filesPath, newName));
        folderPath = path.join(filesPath, newName);
        folder.id = newName;
        folder.watcher.close();
        folder.watcher = fs.watch(folderPath, (e, filename) => {
          if (!filename) return;
          const full = path.join(folderPath, filename);
          if (!fs.existsSync(full)) {
            [...folder.querySelectorAll(".file")].find(el => el.id === filename)?.remove();
            entry.querySelector(".count").textContent = folder.querySelectorAll(".file").length;
          } else {
            addFile(filename);
          }
        })
        if (localStorage.getItem("helium-files-folder") === folderName) localStorage.setItem("helium-files-folder", newName);
        entry.querySelector(".name").textContent = newName;
        folderName = newName;
      }
      catch (error) {
        alert("Failed to rename folder:", error)
      }
    }
  })

  const openFolder = folder.querySelector("#open-folder");
  openFolder.addEventListener("click", () => {
    ipcRenderer.send("open", folderPath);
    playSound("button", "click_sounds");
  })

  folder.querySelectorAll("#add-file").forEach((addFileButton) => {
    addFileButton.addEventListener("click", () => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.style.display = "none";

      input.addEventListener("change", () => {
        const files = [...input.files];
        if (!files.length) return;

        for (const file of files) {
          const destPath = path.join(folderPath, file.name);
          fs.copyFileSync(webUtils.getPathForFile(file), destPath);
          addFile(file.name);
        }

        input.remove();
      });

      document.body.append(input);
      input.click();
      playSound("button", "click_sounds");
    })
  });

  list.append(entry);
  document.querySelector(".menu .fx-main").append(folder);
  if (localStorage.getItem("helium-files-folder") === folderName) entry.click();
}

const handleFolders = () => {
  const filesPath = ipcRenderer.sendSync("get-files-path");
  fs.readdirSync(filesPath, { withFileTypes: true }).forEach((folder) => {
    if (!folder.isDirectory()) return;
    addFolder(folder.name);
  })
  if (!document.querySelector(".menu .fx-folder.active")) document.querySelector(".menu .fx-folder")?.click();

  fs.watch(filesPath, (e, foldername) => {
    if (!foldername) return;
    const full = path.join(filesPath, foldername);
    if (!fs.existsSync(full)) {
      const folder = document.getElementById(foldername);
      folder?.watcher?.close();
      folder?.entry?.remove();
      folder?.remove();
      if (!document.querySelector(".menu .fx-folder.active")) document.querySelector(".menu .fx-folder")?.click();
    }
  });
}

const handleDefaults = () => {
  document.querySelectorAll(".menu input[data-setting]").forEach((input) => {
    if (input.placeholder) return;
    const defaultValue = default_settings[input.dataset.setting];
    const type = input.type;
    if (type === "text" || type === "number") input.placeholder = defaultValue.toLocaleString();
  })
}

const handleTooltips = () => {
  document.querySelectorAll(".menu [data-title]").forEach((el) => {
    let timer = null;
    let tip = null;
    const delay = 500;

    const show = () => {
      tip = document.createElement("div");
      tip.className = "menu-tooltip";
      tip.textContent = el.dataset.title;
      document.body.append(tip);

      const r = el.getBoundingClientRect();
      tip.style.left = `${r.left + r.width / 2}px`;
      tip.style.top = `${r.top - 8}px`;
    };

    const hide = () => {
      clearTimeout(timer);
      if (tip) tip.remove();
      tip = null;
    };

    el.addEventListener("mouseenter", () => { timer = setTimeout(show, delay); });
    el.addEventListener("mouseleave", hide);
    el.addEventListener("mousedown", hide);
  })
};

//

const setupMenu = () => {
  handleKeybinds();
  updateRestartButton();
  handleConfirmations();
  handleTabs();
  handleNavbar();
  handleButtons();
  handleInputs();
  handleDropdowns();
  handleThemes();
  handleMenuInputChanges();
  handleMenuSelectChanges();
  updateDependents();
  handleLinkedInputs();
  handleCSSList();
  handleFolders();
  handleDefaults();
  handleTooltips();

  const k = "SETTINGS___SETTING/PLAYERS___SETTING/RENDER_TEXTURE___SETTING";
  if (localStorage.getItem(k) === "0") document.dispatchEvent(new CustomEvent("custom-notification", { detail: { message: "CSL needs player textures turned on to work!" } }));

  const inputs = document.querySelectorAll("input[data-setting]");
  const textareas = document.querySelectorAll("textarea[data-setting]");
  const selects = document.querySelectorAll("select[data-setting]");
  inputs.forEach((input) => {
    const setting = input.dataset.setting;
    const type = input.type;
    const value = settings[setting];
    if (type === "checkbox") {
      input.checked = value;
    } else {
      input.value = value;
    }

    if (!type === "range") return;
    const update = () => {
      const min = Number(input.min);
      const max = Number(input.max);
      const val = Number(input.value);
      const pct = ((val - min) / (max - min)) * 100;
      input.style.setProperty("--v", pct);
    };

    input.addEventListener("input", update);
    update();
  });

  selects.forEach((select) => {
    const setting = select.dataset.setting;
    const value = settings[setting];
    select.value = value;
  });

  textareas.forEach((textarea) => {
    const setting = textarea.dataset.setting;
    const value = settings[setting];
    textarea.value = value;
  });

  localStorage.getItem("helium-active-tab") ? handleTabChange(document.querySelector(`[data-tab="${localStorage.getItem("helium-active-tab")}"]`), true)
    : handleTabChange(document.querySelector(".menu .tab"));

  if (updateInfo) handleUpdateAvailable(updateInfo);
}

const initMenu = (updateAvailable, info) => {
  localStorage.setItem("helium-navigator-history", JSON.stringify({ entries: [], index: -1 }));
  handleHotkeys();
  handleCSS();

  if (updateAvailable && info) {
    updateInfo = info;
    setTimeout(() => {
      document.dispatchEvent(new CustomEvent("custom-notification", { detail: { message: "An Update is available! Click here to open the Installer", onclick: () => { toggleMenu(true); document.querySelector(".helium-menu .update.available").dispatchEvent(new Event("click")) } } }))
    }, 0)
  };

  document.addEventListener("helium-settings-changed", (e) => {
    const menu = document.querySelector(".helium-menu");
    if (!menu) return;

    const { setting, value } = e.detail;
    updateDependents();
    switch (setting) {
      case "instant_search":
        const search = document.querySelector(".menu .search");
        const active = document.querySelector(".menu .tab.active").textContent.trim();

        if (value) search.placeholder = "Type to search...";
        else search.placeholder = `Search ${active.toLowerCase()}...`
        break;

      case "enable_css":
        syncAllCSS();
        break;

      case "accent_color":
        menu.style.setProperty("--accent", hexToRgb(settings.accent_color));
        break;

      case "menu_keybind":
        const reminder = document.querySelector("#helium-keybind-reminder");
        if (reminder) reminder.textContent = `Press ${settings.menu_keybind} to open the client menu.`
        break;

      case "csl_enabled":
        if (!value) break;
        const k = "SETTINGS___SETTING/PLAYERS___SETTING/RENDER_TEXTURE___SETTING";
        if (localStorage.getItem(k) === "0") document.dispatchEvent(new CustomEvent("custom-notification", { detail: { message: "CSL needs player textures turned on to work!" } }));
        break;
    }
  });

  if (localStorage.getItem("helium-menu") === "true") toggleMenu(true);
}

module.exports = { initMenu };