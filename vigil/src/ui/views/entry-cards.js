import {icon} from '../icons.js';
import {escapeHtml,humanDate,editorialMonthLabel} from '../../core/format.js';
import {entryWords,entrySummary} from '../../core/entries.js';

// End on a month boundary where possible. Bound even a single very busy month.
export function nextPageEnd(entries,start=0){
  const end=Math.min(entries.length,start+36);
  if(end===entries.length)return end;
  for(let i=end;i>=start+12;i--){
    if(entries[i].date.slice(0,7)!==entries[i-1].date.slice(0,7))return i;
  }
  return end;
}

export function entryPage(entries,active,directory,start=0){
  const end=nextPageEnd(entries,start);
  const cards=entriesCards(entries,active?'已筛选':'',{editorial:true,directory,start,end});
  return cards+(end<entries.length
    ? `<button class="btn btn-quiet entry-more" data-action="entry-more" data-offset="${end}">继续翻阅 · 余 ${entries.length-end} 篇</button>`
    : '');
}

export function entriesCards(entries,query='',{editorial=false,directory=false,start=0,end=entries.length}={}){
  if(!entries.length) return `<div class="empty"><div class="empty-icon">${icon('book')}</div><h3>${query?'没有找到相关手记':'还没有写下手记'}</h3><p>${query?'试试其他关键词':'从今天开始吧。'}</p><button class="btn btn-primary" data-action="${query?'clear-search':'new'}">${query?'清除筛选':'开始写作'}</button></div>`;
  const monthTotals=new Map();
  if(editorial){
    for(const item of entries){
      const ym=String(item.date||'').slice(0,7);
      monthTotals.set(ym,(monthTotals.get(ym)||0)+1);
    }
  }
  const showDividers=editorial && entries.length>=2;
  let lastMonth=entries[start-1]?.date.slice(0,7)||'';
  const chunks=[];
  for(let index=start;index<end;index++){
    const e=entries[index];
    const ym=String(e.date||'').slice(0,7);
    if(showDividers && ym && ym!==lastMonth){
      lastMonth=ym;
      const label=editorialMonthLabel(ym);
      chunks.push(`<div class="editorial-month-divider" role="separator" aria-label="${escapeHtml(label)}">
        <span class="editorial-month-title">${escapeHtml(label)}</span>
        <span class="editorial-month-rule" aria-hidden="true"></span>
        <small class="editorial-month-count">${monthTotals.get(ym)||0} 篇</small>
      </div>`);
    }
    const words=entryWords(e);
    const star=`<button class="favorite-button ${e.favorite?'is-favorite':''}" data-action="favorite" data-id="${escapeHtml(e.id)}" aria-pressed="${Boolean(e.favorite)}" title="${e.favorite?'取消收藏':'收藏手记'}" aria-label="${e.favorite?'取消收藏':'收藏手记'}">${icon('star')}</button>`;
    if(directory){
      chunks.push(`<article class="directory-entry" data-entry-card="${escapeHtml(e.id)}">
        <button data-action="read" data-id="${escapeHtml(e.id)}">
          <time datetime="${escapeHtml(e.date)}" aria-label="${escapeHtml(humanDate(e.date))}">${escapeHtml(e.date.slice(-2))} 日</time>
          <span>${escapeHtml(e.title||'未命名手记')}</span><small>${words} 字</small>
        </button>${star}
      </article>`);
      continue;
    }
    const lead=editorial && index===0 && entries.length>=2;
    const summary=entrySummary(e,lead?150:90);
    const classes=['note-card',lead?'note-card-lead':''].filter(Boolean).join(' ');
    chunks.push(`<article class="${classes}" data-entry-card="${escapeHtml(e.id)}">
      <button class="note-link" data-action="read" data-id="${escapeHtml(e.id)}">
        <div class="note-date"><span>${escapeHtml(humanDate(e.date))}</span>${lead?'<span class="note-lead-badge">卷首</span>':''}<span class="note-words">${words} 字</span></div>
        <h3>${escapeHtml(e.title||'未命名手记')}</h3>
        <p>${escapeHtml(summary)}</p>
        <div class="note-tags">${(e.tags||[]).slice(0,lead?5:3).map(tag=>`<span class="pill">${escapeHtml(tag)}</span>`).join('')}
          ${e.mood?`<span class="pill mood">${escapeHtml(e.mood)}</span>`:''}</div>
      </button>
      ${star}
    </article>`);
  }
  return chunks.join('');
}
