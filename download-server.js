const http = require("http");
const fs = require("fs");
const path = require("path");

const EXE = path.join(__dirname, "dist", "FALX-Painel-Setup-1.0.0.exe");
const PORT = 8999;

const pagina = `<!doctype html><html lang="pt-br"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>FALX Painel - Download</title>
<style>
  :root{--primary:rgb(43,189,199);--dark:rgb(24,132,141)}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
    font-family:"Segoe UI",system-ui,sans-serif;
    background:linear-gradient(155deg,var(--primary),var(--dark));color:#fff;padding:24px}
  .card{background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.22);
    border-radius:20px;padding:40px 36px;max-width:420px;width:100%;text-align:center;
    backdrop-filter:blur(8px)}
  h1{font-size:24px;margin:0 0 8px}
  p{font-size:15px;color:rgba(255,255,255,.85);margin:0 0 26px;line-height:1.5}
  a.btn{display:block;background:#fff;color:var(--dark);text-decoration:none;
    padding:16px;border-radius:12px;font-size:17px;font-weight:700}
  a.btn:hover{background:#f0fdff}
  .obs{font-size:12px;color:rgba(255,255,255,.7);margin-top:18px;line-height:1.5}
</style></head><body>
<div class="card">
  <h1>FALX Painel</h1>
  <p>Quiosque Cobli + VS Connect em tela cheia, com login automático.</p>
  <a class="btn" href="/baixar">Baixar instalador (.exe)</a>
  <p class="obs">No Windows: se aparecer "Windows protegeu seu PC", clique em
  <b>Mais informações &rarr; Executar assim mesmo</b>. Não precisa de admin.</p>
</div></body></html>`;

http.createServer((req, res) => {
  if (req.url === "/baixar") {
    if (!fs.existsSync(EXE)) { res.writeHead(404); return res.end("instalador nao encontrado"); }
    const stat = fs.statSync(EXE);
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": stat.size,
      "Content-Disposition": 'attachment; filename="FALX-Painel-Setup.exe"'
    });
    fs.createReadStream(EXE).pipe(res);
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(pagina);
}).listen(PORT, () => console.log("download server em http://localhost:" + PORT));
