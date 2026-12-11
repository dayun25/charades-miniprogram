/**
 * 读取 GitHub Release JSON，校验 _site/downloads 中已下载的资产，
 * 生成支持「本站同源直链 + 国内多加速代理源 + GitHub 原链」的 manifest.json。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const rawJson = fs.readFileSync(0, 'utf8').trim();
if (!rawJson) {
  process.exit(0);
}

const rel = JSON.parse(rawJson);
const dlDir = path.resolve(process.argv[2] || '_site/downloads');

const rawPrefixes = (process.env.DOWNLOAD_MIRROR_PREFIXES || '').trim();
const proxyPrefixes = rawPrefixes
  ? rawPrefixes
      .split(/[\s,]+/)
      .map((p) => p.trim())
      .filter((p) => /^https:\/\//i.test(p))
  : ['https://ghfast.top/', 'https://gh-proxy.com/'];

const rawExtraBase = (process.env.DOWNLOAD_MIRROR_BASE_URL || '').trim();
const extraBase = /^https:\/\//i.test(rawExtraBase) ? rawExtraBase.replace(/\/+$/, '') : '';

const mirrored = [];
for (const a of rel.assets || []) {
  const name = a?.name || '';
  if (!name) continue;
  const filePath = path.join(dlDir, name);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) continue;

  const buf = fs.readFileSync(filePath);
  const digest = a.digest || `sha256:${crypto.createHash('sha256').update(buf).digest('hex')}`;
  const browserUrl = String(a.browser_download_url || '').trim();
  const mirrorUrls = [];

  if (extraBase) {
    mirrorUrls.push(`${extraBase}/${name}`);
  }
  if (/^https:\/\/github\.com\//i.test(browserUrl)) {
    for (const prefix of proxyPrefixes) {
      const candidate = `${prefix.replace(/\/+$/, '')}/${browserUrl}`;
      if (!mirrorUrls.includes(candidate)) {
        mirrorUrls.push(candidate);
      }
    }
  }

  mirrored.push({
    name,
    size: buf.length,
    mirror_url: `./downloads/${name}`,
    mirror_urls: mirrorUrls,
    browser_download_url: browserUrl,
    digest,
    download_count: a.download_count || 0
  });
}

const out = {
  tag_name: rel.tag_name || '',
  name: rel.name || '',
  published_at: rel.published_at || '',
  html_url: rel.html_url || '',
  body: rel.body || '',
  assets: mirrored
};

fs.mkdirSync(dlDir, { recursive: true });
fs.writeFileSync(path.join(dlDir, 'manifest.json'), JSON.stringify(out, null, 2), 'utf8');
console.log(`Mirrored ${mirrored.length} release assets for ${out.tag_name}`);
