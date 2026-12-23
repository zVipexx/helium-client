const { ipcRenderer } = require("electron");
const { handleSettings } = require("../handlers/settings.js");

const handleIngame = () => {
  const mode = document.querySelector(".loading-scene .mode").textContent;
  if (ipcRenderer.sendSync("get-settings").discord_rpc) ipcRenderer.send("set-state", `In a ${mode} game`);

  // prevent competitive advantage through kirka debug mode

  document.addEventListener("keyup", (e) => {
    if (e.key === "8") {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  document.querySelector(".svg-icon--__skull__")?.closest(".ui-cell").parentElement.classList.add("kill-death");

  // assists counter

  let assistsCount = 0;
  const createAssists = () => {
    if (document.querySelector(".ui-cell.assists")) return;
    const kills = document.querySelector(".svg-icon--__skull__")?.closest(".ui-cell");
    if (!kills) return;
    const assists = kills?.cloneNode(true);
    assistsCount = 0;

    if (!assists) return;
    assists.classList.add("assists");
    assists.classList.remove("kill");

    assists.querySelector("svg").style.fill = "yellow";

    kills.parentElement.insertBefore(assists, kills.parentElement.children[3]);
  };
  createAssists();

  const renderAssists = () => {
    const assists = document.querySelector(".kill-death .assists .cell-value");
    if (assists) assists.lastChild.textContent = assistsCount;
  };

  //headshot % counter

  let headshotsCount = 0;
  const createHeadshots = () => {
    if (document.querySelector(".ui-cell.hsp")) return;
    const kills = document.querySelector(".svg-icon--__skull__")?.closest(".ui-cell");
    if (!kills) return;
    const hsp = kills?.cloneNode(true);
    headshotsCount = 0;

    if (!hsp) return;
    hsp.classList.add("hsp");
    hsp.classList.remove("kill");
    hsp.style.gap = "0.25rem";
    hsp.innerHTML = `<span class="hs-percentage">0</span> <span class="text-hs" style="font-size: 0.75rem;">HS%</span>`;

    kills.parentElement.insertBefore(hsp, kills.parentElement.children[4]);
  };
  createHeadshots();

  const renderHeadshots = () => {
    const hsp = document.querySelector(".ui-cell.hsp");
    const killsEl = document.querySelector(".svg-icon--__skull__")?.closest(".ui-cell");
    if (!hsp || !killsEl) return;

    const killCount = Number(killsEl.innerText) + 1;
    const hsPercentage = parseFloat((headshotsCount / killCount) * 100).toFixed(0) || 0;

    const nextHtml = `<span class="hs-percentage">${hsPercentage}</span> <span class="text-hs" style="font-size: 0.75rem;">HS%</span>`;
    if (hsp.innerHTML !== nextHtml) {
      hsp.innerHTML = nextHtml;
    }
  };

  // enemy point indicator

  const toggleEnemyPointIndicator = () => {
    let eop = document.querySelector(".enemy-point");

    eop = document.createElement("div");
    eop.classList.add("enemy-point");
    eop.textContent = "Enemy Point!";
    document.querySelector(".desktop-game-interface").append(eop);

    setTimeout(() => {
      eop.classList.add("fade-out");
    }, 1500);

    setTimeout(() => {
      eop.remove();
    }, 1900);
  };

  // observers

  const achCont = document.querySelector(".ach-cont");
  if (achCont) {
    let last = 0;

    new MutationObserver((mutations) => {
      for (const { target: el } of mutations) {
        if (!el.matches(".slide-fade-enter-active.slide-fade-enter-to")) continue;

        const text = el.querySelector(".text")?.textContent ?? "";
        const now = Date.now();
        if (now - last < 200) continue;

        switch (true) {
          case text.includes("ASSIST"):
            last = now;
            assistsCount++;
            renderAssists();
            break;
        }
      }
    }).observe(achCont, { subtree: true, attributes: true, attributeFilter: ["class"] });
  }

  const killBarCont = document.querySelector(".kill-bar-cont");
  if (killBarCont) {
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.classList.contains("fade-leave-active")) return;

          const killername = node.querySelector(".killer-name")?.textContent.trim();
          if (!killername || killername !== localStorage.getItem("nickname_cache")) return;

          if (node.querySelector(".skull")) headshotsCount++;
          renderHeadshots();
        }
      }
    }).observe(killBarCont, { childList: true });
  }

  const chat = document.querySelector("#chat .messages-cont");
  if (chat) {
    new MutationObserver(() => {
      const text = chat.querySelector(".message:last-child").querySelector(".text");
      if ((text.classList.contains("STATUS") && text.textContent.includes("reset the match.")) || (text.classList.contains("SERVER") && text.textContent.includes("GO!"))) {
        assistsCount = 0;
        headshotsCount = 0;

        renderAssists();
        renderHeadshots();
      }
    }).observe(chat, { childList: true, subtree: true, characterData: true })
  }

  const gameInterface = document.querySelector(".game-interface");
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;

        switch (true) {
          case node.matches(".esc-interface"):
            handleEscapeInterface();
            break;
        }
      });
    }
  }).observe(gameInterface, { childList: true })

  const deathCont = document.querySelector(".death-cont");
  new MutationObserver(updateDeathCont).observe(deathCont, { childList: true });

  const handleScriptTab = () => {
    if (killBarCont) {
      console.log("added")
      new MutationObserver(() => {
        if (!ipcRenderer.sendSync("get-settings").colored_killfeed) return;
        killBarCont.querySelectorAll(".kill-bar-item").forEach((kill) => {

          kill.classList.remove("blue", "red");

          const killername = kill.querySelector(".killer-name")?.textContent.trim();
          if (!killername) return;

          document.querySelectorAll(".script-tab .player-cont").forEach((player) => {
            if (player.querySelector(".nickname").textContent.trim() !== killername) return;

            if (player.closest(".player-list").classList.contains("side-red")) kill.classList.add("red");
            else if (player.closest(".player-list").classList.contains("side-blue")) kill.classList.add("blue");
          })
        })
      }).observe(killBarCont, { childList: true })
    }

    const teamScores = document.querySelectorAll(".script-ui .ui-row .ui-cell.bg-red, .script-ui .ui-row .ui-cell.bg-blue");
    if (teamScores && mode === "POINT") {
      teamScores.forEach((label) => {
        let oldScore = label.textContent;
        new MutationObserver(() => {
          const newScore = label.textContent;
          if (newScore <= oldScore) {
            oldScore = newScore;
            return;
          }

          if (!ipcRenderer.sendSync("get-settings").enemy_point_indicator) return;

          const player = document.querySelector(".script-tab .nickname.bolder");
          if (!player) return;
          const playerSide = player.closest(".player-list");
          const isLeft = playerSide.classList.contains("side-red");
          const isRight = playerSide.classList.contains("side-blue");

          if ((isLeft && label.classList.contains("bg-blue")) || (isRight && label.classList.contains("bg-red"))) {
            toggleEnemyPointIndicator();
          }
        }).observe(label, { characterData: true, subtree: true })
      })
    }

    document.querySelectorAll(".desktop-game-interface .nickname").forEach((nickname) => {
      new MutationObserver(updatePlayerList).observe(nickname.firstChild, { characterData: true });
      nickname.dataset.attached = true;
    })

    document.querySelectorAll(".desktop-game-interface .player-list").forEach((list) => {
      new MutationObserver(() => {
        updatePlayerList();
        document.querySelectorAll(".desktop-game-interface .nickname:not([data-attached])").forEach((nickname) => {
          new MutationObserver(updatePlayerList).observe(nickname.firstChild, { characterData: true });
          nickname.dataset.attached = true;
        })
      }).observe(list, { childList: true });
    });

    updatePlayerList();
  }

  if (document.querySelector(".script-tab")) handleScriptTab();
  else new MutationObserver((_, observer) => {
    if (!document.querySelector(".script-tab")) return;
    observer.disconnect();
    handleScriptTab();
  }).observe(document.body, { childList: true, subtree: true });

  handleEscapeInterface();
}

