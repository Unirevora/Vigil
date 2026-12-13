import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {KATEX_VERSION,mathToHtml,findInlineMath} from '../src/core/math.js';
import {renderMarkdown} from '../src/core/markdown.js';
import {sanitizeStyledTag,sanitizeTypographyStyle} from '../src/core/safe-html.js';
import {markdownQuoteAt,inlineSegments,markdownHeading} from '../src/editor/live-markdown.js';
import {readStyles} from './support/styles.js';

{
  test('KaTeX 原生 MathML 行内与块级输出真实渲染标记',()=>{
    assert.match(KATEX_VERSION,/^0\.\d+\.\d+/);
    assert.match(mathToHtml('E=mc^2'),/<math/);
    assert.match(mathToHtml('\\frac{a}{b}',{displayMode:true}),/<mfrac/);
    assert.match(renderMarkdown('行内 $E=mc^2$ 公式'),/class="math-inline"[^>]*>.*<math/s);
    assert.match(renderMarkdown('$$\n\\frac{a}{b}\n$$'),/class="math-display"[^>]*>.*<math/s);
    assert.match(renderMarkdown('\\[\n\\sum_{i=1}^n i\n\\]'),/class="math-display"[^>]*>.*<math/s);
  });

  test('数学公式扫描跳过转义符与货币、识别 \\( ... \\)',()=>{
    const found=findInlineMath('价格 \\$5；$E=mc^2$ 与 \\(x+y\\)');
    assert.deepEqual(found.map(x=>x.latex),['E=mc^2','x+y']);
  });

  test('数学渲染不将 HTML 和不可信 KaTeX 指令当脚本执行',()=>{
    const malicious='<script>alert("x")</script>';
    const html=renderMarkdown(`${malicious}\n\n$\\href{javascript:alert(1)}{bad}$`);
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(!html.includes('href="javascript:'));
    assert.ok(!mathToHtml('\\htmlClass{evil}{a}').includes('class="evil"'));
  });

  test('Markdown 阅读模式包含表格、任务复选框与内部手记链接',()=>{
    const html=renderMarkdown('| 名称 | 数值 |\n| --- | --- |\n| 记录 | $x^2$ |\n\n- [x] 完成\n- [ ] 未完\n\n[[一封家书]]');
    assert.match(html,/<table>/);
    assert.match(html,/<math/);
    assert.match(html,/type="checkbox" disabled checked/);
    assert.match(html,/class="wiki-link"/);
  });
}

{
  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('H1-H6 in reading & editing, H4 has distinct typography',()=>{
   for(let level=1;level<=6;level++){
    const text='#'.repeat(level)+' 段落标题';
    assert.match(renderMarkdown(text),new RegExp(`<h${level}>段落标题<\\/h${level}>`));
    assert.equal(markdownHeading(text).level,level);
   }
   const css=readStyles();
   assert.match(css,/\.article-content h4\{/);
   assert.match(css,/\.cm-live-heading\.cm-live-h4\{/);
   assert.match(css,/\.cm-live-heading\.cm-live-h5\{/);
   assert.match(css,/\.cm-live-heading\.cm-live-h6\{/);
  });

  test('Obsidian callouts, custom titles, folding, nesting and normal quote',()=>{
   const tip=renderMarkdown('> [!tip]+ 写作提醒\n> **记得**整理材料。');
   assert.match(tip,/<details class="vigil-callout/);
   assert.match(tip,/data-callout="tip" open/);
   assert.match(tip,/写作提醒/);
   assert.match(tip,/<strong>记得<\/strong>/);
   const closed=renderMarkdown('> [!question]- 收起\n> 答案');
   assert.match(closed,/<details class="vigil-callout/);
   assert.doesNotMatch(closed,/data-callout="question" open/);
   const nested=renderMarkdown('> [!question] 外层\n> > [!note] 内层\n> > 本文');
   assert.equal((nested.match(/class="vigil-callout /g)||[]).length,2);
   const quote=renderMarkdown('> 普通引用\n> 第二行');
   assert.match(quote,/<blockquote class="markdown-quote">/);
   assert.doesNotMatch(quote,/\[!note\]/);
   // Obsidian/CommonMark lazy continuation: a non-blank text line continues the quote.
   assert.equal(markdownQuoteAt(['> [!tip] 提示','> 内容','下一行'],0).end,2);
   assert.equal(markdownQuoteAt(['> [!tip] 提示','> 内容','','下一行'],0).end,1);
   assert.equal(markdownQuoteAt(['> [!tip] 提示','> 内容','# 标题'],0).end,1);
   assert.match(renderMarkdown('> 引用\n懒续行\n\n后文'),/<p>引用 懒续行<\/p><\/blockquote><p>后文<\/p>/);
   assert.match(renderMarkdown('> [!todo] 事项\n> 内容'),/callout-todo/);
  });

  test('typography HTML styles render through allowlist and retain classes',()=>{
   const md=renderMarkdown('<span class="font-kai" style="font-family: KaiTi; font-size: 20px">以字会友</span>');
   assert.match(md,/class="font-kai"/);
   assert.match(md,/font-family: KaiTi/);
   assert.match(md,/font-size: 20px/);
   const block=renderMarkdown('<div class="font-song" style="text-align: center">纸上有山川</div>');
   assert.match(block,/<div class="font-song" style="text-align: center">纸上有山川<\/div>/);
   const live=inlineSegments('<span style="font-family: KaiTi">一字一句</span>');
   assert.equal(live[0].type,'styled');
   assert.equal(live[0].css,'font-family: KaiTi');
  });

  test('HTML XSS is escaped; CSS style and attrs never execute',()=>{
   const malicious=renderMarkdown('<script>alert(1)</script>\n\n<span onclick="alert(1)" style="background:url(javascript:alert(1));color:#aabbcc">文字</span>');
   assert.doesNotMatch(malicious,/<script>/i);
   assert.doesNotMatch(malicious,/onclick=/i);
   assert.doesNotMatch(malicious,/background:/i);
   assert.match(malicious,/<span style="color: #aabbcc">文字<\/span>/);
   assert.equal(sanitizeStyledTag('<iframe src="https://evil">'),null);
   assert.equal(sanitizeStyledTag('<span onmouseover="alert(1)">'),'<span>');
   assert.equal(sanitizeTypographyStyle('font-family: url(https://bad); color: #c2a'), 'color: #c2a');
   assert.match(renderMarkdown('<img src=x onerror=alert(1)>'),/&lt;img/);
  });
}
