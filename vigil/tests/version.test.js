import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {APP_VERSION,RELEASE_NAME} from '../src/core/diagnostics.js';
import {aboutPanel} from '../src/ui/views/about.js';
import {readStyles} from './support/styles.js';

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('当前版本、发布名、更新日志与各处文档一致',()=>{
    const pkg=JSON.parse(read('package.json'));
    const version=pkg.version.replaceAll('.','\\.');
    assert.equal(APP_VERSION,pkg.version);
    assert.match(RELEASE_NAME,/^\p{Script=Han}{2}$/u);
    assert.match(pkg.description,new RegExp(`v${version}`));
    assert.match(read('index.html'),new RegExp(`class="sidebar-version">v${version}<`));
    assert.match(read('README.md'),new RegExp(`^# 不眠手记 · VIGIL Inkpress ${version}$`,'m'));
    assert.match(read('CHANGELOG.md'),/^## v1\.7\.7 · 墨笺/m);
    assert.match(read('CHANGELOG.md'),new RegExp(`^## v${version} · ${RELEASE_NAME}$`,'m'));
    assert.ok(read('docs/ARCHITECTURE.md').includes(`版本 ${pkg.version}`));
    assert.ok(read('docs/PRODUCT.md').includes(pkg.version));
    assert.ok(read('docs/USER-GUIDE.md').includes(`适用版本 ${pkg.version}`));
    const about=aboutPanel({entries:[],drafts:[],backups:[],aboutDiagnostics:null});
    assert.ok(about.includes(`版本 ${pkg.version} · ${RELEASE_NAME}`));
  });
}

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('关于页显示当前版本名与亮点，文档链接为相对路径且文件存在',()=>{
    const {version}=JSON.parse(read('package.json'));
    assert.equal(APP_VERSION,version);
    const html=aboutPanel({entries:[],drafts:[],backups:[],aboutDiagnostics:null});
    assert.match(html,new RegExp(`版本 ${version.replace(/\./g,'\\.')} · ${RELEASE_NAME}`));
    assert.doesNotMatch(html,/同题同序|页面标题统一/);
    const links=[...html.matchAll(/href="([^"]+\.md)"/g)].map(m=>m[1]);
    assert.ok(links.length>=3);
    for(const link of links){
      assert.ok(!link.startsWith('/'),`${link} must be relative (sub-path deployment)`);
      assert.ok(existsSync(new URL('../'+link,import.meta.url)),link);
    }
  });

  test('文档按主题合并；不再有版本号命名的样式、文档、截图与测试脚本',()=>{
    const docs=readdirSync(new URL('../docs/',import.meta.url)).sort();
    assert.deepEqual(docs,['ARCHITECTURE.md','CHANGELOG-original.md','DEPLOY.md','GITHUB.md','PRODUCT.md','QA.md','USER-GUIDE.md']);
    const styles=readdirSync(new URL('../src/styles/',import.meta.url));
    assert.ok(styles.every(f=>!/\d{3}/.test(f)),styles.join(','));
    const css=readStyles();
    assert.doesNotMatch(css,/--v1[0-9]{2}-|\.settings-153|@layer vigil-/);
    const scripts=readdirSync(new URL('../scripts/',import.meta.url));
    assert.ok(scripts.every(f=>!/\d{3}/.test(f)),scripts.join(','));
    const tests=readdirSync(new URL('./',import.meta.url)).filter(f=>f.endsWith('.test.js'));
    assert.ok(tests.every(f=>!/\d{3}|^(?:hotfix|repair|release)-/.test(f)),tests.join(','));
    for(const file of ['README.md','src/ui/views/about.js'])
      for(const m of read(file).matchAll(/docs\/([\w.-]+\.md)/g))
        assert.ok(docs.includes(m[1]),`${file} links to docs/${m[1]}`);
  });

  test('scripts/version.mjs 以 package.json 为准检查所有版本号，部署前强制校验',async()=>{
    const {spawnSync}=await import('node:child_process');
    const r=spawnSync(process.execPath,['scripts/version.mjs','--check'],{cwd:new URL('..',import.meta.url),encoding:'utf8'});
    assert.equal(r.status,0,r.stdout+r.stderr);
    assert.doesNotMatch(r.stdout,/✖/);
    assert.match(read('scripts/deploy.mjs'),/scripts\/version\.mjs','--check'/);
    assert.match(read('version.cmd'),/node scripts\\version\.mjs/);
  });
}
