process.env.DANGEROUSLY_DEPLOY_VULNERABLE_TANSTACK_START_XSS = "1";

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const srcStatic = path.join(repoRoot, 'case_priority_system', 'static');
const destDashboard = path.join(repoRoot, 'public', 'dashboard');

console.log('[Sync] Copying dashboard assets from', srcStatic, 'to', destDashboard);

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// 1. Copy dashboard static files
copyDirRecursive(srcStatic, destDashboard);

// Vercel clean URLs serve this page at /dashboard without a trailing slash.
// Keep all relative assets inside the published dashboard directory.
const dashboardIndex = path.join(destDashboard, 'index.html');
const dashboardHtml = fs.readFileSync(dashboardIndex, 'utf8');
fs.writeFileSync(dashboardIndex, dashboardHtml.replace('<head>', '<head>\n  <base href="/dashboard/">'));

console.log('[Sync] Dashboard assets synchronized successfully to public/dashboard.');
