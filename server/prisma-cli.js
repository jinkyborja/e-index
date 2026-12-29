import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(serverDirectory, '..');
const prismaCli = path.join(projectDirectory, 'node_modules', 'prisma', 'build', 'index.js');
const args = process.argv.slice(2);
const environment = { ...process.env };

// `generate` only reads the schema, so installs and builds must not depend on
// database settings. Every other command uses the validated connection URL.
if (args[0] !== 'generate') {
  const { getDatasourceUrl } = await import('./src/datasource-url.js');
  environment.DATABASE_URL = getDatasourceUrl();
}

const result = spawnSync(process.execPath, [prismaCli, ...args], {
  cwd: projectDirectory,
  env: environment,
  stdio: 'inherit'
});

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
