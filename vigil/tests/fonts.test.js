import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {applyFontStyles,loadFontStyles} from '../scripts/font-assets.mjs';

const source=readFileSync(new URL('../src/styles/tokens.css',import.meta.url));

test('font optimization falls back independently for absent local faces',()=>{
  assert.equal(applyFontStyles(source,new Map()),source);
  const css=applyFontStyles(source,new Map([['VigilTitle','/* local title subset */']])).toString();
  assert.match(css,/local title subset/);
  assert.doesNotMatch(css,/titlefont\.ttf/);
  assert.match(css,/textfont\.ttf/);
});

test('local subsets preserve relative paths and content-addressed filenames',()=>{
  const styles=loadFontStyles();
  const css=applyFontStyles(source,styles).toString();
  for(const [family,parts] of styles){
    assert.ok(css.includes(parts));
    assert.ok(parts.includes('font-family:'+family));
    assert.ok(parts.includes('unicode-range:U+'));
    for(const [,path,digest] of parts.matchAll(/url\("([.][.]\/fonts\/subsets\/\w+-([0-9a-f]{24})[.]woff2)"\)/g)){
      const data=readFileSync(new URL(path,import.meta.url));
      assert.equal(createHash('sha256').update(data).digest('hex').slice(0,24),digest);
    }
  }
});
