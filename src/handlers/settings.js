const { ipcRenderer } = require("electron");

const handleSettings = () => {
  if (ipcRenderer.sendSync("get-settings").discord_rpc && !document.querySelector(".desktop-game-interface")) ipcRenderer.send("set-state", "Changing their settings");


  const applyTabChanges = () => {
    document.querySelectorAll(".settings .right .value").forEach((value) => {
      if (value.closest(".right").querySelector(".clickable")) return;
      const slider = value.nextElementSibling;
      value.style.display = "none";

      const input = document.createElement("input");
      input.type = "number";
      input.step = slider.step;
      input.className = "value clickable";
      input.value = slider.value;
      value.parentElement.prepend(input);

      const s = document.createElement("span");
      s.style.fontSize = "2rem";
      document.body.append(s);
      const fit = (i) => {
        s.textContent = i.value;
        i.style.width = Math.min(s.offsetWidth + 32, 128) + "px";
      };
      input.addEventListener("input", () => fit(input));
      fit(input);

      input.addEventListener("change", () => {
        if (input.value > Number(slider.max)) slider.max = input.value;
        if (input.value < Number(slider.min)) slider.min = input.value;
        slider.value = input.value;
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        slider.dispatchEvent(new Event("change", { bubbles: true }));
      })

      slider.addEventListener("input", () => {
        input.value = slider.value;
        fit(input)
      })
    })
    const placement = document.querySelector("div[class*='-placement']")
    if (placement) new MutationObserver(applyTabChanges).observe(placement, { childList: true })
  }
  applyTabChanges();

  document.querySelectorAll(".settings .tab").forEach((tab) => {
    tab.addEventListener("click", () => applyTabChanges());
  })
}

module.exports = { handleSettings }