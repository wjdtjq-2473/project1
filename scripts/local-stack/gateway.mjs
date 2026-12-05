// Dev/test only: tiny stand-in for Supabase's API gateway (Kong).
// Routes /auth/v1/* -> GoTrue and /rest/v1/* -> PostgREST.
import http from "node:http";

const ROUTES = [
  { prefix: "/auth/v1", port: Number(process.env.AUTH_PORT ?? 54332) },
  { prefix: "/rest/v1", port: Number(process.env.REST_PORT ?? 54331) },
];
const PORT = Number(process.env.GATEWAY_PORT ?? 54321);

http
  .createServer((req, res) => {
    const route = ROUTES.find((r) => req.url === r.prefix || req.url.startsWith(`${r.prefix}/`) || req.url.startsWith(`${r.prefix}?`));
    if (!route) {
      res.writeHead(404, { "content-type": "application/json" });
      return res.end(JSON.stringify({ message: "no route" }));
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": req.headers.origin ?? "*",
        "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
        "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        "access-control-allow-credentials": "true",
      });
      return res.end();
    }
    const path = req.url.slice(route.prefix.length) || "/";
    const upstream = http.request(
      { host: "127.0.0.1", port: route.port, path, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${route.port}` } },
      (up) => {
        res.writeHead(up.statusCode ?? 502, { ...up.headers, "access-control-allow-origin": req.headers.origin ?? "*" });
        up.pipe(res);
      },
    );
    upstream.on("error", () => {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: "upstream unavailable" }));
    });
    req.pipe(upstream);
  })
  .listen(PORT, "127.0.0.1", () => console.log(`gateway on http://localhost:${PORT}`));
