const {app,BrowserWindow,dialog}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const evidence=path.join(__dirname,'../evidence');
let finished=false,temp,selection=null,dialogCalls=0;
app.setPath('userData',path.join(os.tmpdir(),'foldscreen-reference-save-check'));
dialog.showSaveDialog=async()=>{dialogCalls++;return selection;};
async function finish(error,result){if(finished)return;finished=true;console.log(JSON.stringify(error?{passed:false,error:error.stack}:{passed:true,...result}));for(const w of BrowserWindow.getAllWindows())w.destroy();app.exit(error?1:0);}
app.on('browser-window-created',(_,window)=>{
  window.webContents.once('did-finish-load',async()=>{
    try{
      temp=await fs.mkdtemp(path.join(os.tmpdir(),'foldscreen-reference-save-'));
      const controls=await window.webContents.executeJavaScript(`({button:!!document.querySelector('.left-actions [data-action="export-reference"]'),dialog:!!document.querySelector('#reference-form'),bridge:typeof window.desktop.saveReference==='function'})`);
      assert(controls.button&&controls.dialog&&controls.bridge);
      for(const format of ['png','svg']){
        const bytes=await fs.readFile(path.join(evidence,format==='png'?'透视参考图-transparent.png':'透视参考图.svg'));
        selection={canceled:false,filePath:path.join(temp,`reference-${format}`)};
        const saved=await window.webContents.executeJavaScript(`window.desktop.saveReference({format:${JSON.stringify(format)},filename:'reference.${format}',bytes:new Uint8Array(${JSON.stringify([...bytes])}).buffer})`);
        assert.equal(saved,`${selection.filePath}.${format}`);assert.deepEqual(await fs.readFile(saved),bytes);
      }
      selection={canceled:true};
      const png=await fs.readFile(path.join(evidence,'透视参考图-transparent.png'));
      const cancelled=await window.webContents.executeJavaScript(`window.desktop.saveReference({format:'png',filename:'cancelled.png',bytes:new Uint8Array(${JSON.stringify([...png])}).buffer})`);
      assert.equal(cancelled,null);
      const invalid=await window.webContents.executeJavaScript(`window.desktop.saveReference({format:'png',bytes:new Uint8Array([1,2,3]).buffer}).then(()=>false,()=>true)`);
      assert.equal(invalid,true);assert.equal(dialogCalls,3);
      const result={controls,pngSaved:true,svgSaved:true,extensionAdded:true,cancelledWithoutWriting:true,invalidPngRejected:true};
      await fs.writeFile(path.join(evidence,'reference-save-result.json'),JSON.stringify(result,null,2));
      await finish(null,result);
    }catch(error){await finish(error);}
  });
});
setTimeout(()=>finish(new Error('Reference save check timed out')),30000);
require(process.argv[2]?path.resolve(process.argv[2]):'../electron/main.cjs');