const updateDeathCont = () => {
  if (!document.querySelector(".death-cont .user-card") || !ipcRenderer.sendSync("get-settings").customizations) return;
  const customizations = JSON.parse(localStorage.getItem("customizations"));

  const updateDeathUser = () => {
    const nickname = document.querySelector(".death-cont .nickname");
    const shortId = nickname.querySelector(".short-id")?.textContent.replace("#", "");

    if (!shortId) return;

    const customs = customizations?.find((c) => c.shortId === shortId);
    if (!customs) return;

    if (customs.gradient) {
      nickname.classList.add("helium-gradient");
      nickname.style.background = `linear-gradient(${customs.gradient.rot}, ${customs.gradient.stops.join(", ")})`;
      nickname.style.textShadow = customs.gradient.shadow || "0 0 0 transparent";
    }

    if (customs.badges) {
      nickname.querySelector(".helium-badges")?.remove()
      const badgesEl = document.createElement("div");
      badgesEl.classList.add("helium-badges");
      nickname.insertBefore(badgesEl, nickname.children[0])

      customs.badges.forEach((badge) => {
        const img = document.createElement("img");
        img.style.height = "24px";
        img.src = badge;
        badgesEl.append(img);
      })
    }
  };
  updateDeathUser();

  const updateDeathClan = () => {
    const clan = document.querySelector(".death-cont .killer-clan")
    const clans = JSON.parse(localStorage.getItem("clancustomizations"));
    const userClan = clan.textContent?.trim();
    if (!userClan) return;

    const customs = clans?.find((c) => c.clan === userClan);
    if (!customs) return;

    if (customs.gradient) {
      clan.classList.add("helium-gradient");
      clan.style.background = `linear-gradient(${customs.gradient.rot}, ${customs.gradient.stops.join(", ")})`;
      clan.style.textShadow = customs.gradient.shadow || "0 0 0 transparent";
    }
  };
  updateDeathClan();
}

