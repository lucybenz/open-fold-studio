const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.setPath('userData',path.join(os.tmpdir(),'openfold-preview-outline-check'));
app.whenReady().then(async () => {
  let win;
  try {
    const { build } = await import('vite');
    const output = await fs.mkdtemp(path.join(os.tmpdir(),'foldscreen-outline-'));
    await build({ configFile:false,root:path.join(__dirname,'fixtures'),base:'./',build:{outDir:output,minify:false,rollupOptions:{input:path.join(__dirname,'fixtures/preview-outline.html')}},logLevel:'error' });
    win = new BrowserWindow({show:false,webPreferences:{offscreen:true,contextIsolation:true,nodeIntegration:false}});
    const pageErrors=[];
    win.webContents.on('console-message',(...args)=>{
      const detail=args[1];
      const message=typeof detail==='object'?detail.message:args[2];
      if(/THREE.WebGLProgram: Shader Error|Uncaught/.test(message||''))pageErrors.push(message);
    });
    await win.loadFile(path.join(output,'preview-outline.html'));
    const result = await win.webContents.executeJavaScript('window.runPreviewRegression()');
    const evidence=path.join(__dirname,'../evidence');await fs.mkdir(evidence,{recursive:true});
    await fs.writeFile(path.join(evidence,'preview-outline-comparison.png'),Buffer.from(result.comparison.split(',')[1],'base64'));
    delete result.comparison;
    result.pageErrors=pageErrors;
    await fs.writeFile(path.join(evidence,'preview-outline-result.json'),JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
    if(result.baselineMissing<=0||result.fixedMissing!==0||pageErrors.length)throw new Error('Outline visibility regression failed');
    win.destroy();app.exit(0);
  }catch(error){console.error(error);win?.destroy();app.exit(1);}
});
