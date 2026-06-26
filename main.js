const { app, BrowserWindow, BrowserView, globalShortcut, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const { autoUpdater } = require("electron-updater");

function iniciarAutoUpdate() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("update-downloaded", () => {
    setTimeout(() => { try { autoUpdater.quitAndInstall(true, true); } catch (x) {} }, 8000);
  });
  autoUpdater.on("error", () => {});
  const checar = () => { try { autoUpdater.checkForUpdates(); } catch (x) {} };
  checar();
  setInterval(checar, 6 * 60 * 60 * 1000);
}

const CONFIG_PATH = path.join(app.getPath("userData"), "config.json");
const SIDEBAR_W = 86;

const DEFAULT_CONFIG = {
  intervalSeconds: 30,
  exitPassword: "lam@123",
  telas: [
    { url: "https://painel.cobli.co/monitoring", zoom: 1.0, recarregarAoExibir: false, apresentar: false },
    { url: "https://www.vsconnect.app/lg/lgc001", zoom: 1.0, recarregarAoExibir: false, apresentar: false }
  ],
  logins: [
    {
      match: "cobli.co", loginMatch: "/login", homeMatch: "/monitoring",
      username: "", password: "",
      usuarioSelector: "#email", senhaSelector: "#password", botaoSelector: "button[type=submit]"
    },
    {
      match: "vsconnect.app", loginMatch: "I_Login.aspx", homeMatch: "/lg/lgc",
      username: "", password: "",
      usuarioSelector: "#txtUsuario", senhaSelector: "#txtSenha", botaoSelector: "#btnEntrar",
      confirmarSessaoSelector: "#vspPadrao_btnSim", textoConfirmacao: "existe usu"
    }
  ]
};

function normalizarTela(t) {
  if (typeof t === "string") return { url: t, zoom: 1.0, recarregarAoExibir: false, apresentar: false };
  return { zoom: 1.0, recarregarAoExibir: false, apresentar: false, ...t };
}

function carregarConfig() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) {
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2), "utf8");
    }
    const bruto = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    const cfg = { ...DEFAULT_CONFIG, ...bruto };
    let telas = Array.isArray(bruto.telas) ? bruto.telas
      : Array.isArray(bruto.sites) ? bruto.sites
      : DEFAULT_CONFIG.telas;
    cfg.telas = telas.map(normalizarTela).filter((t) => t.url);
    delete cfg.sites;
    cfg.logins = (bruto.logins || DEFAULT_CONFIG.logins).map((l) => {
      const def = DEFAULT_CONFIG.logins.find((d) => l.match && l.match.indexOf(d.match) !== -1) || {};
      return { ...def, ...l };
    });
    return cfg;
  } catch (e) {
    return DEFAULT_CONFIG;
  }
}

let janela;
let views = [];
let estavaNoLogin = [];
let jaExibiu = [];
let favicons = [];
let titulos = [];
let intervalos = [];
let atual = 0;
let fixado = null;
let timer = null;
let cfg;
let painelWin = null;

function regraPara(url) {
  return (cfg.logins || []).find((r) => r.enabled !== false && url && url.indexOf(r.match) !== -1);
}
function ehTelaLogin(url, regra) { return regra && url && url.indexOf(regra.loginMatch) !== -1; }
function naHome(url, regra) { return regra && regra.homeMatch && url && url.indexOf(regra.homeMatch) !== -1; }

function urlEfetiva(tela) {
  let u = tela.url || "";
  if (tela.apresentar && /datastudio\.google|lookerstudio\.google/.test(u) && u.indexOf("/embed/") === -1) {
    u = u.replace("/reporting/", "/embed/reporting/");
  }
  return u;
}

function hostDe(url) { try { return new URL(url).host; } catch (x) { return ""; } }

