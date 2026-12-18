const { ipcRenderer } = require("electron");

const handleInventory = () => {
  if (ipcRenderer.sendSync("get-settings").discord_rpc) ipcRenderer.send("set-state", "Viewing their inventory");

}

module.exports = { handleInventory }