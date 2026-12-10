// Tiny static server for the update-test feed. Runs on the CI runner only: it serves the freshly
// built installer and latest.yml on 127.0.0.1 so the installed app can take a real update
// without anything being published.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const dir = process.argv[2] || "feed";
const port = Number(process.argv[3] || 8080);
const types = { ".yml": "text/yaml", ".exe": "application/octet-stream", ".apk": "application/octet-stream" };

http
  .createServer((req, res) => {
    const name = decodeURIComponent((req.url || "/").split("?")[0]).replace(/^\/+/, "");
    const file = path.join(dir, name);
    if (!name || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, {
      "content-type": types[path.extname(file)] || "application/octet-stream",
      "content-length": fs.statSync(file).size,
    });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, "127.0.0.1", () => console.log(`feed on http://127.0.0.1:${port}/`));
