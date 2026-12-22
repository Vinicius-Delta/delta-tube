import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'fs';
import { resolve, join } from 'path';

function getAllTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      results.push(...getAllTsFiles(fullPath));
    } else if (fullPath.endsWith('.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

export function scanForChromeReferences(sourceCode: string): string[] {
  // Strip comments before checking for `chrome.` or `chrome` identifier
  const withoutComments = sourceCode
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  const matches = withoutComments.match(/\bchrome\b/g);
  return matches ?? [];
}

describe('project scaffolding and constraints', () => {
  it('enforces that src/core contains no chrome.* API references', () => {
    const coreDir = resolve(__dirname, '../src/core');
    const files = getAllTsFiles(coreDir);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const content = readFileSync(file, 'utf-8');
      const violations = scanForChromeReferences(content);
      expect(
        violations,
        `Found forbidden 'chrome' reference in ${file}`
      ).toEqual([]);
    }
  });

  it('detects when a chrome reference is present in source code', () => {
    expect(
      scanForChromeReferences('chrome.storage.local.get("x")').length
    ).toBeGreaterThan(0);
    expect(
      scanForChromeReferences('// chrome.storage in comment is ignored').length
    ).toBe(0);
  });

  it('has a valid MV3 manifest with required permissions and entry points', () => {
    const manifestPath = resolve(__dirname, '../public/manifest.json');
    expect(existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(
      expect.arrayContaining(['storage', 'sidePanel'])
    );
    expect(manifest.host_permissions).toEqual(
      expect.arrayContaining([
        'https://www.youtube.com/*',
        'https://openrouter.ai/*',
      ])
    );
    expect(manifest.background?.service_worker).toBe('background.js');
    expect(manifest.side_panel?.default_path).toBe('src/sidepanel/index.html');
    expect(manifest.options_page).toBe('src/options/index.html');
    expect(manifest.content_scripts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          matches: ['https://www.youtube.com/*'],
          js: ['content.js'],
        }),
        expect.objectContaining({
          matches: ['https://www.youtube.com/*'],
          js: ['main-world-helper.js'],
          world: 'MAIN',
        }),
      ])
    );

    // Verify all declared extension icons exist and have exact PNG IHDR pixel dimensions
    const expectedSizes = ['16', '32', '48', '128'];
    for (const sizeKey of expectedSizes) {
      const expectedDim = Number(sizeKey);
      const topIconRel = manifest.icons?.[sizeKey];
      const actionIconRel = manifest.action?.default_icon?.[sizeKey];
      expect(topIconRel).toBe(`icons/icon-${sizeKey}.png`);
      expect(actionIconRel).toBe(`icons/icon-${sizeKey}.png`);

      const iconPath = resolve(__dirname, '../public', topIconRel);
      expect(existsSync(iconPath)).toBe(true);
      const buf = readFileSync(iconPath);
      // PNG signature (8 bytes) + IHDR length (4) + 'IHDR' (4) -> width (4B BE at offset 16), height (4B BE at offset 20)
      expect(buf.subarray(0, 8)).toEqual(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
      );
      expect(buf.readUInt32BE(16)).toBe(expectedDim);
      expect(buf.readUInt32BE(20)).toBe(expectedDim);
    }
  });
});
