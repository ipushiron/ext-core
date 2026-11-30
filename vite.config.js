import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  const environment = loadEnv(mode, process.cwd(), '');
  const developmentOrigin = environment.DEV_ORIGIN || 'http://127.0.0.1:5173';
  const hostURL = new URL(
    environment.HOST_URL ||
      (command === 'serve' ? developmentOrigin : 'http://127.0.0.1:4173/'),
  );
  if (!hostURL.pathname.endsWith('/')) hostURL.pathname += '/';

  const allowedOrigins = [
    /^https:\/\/(?:www\.)?agar\.io$/,
    /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/,
  ];

  return {
    // Keep Vite output relative and inject <base href> so document.write
    // loaders resolve assets without rewriting HTML.
    base: './',
    plugins: [
      {
        name: 'agar-base-href',
        transformIndexHtml: {
          order: 'post',
          handler() {
            return [
              {
                tag: 'base',
                attrs: { href: hostURL.href },
                injectTo: 'head-prepend',
              },
            ];
          },
        },
      },
    ],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      origin: developmentOrigin,
      cors: { origin: allowedOrigins },
    },
    preview: {
      host: '127.0.0.1',
      port: 4173,
      strictPort: true,
      cors: { origin: allowedOrigins },
    },
    build: {
      target: 'es2020',
      outDir: 'dist',
    },
  };
});
