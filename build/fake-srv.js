const http = require("http");
const base = "http://127.0.0.1:PORTX";
const fake = Buffer.alloc(300 * 1024, 7);
const srv = http.createServer((req, res) => {
  if (req.url === "/latest") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({
      tag_name: "v9.9.9",
      assets: [{ name: "Inventario.Banda.Servidor.Setup.9.9.9.exe", browser_download_url: `${base}/f.exe`, size: fake.length }],
    }));
  }
  if (req.url === "/f.exe") { res.setHeader("Content-Length", fake.length); return res.end(fake); }
  res.statusCode = 404; res.end("{}");
});
srv.listen(PORTX, "127.0.0.1", () => console.log("fake srv en", PORTX));