const updatePlayerList = () => {
  if (!ipcRenderer.sendSync("get-settings").customizations) return;
  document.querySelectorAll(".desktop-game-interface .player-cont").forEach((player) => {
    const customizations = JSON.parse(localStorage.getItem("customizations"));
    const shortId = player.querySelector(".short-id")?.textContent.replace("#", "");
    const nickname = player.querySelector(".nickname");

    if (!shortId) {
      player.querySelector(".helium-badges")?.remove();
      nickname.classList.remove("helium-gradient");
      nickname.style = "";
      return;
    }

    const customs = customizations?.find((c) => c.shortId === shortId);
    if (!customs) return;

    if (customs.gradient) {
      nickname.classList.add("helium-gradient");
      nickname.style.background = `linear-gradient(${customs.gradient.rot}, ${customs.gradient.stops.join(", ")})`;
      nickname.style.textShadow = customs.gradient.shadow || "0 0 0 transparent";
    } else {
      nickname.classList.remove("helium-gradient");
      nickname.style = "";
    };

    if (customs.badges) {
      if (nickname.querySelector(".helium-badges")) return;
      const badgesEl = document.createElement("div");
      badgesEl.classList.add("helium-badges");
      nickname.append(badgesEl);

      customs.badges.forEach((badge) => {
        const img = document.createElement("img");
        img.style.height = "24px";
        img.src = badge;
        badgesEl.append(img);
      })
    } else nickname.querySelector(".helium-badges")?.remove();
  })
}

const updateEscapeInterface = () => {
  if (!ipcRenderer.sendSync("get-settings").customizations) return;
  document.querySelectorAll(".esc-interface .player-cont").forEach((player) => {
    const customizations = JSON.parse(localStorage.getItem("customizations"));
    const shortId = player.querySelector(".short-id")?.textContent.replace("#", "");
    const nickname = player.querySelector(".nickname");

    if (!shortId) {
      player.querySelector(".helium-badges")?.remove();
      nickname.classList.remove("helium-gradient");
      nickname.style = "";
      return;
    }

    const customs = customizations?.find((c) => c.shortId === shortId);
    if (!customs) return;

    if (customs.gradient) {
      nickname.classList.add("helium-gradient");
      nickname.style.background = `linear-gradient(${customs.gradient.rot}, ${customs.gradient.stops.join(", ")})`;
      nickname.style.textShadow = customs.gradient.shadow || "0 0 0 transparent";
    } else {
      nickname.classList.remove("helium-gradient");
      nickname.style = "";
    };

    if (customs.badges) {
      nickname.querySelector(".helium-badges")?.remove()
      const badgesEl = document.createElement("div");
      badgesEl.classList.add("helium-badges");
      nickname.insertBefore(badgesEl, nickname.children[0])

      customs.badges.forEach((badge) => {
        const img = document.createElement("img");
        img.style.height = "24px";
        img.src = badge;
        badgesEl.append(img);
      })
    } else nickname.querySelector(".helium-badges")?.remove();
  })

  document.querySelectorAll(".esc-interface .player-cont .label").forEach((clan) => {
    const clans = JSON.parse(localStorage.getItem("clancustomizations"));
    const userClan = clan.textContent.trim();

    const customs = clans?.find((c) => c.clan === userClan);
    if (!customs) return;

    if (customs.gradient) {
      clan.classList.add("helium-gradient");
      clan.style.background = `linear-gradient(${customs.gradient.rot}, ${customs.gradient.stops.join(", ")})`;
      clan.style.textShadow = customs.gradient.shadow || "0 0 0 transparent";
    } else {
      clan.classList.remove("helium-gradient");
      clan.style = "";
    };
  })
}

const handleEscapeInterface = () => {
  updateEscapeInterface();
  //observers

  const playerList = document.querySelector(".esc-interface .player-list");
  new MutationObserver(updateEscapeInterface).observe(playerList, { characterData: true, subtree: true });

  const escInterface = document.querySelector(".esc-interface");
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;

        switch (true) {
          case node.matches(".vm--container"):
            setTimeout(() => {
              if (document.querySelector("div[data-modal='settings']")) handleSettings();
            }, 0);
            break;
        }
      });
    }
  }).observe(escInterface, { childList: true })
}

module.exports = { handleIngame }