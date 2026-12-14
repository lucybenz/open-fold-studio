const {app,BrowserWindow}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
app.setPath('userData',path.join(os.tmpdir(),'openfold-reference-export-check'));
app.whenReady().then(async()=>{
  let win;
  try{
    const {build}=await import('vite');
    const out=await fs.mkdtemp(path.join(os.tmpdir(),'foldscreen-reference-'));
    await build({configFile:false,root:path.join(__dirname,'fixtures'),base:'./',build:{outDir:out,minify:false,rollupOptions:{input:path.join(__dirname,'fixtures/reference-export.html')}},logLevel:'error'});
    win=new BrowserWindow({show:false,webPreferences:{offscreen:true,contextIsolation:true,nodeIntegration:false}});
    await win.loadFile(path.join(out,'reference-export.html'));
    const result=await win.webContents.executeJavaScript('window.testReferenceExport()');
    const evidence=path.join(__dirname,'../evidence');await fs.mkdir(evidence,{recursive:true});
    for(const image of result.images){await fs.writeFile(path.join(evidence,`透视参考图-${image.background}.png`),Buffer.from(image.bytes));delete image.bytes;if(image.width!==3840||image.height!==2160||image.ink<1000||(image.background==='transparent'?image.clear===0:image.clear!==0))throw new Error('Reference PNG pixels or dimensions failed');}
    await fs.writeFile(path.join(evidence,'透视参考图.svg'),result.svg,'utf8');
    delete result.svg;await fs.writeFile(path.join(evidence,'reference-export-result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));win.destroy();app.exit(0);
  }catch(error){console.error(error);win?.destroy();app.exit(1);}
});