function scriptLogin(regra) {
  const sel = (custom, fallback) => (custom ? `document.querySelector(${JSON.stringify(custom)})` : fallback);
  const confirmacao = regra.textoConfirmacao
    ? `var txt=(document.body.innerText||'');
       if(txt.indexOf(${JSON.stringify(regra.textoConfirmacao)})!==-1){
         var sim=${sel(regra.confirmarSessaoSelector, "document.querySelector('#vspPadrao_btnSim')")};
         if(sim){sim.click();return 'confirmou-sessao';}
       }`
    : "";
  return `(function(){
    try{
      ${confirmacao}
      var pwd=${sel(regra.senhaSelector, "document.querySelector('input[type=password]')")};
      if(!pwd)return 'sem-login';
      var user=${sel(regra.usuarioSelector, "document.querySelector('input[type=email],input[type=text],input[name*=user i],input[name*=login i],input[name*=email i]')")};
      function setVal(el,val){
        var p=el.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype;
        var s=Object.getOwnPropertyDescriptor(p,'value').set;
        s.call(el,val);
        el.dispatchEvent(new Event('input',{bubbles:true}));
        el.dispatchEvent(new Event('change',{bubbles:true}));
      }
      if(user)setVal(user,${JSON.stringify(regra.username || "")});
      setVal(pwd,${JSON.stringify(regra.password || "")});
      setTimeout(function(){
        var btn=${sel(regra.botaoSelector, "document.querySelector('button[type=submit],input[type=submit]')")};
        var form=pwd.closest('form');
        if(form&&form.requestSubmit){form.requestSubmit(btn||undefined);}
        else if(btn){btn.click();}
        else if(form){form.submit();}
      },500);
      return 'login-tentado';
    }catch(e){return 'erro:'+e.message;}
  })();`;
}

function tentarLogin(view) {
  const wc = view.webContents;
  if (!wc || wc.isDestroyed()) return;
  const url = wc.getURL();
  const regra = regraPara(url);
  if (!regra || !regra.username || !regra.password) return;
  wc.executeJavaScript(scriptLogin(regra)).catch(() => {});
}

function aplicarZoom(view, i) {
  try { view.webContents.setZoomFactor(Number(cfg.telas[i].zoom) || 1); } catch (x) {}
}

function ajustarBounds() {
  if (!janela) return;
  const { width, height } = janela.getContentBounds();
  const b = { x: SIDEBAR_W, y: 0, width: Math.max(0, width - SIDEBAR_W), height };
  views.forEach((v) => v.setBounds(b));
}

function enviarTelas() {
  if (!janela || janela.webContents.isDestroyed()) return;
  const lista = cfg.telas.map((t, i) => ({
    nome: titulos[i] || hostDe(t.url) || ("Tela " + (i + 1)),
    host: hostDe(urlEfetiva(t)),
    favicon: favicons[i] || null
  }));
  janela.webContents.send("telas", lista);
  enviarEstado();
}

function enviarEstado() {
  if (!janela || janela.webContents.isDestroyed()) return;
  janela.webContents.send("estado", { atual, fixado, rodando: fixado === null });
}

function mostrar(indice) {
  if (!views.length) return;
  atual = (indice + views.length) % views.length;
  janela.setBrowserView(views[atual]);
  ajustarBounds();
  const tela = cfg.telas[atual];
  if (tela && tela.recarregarAoExibir) {
    const wc = views[atual] && views[atual].webContents;
    if (jaExibiu[atual] && wc && !wc.isDestroyed()) { try { wc.reload(); } catch (x) {} }
    jaExibiu[atual] = true;
  }
  enviarEstado();
}

function proxima() { mostrar(atual + 1); }

function devePausar(i) {
  const wc = views[i] && views[i].webContents;
  if (!wc || wc.isDestroyed()) return false;
  const url = wc.getURL();
  const regra = regraPara(url);
  if (!regra || !regra.username || !regra.password) return false;
  if (naHome(url, regra)) return false;
  return estavaNoLogin[i] === true;
}

function iniciarRotacao() {
  if (timer) clearInterval(timer);
  const ms = Math.max(3, Number(cfg.intervalSeconds) || 30) * 1000;
  timer = setInterval(() => {
    if (fixado !== null) return;
    if (devePausar(atual)) return;
    proxima();
  }, ms);
}

function blindarNavegacao(wc) {
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", (e, url) => {
    const host = hostDe(url);
    const permitido =
      (cfg.telas || []).some((t) => host && host === hostDe(urlEfetiva(t))) ||
      /(^|\.)google\.com$/.test(host) ||
      host.indexOf("cobli.co") !== -1 ||
      host.indexOf("vsconnect.app") !== -1;
    if (!permitido) e.preventDefault();
  });
}

