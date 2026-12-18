const { ipcRenderer } = require("electron");

const handleInspect = () => {
  if (ipcRenderer.sendSync("get-settings").discord_rpc) ipcRenderer.send("set-state", "Inspecting a skin");

}

module.exports = { handleInspect }