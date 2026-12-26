import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyReleaseAsset,
  compareSemver,
  isNewerVersion,
  pickPlatformAssets,
} from './updater';

test('compareSemver and isNewerVersion compare release tags accurately', () => {
  assert.equal(compareSemver('0.0.5', 'v0.0.5'), 0);
  assert.equal(isNewerVersion('0.0.5', 'v0.0.6'), true);
  assert.equal(isNewerVersion('0.0.5', '0.1.0'), true);
  assert.equal(isNewerVersion('0.0.5', '0.0.5'), false);
  assert.equal(isNewerVersion('0.1.0', '0.0.9'), false);
  assert.equal(isNewerVersion('0.0.5-beta.1', '0.0.5'), true);
  assert.equal(isNewerVersion('0.0.5', '0.0.5-beta.1'), false);
});

test('pickPlatformAssets selects .exe first on Windows and .AppImage first on Linux', () => {
  const assets = [
    classifyReleaseAsset({
      name: 'opennote_0.0.6_amd64.deb',
      size: 12_000_000,
      browser_download_url: 'https://github.com/Sudo-Chamroeun/opennote/releases/download/v0.0.6/opennote_0.0.6_amd64.deb',
    }),
    classifyReleaseAsset({
      name: 'opennote_0.0.6_x64_en-US.msi',
      size: 14_000_000,
      browser_download_url: 'https://github.com/Sudo-Chamroeun/opennote/releases/download/v0.0.6/opennote_0.0.6_x64_en-US.msi',
    }),
    classifyReleaseAsset({
      name: 'opennote_0.0.6_x64-setup.exe',
      size: 13_500_000,
      browser_download_url: 'https://github.com/Sudo-Chamroeun/opennote/releases/download/v0.0.6/opennote_0.0.6_x64-setup.exe',
    }),
    classifyReleaseAsset({
      name: 'opennote_0.0.6_amd64.AppImage',
      size: 15_000_000,
      browser_download_url: 'https://github.com/Sudo-Chamroeun/opennote/releases/download/v0.0.6/opennote_0.0.6_amd64.AppImage',
    }),
  ];

  const win = pickPlatformAssets(assets, 'windows');
  assert.equal(win.primary?.kind, 'exe');
  assert.equal(win.alternates.length, 1);
  assert.equal(win.alternates[0].kind, 'msi');

  const linux = pickPlatformAssets(assets, 'linux');
  assert.equal(linux.primary?.kind, 'appimage');
  assert.equal(linux.alternates.length, 1);
  assert.equal(linux.alternates[0].kind, 'deb');
});
