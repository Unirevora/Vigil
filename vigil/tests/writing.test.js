import test from 'node:test';
import assert from 'node:assert/strict';
import {editorView} from '../src/ui/views/editor.js';
import {readStyle} from './support/styles.js';

test('写作工具复用三态按钮，并将字数和草稿状态放在一起',()=>{
  const html=editorView({editorMode:'source',draft:{title:'',content:'墨迹',tags:[]}});
  assert.equal(html.match(/data-action="editor-mode"/g)?.length,3);
  assert.equal(html.match(/id="editorWordCount"/g)?.length,1);
  assert.match(html,/editorWordCount">2 字<\/span>\s*<span class="draft-status"/);
  assert.match(html,/id="writingFollow">打字机滚动/);
  assert.match(html,/id="writingHide">专注时收起工具栏/);
  assert.match(html,/class="writing-selection"[^>]+hidden>/);
});

test('共同版心与窄屏工具栏约束',async()=>{
  const editor=await readStyle('editor'),reader=await readStyle('reader');
  for(const css of [editor,reader]){
    for(const token of ['measure','leading','spacing','size'])assert.ok(css.includes('--prose-'+token));
  }
  assert.match(editor,/\.editor-toolbar-slim\{order:1/);
  assert.match(editor,/--visible-frame/);
  assert.doesNotMatch(editor,/\.refined-editor \.unified-edit-host \.CodeMirror\{font-size:15px/);
  assert.doesNotMatch(reader,/\.reading-paper \.article-content\{font-size:15px/);
});
