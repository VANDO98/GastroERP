import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

function apkMimePlugin(): Plugin {
  return {
    name: 'serve-apk-mime',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0];
        if (!cleanUrl.toLowerCase().endsWith('.apk')) {
          return next();
        }
        const safeName = path.basename(cleanUrl);
        const apkPath = path.resolve(process.cwd(), 'public', safeName);
        if (!fs.existsSync(apkPath)) {
          return next();
        }
        const stat = fs.statSync(apkPath);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.setHeader('Content-Length', String(stat.size));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(apkPath).pipe(res);
      });
    }
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const frontendPort = Number(env.VITE_PORT || 5180);
  const apiPort = Number(env.PORT || env.VITE_API_PORT || 3080);
  const apiTarget = `http://localhost:${apiPort}`;

  return {
    plugins: [react(), apkMimePlugin()],
    server: {
      host: '0.0.0.0',
      port: frontendPort,
      strictPort: true,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true
        },
        '/socket.io': {
          target: apiTarget,
          ws: true,
          changeOrigin: true
        }
      }
    }
  };
})
