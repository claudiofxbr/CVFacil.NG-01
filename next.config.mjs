const isDev = process.env.NODE_ENV !== 'production';

// 'unsafe-inline' em script-src é necessário: o Next injeta scripts inline e o
// preview do currículo roda em srcdoc com <script> próprio. Trocar por nonce exige middleware.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} https://cdn.tailwindcss.com https://cdnjs.cloudflare.com https://unpkg.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://lh3.googleusercontent.com https://api.dicebear.com",
  "connect-src 'self' https://generativelanguage.googleapis.com https://cdnjs.cloudflare.com",
  "worker-src 'self' blob: https://unpkg.com",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://pagamento.sandbox.pagbank.com.br https://pagseguro.uol.com.br",
  "frame-ancestors 'none'",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    API_KEY: process.env.API_KEY,
  },
  // Disable strict mode if it causes double-renders that confuse the user (optional)
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  // Oculta a assinatura do framework nas respostas.
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
        ],
      },
    ];
  },
};

export default nextConfig;
