import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve, sep } from "node:path";

// Serves the static export the way a static host does, so the app suite tests what ships.

const ROOT = resolve("out");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  // Module workers refuse any other type.
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/** The file a path names: itself, `<path>.html` or `<path>/index.html`. null if none, or if it would leave `out/`. */
async function find(pathname: string): Promise<string | null> {
  const candidates = pathname === "/" ? ["/index.html"] : [pathname, `${pathname}.html`, `${pathname}/index.html`];
  for (const candidate of candidates) {
    const file = resolve(ROOT, `.${candidate}`);
    if (!file.startsWith(ROOT + sep)) return null;
    const info = await stat(file).catch(() => null);
    if (info?.isFile()) return file;
  }
  return null;
}

const decode = (url: string | undefined): string | null => {
  try {
    return decodeURIComponent(new URL(url ?? "/", "http://127.0.0.1").pathname);
  } catch {
    return null;
  }
};

export interface StaticServer {
  origin: string;
  close: () => Promise<void>;
}

/** Starts a server for `out/` on a free port of 127.0.0.1. Throws if there is no build to serve. */
export async function startStaticServer(): Promise<StaticServer> {
  if (!existsSync(join(ROOT, "index.html"))) throw new Error(`${join(ROOT, "index.html")} is missing: run npm run build first`);
  const server = createServer((request, response) => {
    const pathname = decode(request.url);
    void (pathname === null ? Promise.resolve(null) : find(pathname)).then((file) => {
      const status = file ? 200 : 404;
      const body = file ?? join(ROOT, "404.html");
      response.writeHead(status, { "Content-Type": TYPES[extname(body)] ?? "application/octet-stream" });
      createReadStream(body).pipe(response);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise((done, fail) => server.close((error) => (error ? fail(error) : done()))),
  };
}
