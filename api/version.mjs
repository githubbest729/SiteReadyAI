import { readFileSync } from 'node:fs';
import { join } from 'node:path';

let packageVersion = '2.0.0';
try {
  const pkgRaw = readFileSync(join(process.cwd(), 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw);
  if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
    packageVersion = pkg.version.trim();
  }
} catch {
  // Fallback to default version if package.json is not readable at runtime
}

export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.end(JSON.stringify({ ok: false, error: 'method_not_allowed', message: 'Use GET.' }));
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  res.end(
    JSON.stringify({
      ok: true,
      name: 'siteready-ai',
      version: packageVersion,
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
      commitSha: process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT_SHA || 'local',
      nodeVersion: process.version,
    })
  );
}
