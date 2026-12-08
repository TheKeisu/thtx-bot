import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const repository = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '';
const owner = process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '';
const userSite = repository.toLowerCase() === `${owner.toLowerCase()}.github.io`;
const base = process.env.GITHUB_ACTIONS === 'true' && repository && !userSite ? `/${repository}/` : '/';

export default defineConfig({
  base,
  plugins: [react()],
  build: { sourcemap: false, target: 'es2020' },
  server: { host: '0.0.0.0' },
});
