const { ipcRenderer } = require("electron");

const handleClans = () => {
  if (ipcRenderer.sendSync("get-settings").discord_rpc) ipcRenderer.send("set-state", "Viewing clans")
}

module.exports = { handleClans };