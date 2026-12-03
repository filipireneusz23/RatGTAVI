const {contextBridge,ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('vi',{
  call: (action,data) => ipcRenderer.invoke('vi:request',action,data),
  subscribe: listener => {
    const handler = (_event,message) => listener(message);
    ipcRenderer.on('vi:update',handler);
    return () => ipcRenderer.removeListener('vi:update',handler);
  }
});