function criarView(tela, i) {
  const view = new BrowserView({ webPreferences: { partition: "persist:telas" } });
  views[i] = view;
  estavaNoLogin[i] = false;
  jaExibiu[i] = false;
  janela.addBrowserView(view);
  blindarNavegacao(view.webContents);

  view.webContents.on("page-favicon-updated", (e, favs) => {
    if (favs && favs[0]) { favicons[i] = favs[0]; enviarTelas(); }
  });
  view.webContents.on("page-title-updated", (e, t) => { titulos[i] = t; enviarTelas(); });

  view.webContents.on("did-finish-load", () => {
    aplicarZoom(view, i);
    const url = view.webContents.getURL();
    const regra = regraPara(url);
    if (!regra) return;
    if (ehTelaLogin(url, regra)) {
      estavaNoLogin[i] = true;
      setTimeout(() => tentarLogin(view), 1500);
      setTimeout(() => tentarLogin(view), 4000);
      return;
    }
    if (estavaNoLogin[i] && naHome(url, regra)) {
      estavaNoLogin[i] = false;
      try {
        if (new URL(url).pathname !== new URL(tela.url).pathname) {
          setTimeout(() => view.webContents.loadURL(tela.url), 300);
        }
      } catch (x) {}
    }
  });

  view.webContents.loadURL(urlEfetiva(tela));

  intervalos[i] = setInterval(() => {
    const wc = view.webContents;
    if (!wc || wc.isDestroyed()) return;
    const u = wc.getURL();
    const r = regraPara(u);
    if (r && ehTelaLogin(u, r)) tentarLogin(view);
  }, 8000);
}

function reconstruirTelas() {
  intervalos.forEach((id) => clearInterval(id));
  intervalos = [];
  views.forEach((v) => { try { janela.removeBrowserView(v); v.webContents.destroy(); } catch (x) {} });
  views = []; estavaNoLogin = []; jaExibiu = []; favicons = []; titulos = [];
  fixado = null; atual = 0;
  cfg.telas.forEach((tela, i) => criarView(tela, i));
  mostrar(0);
  iniciarRotacao();
  enviarTelas();
}

function criarJanela() {
  janela = new BrowserWindow({
    fullscreen: true,
    kiosk: true,
    backgroundColor: "#0f172a",
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: true, contextIsolation: false }
  });
  janela.loadFile(path.join(__dirname, "kiosk.html"));
  janela.webContents.on("did-finish-load", enviarTelas);
  janela.on("resize", ajustarBounds);

  cfg.telas.forEach((tela, i) => criarView(tela, i));
  mostrar(0);
  iniciarRotacao();
}

function abrirPainel(pularSenha) {
  if (painelWin) { painelWin.focus(); return; }
  painelWin = new BrowserWindow({
    parent: janela, modal: true, frame: false, fullscreen: true, alwaysOnTop: true,
    backgroundColor: "#f7f9fa",
    webPreferences: { nodeIntegration: true, contextIsolation: false }
  });
  painelWin._pularSenha = !!pularSenha;
  painelWin.loadFile(path.join(__dirname, "config.html"));
  painelWin.on("closed", () => { painelWin = null; });
}

ipcMain.on("pedir-cfg", (e) => {
  e.sender.send("cfg", { cfg, pularSenha: painelWin ? painelWin._pularSenha : false });
});

ipcMain.on("salvar-config", (e, novo) => {
  cfg = { ...DEFAULT_CONFIG, ...novo };
  cfg.telas = (cfg.telas || DEFAULT_CONFIG.telas).map(normalizarTela).filter((t) => t.url);
  delete cfg.sites;
  try { fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), "utf8"); } catch (x) {}
  reconstruirTelas();
  if (painelWin) painelWin.close();
});

ipcMain.on("fechar-painel", () => { if (painelWin) painelWin.close(); });
ipcMain.on("sair-app", () => app.exit(0));

ipcMain.on("fixar-tela", (e, i) => { fixado = i; mostrar(i); enviarEstado(); });
ipcMain.on("alternar-rodizio", () => {
  fixado = fixado === null ? atual : null;
  enviarEstado();
});
ipcMain.on("abrir-config", () => abrirPainel(false));

function credenciaisFaltando() {
  return (cfg.logins || []).some((l) => l.enabled !== false && (!l.username || !l.password));
}

function registrarAtalhos() {
  globalShortcut.register("Escape", () => abrirPainel(false));
  globalShortcut.register("Right", () => { fixado = null; proxima(); });
  globalShortcut.register("Left", () => { fixado = null; mostrar(atual - 1); });
}

const lock = app.requestSingleInstanceLock();
if (!lock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    cfg = carregarConfig();
    criarJanela();
    registrarAtalhos();
    iniciarAutoUpdate();
    if (credenciaisFaltando()) setTimeout(() => abrirPainel(true), 1500);
  });
}

app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => app.quit());
