// Run from frontend with esbuild and playwright-core on NODE_PATH and Chromium installed.
const { chromium } = require('playwright-core');
const esbuild = require('esbuild');
const assert = require('node:assert/strict');
const JSZip = require('jszip');

async function run() {
  const zip = new JSZip();
  const expected = 'Q2 operating profit ₹8 crore & margin 12%';
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' +
    expected.replace('&', '&amp;') + '</w:t></w:r></w:p></w:body></w:document>');
  const bytes = await zip.generateAsync({ type: 'base64' });
  const bundle = await esbuild.build({
    entryPoints: ['src/lib/docx-text.ts'], platform: 'browser', bundle: true,
    write: false, globalName: 'docxReader',
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    const page = await browser.newPage({ offline: true });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const parse = data => page.evaluate(base64 => {
      const file = new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], 'call.docx');
      return docxReader.extractDocxText(file);
    }, data);
    assert.equal((await parse(bytes)).trim(), expected);
    await assert.rejects(parse('YWJj'));
    assert.equal((await parse(bytes)).trim(), expected);
    console.log('Offline DOCX text, invalid document rejection and recovery passed');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
