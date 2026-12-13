import {icon} from '../ui/icons.js';
import {writeAppearance,mixHex,contrastInk,hexToRgb,sidebarPalette} from '../appearance/settings.js';
import {showToast} from '../ui/feedback.js';
// Font stack constants, defined once at module level (not rebuilt per applyAppearance call).
const FONT_STACKS={
  song:'"Songti SC","STSong","Noto Serif CJK SC",serif',
  sans:'"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif',
  kai:'"KaiTi","Kaiti SC","STKaiti",serif'
};
export function createAppearanceController({state,storage,$,visualAssets,spectralDrape,floatingSurfaces,getGlass}){
  let lastAppearanceSignature='';
  function applyTheme(){
    state.theme=state.appearance.theme;
    document.documentElement.dataset.theme=state.theme;
    const node=$('.theme-button');
    if(node){
      node.innerHTML=icon(state.theme==='paper'?'moon':'sun');
      node.setAttribute('aria-label',state.theme==='paper'?'切换至夜间主题':'切换至日间主题');
      node.title=state.theme==='paper'?'切换至夜间主题':'切换至日间主题';
    }
    applyAppearance();
  }
  function applyAppearance(){
    const urls=visualAssets.urls();
    const sig=JSON.stringify(state.appearance)+state.theme+(urls.backgroundURL||'')+(urls.heroURL||'');
    const hero=$('.hero-scene img');
    if(hero){
      const custom=state.appearance.heroMode==='custom'&&urls.heroURL;
      hero.parentElement.classList.toggle('custom-scene',Boolean(custom));
      const source=custom||'assets/typewriter-still-life.webp';
      if(hero.getAttribute('src')!==source)hero.src=source;
    }
    if(sig===lastAppearanceSignature)return;
    lastAppearanceSignature=sig;
    const a=state.appearance,r=document.documentElement.style;
    const primary=a.accent;
    const palette=sidebarPalette(a.accent,a.sidebarTone,state.theme==='night');
    const sidebarAlpha=(a.sidebarGlass/100);
    const rgb=h=>hexToRgb(h).join(',');
    r.setProperty('--sidebar-glass-top',`rgba(${rgb(palette.top)},${sidebarAlpha.toFixed(2)})`);
    r.setProperty('--sidebar-glass-bottom',`rgba(${rgb(palette.bottom)},${Math.min(.97,sidebarAlpha+.09).toFixed(2)})`);
    r.setProperty('--sidebar-solid',palette.top);
    r.setProperty('--sidebar-accent-ink',palette.active);
    r.setProperty('--sidebar-edge',palette.edge);
    r.setProperty('--sidebar-glass-blur',a.sidebarBlur+'px');
    r.setProperty('--sidebar-dim',`${Math.round(17+(1-sidebarAlpha)*18)}%`);
    const glassHex=mixHex(a.accent,state.theme==='night'?'#27282d':'#eaf2ec',state.theme==='night'?.90:.90);
    const glassBase=hexToRgb(glassHex);
    r.setProperty('--glass-material',`rgba(${glassBase.join(',')},${(a.glassTint/100).toFixed(2)})`);
    r.setProperty('--glass-foreground',state.theme==='night'?'#f5f5ec':'#243b3b');
    document.documentElement.dataset.motion=a.motionMode;
    const themeMeta=document.querySelector('meta[name="theme-color"]');
    if(themeMeta)themeMeta.content=palette.top;
    const readableAccent=state.theme==='night'?mixHex(a.accent,'#f7e8dd',.36):a.accent;
    r.setProperty('--appearance-accent',readableAccent);
    r.setProperty('--accent',readableAccent);
    r.setProperty('--appearance-accent-soft',mixHex(a.accent,state.theme==='night'?'#303137':'#f7eedf',.80));
    r.setProperty('--accent-soft',mixHex(a.accent,state.theme==='night'?'#303137':'#f7ecda',.79));
    r.setProperty('--user-primary-bg',primary);
    r.setProperty('--green',primary);
    r.setProperty('--green-soft',mixHex(primary,state.theme==='night'?'#323238':'#ecf0eb',.84));
    r.setProperty('--appearance-contrast',contrastInk(primary));
    r.setProperty('--wallpaper-alpha',String(a.background==='none'?0:a.backgroundOpacity/100));
    r.setProperty('--wallpaper-alpha-night',String(a.background==='none'?0:Math.min(.76,a.backgroundOpacity/100*1.6)));
    // Foreground lenses need a little more refracted detail than the wallpaper itself.
    r.setProperty('--glass-scene-opacity',String(a.background==='none'?0:Math.min(.68,.34+a.backgroundOpacity/100*.8)));
    r.setProperty('--paper-opacity',a.surfaceOpacity+'%');
    r.setProperty('--reader-font-size',a.bodyFontSize+'px');
    r.setProperty('--reader-leading',String(a.lineHeight));
    r.setProperty('--workspace-max-width',a.contentWidth+'px');
    if(a.fontFamily==='heritage'){
      for(const name of ['--font-body','--font-display','--title-font','--text-font'])r.removeProperty(name);
    }else{
      const font=FONT_STACKS[a.fontFamily];
      for(const name of ['--font-body','--font-display','--title-font','--text-font'])r.setProperty(name,font);
    }
    document.body.dataset.wallpaper=a.background;
    document.body.dataset.paperTexture=a.texture?'on':'off';
    spectralDrape.setOptions({enabled:a.spectralDrape,intensity:a.drapeIntensity/100,
      accent:a.accent,night:state.theme==='night',motion:a.motionMode});
    floatingSurfaces.setOptions({enabled:a.floating,motion:a.motionMode,intensity:a.floatingIntensity});
    if(a.background==='custom'&&urls.backgroundURL){
      r.setProperty('--wallpaper-image',`url("${urls.backgroundURL}")`);
      r.setProperty('--glass-scene-url',`url("${urls.backgroundURL}")`);
    }else{
      r.removeProperty('--wallpaper-image');
      const scenes={
        paper:'assets/wallpaper-dawn-1672.webp',
        mountains:'assets/wallpaper-cloud-mist-2560.webp',
        sage:'assets/wallpaper-garden-1672.webp',
        sea:'assets/wallpaper-moonrise-1672.webp'
      };
      // Absolute URL: a relative url() inside a CSS custom property may resolve
      // against assets/vigil.css (Safari) instead of the document.
      // (about:blank / sandboxed documents have no usable base URL: keep the relative path.)
      const absolute=path=>{try{return new URL(path,document.baseURI).href;}catch{return path;}};
      const image=scenes[a.background]?absolute(scenes[a.background]):null;
      if(image){
        r.setProperty('--glass-scene-url',`url("${image}")`);
      }else{
        r.setProperty('--glass-scene-url','none');
      }
    }
    getGlass()?.refresh(); // A CSS variable update alone cannot redraw the refracted canvas.
  }
  function saveAppearance(patch){
    try{
      const next=writeAppearance(storage,state.appearance,patch);
      state.appearance=next;
      state.theme=next.theme;
      try{storage.setItem('vigil-theme-v1',next.theme);}catch{}
      applyTheme();
      return true;
    }catch(err){showToast('外观保存失败：'+err.message,{error:true});return false;}
  }
  async function loadVisualAssets(){
    try{await visualAssets.reload();applyAppearance();}
    catch(error){console.warn('Custom background unavailable:',error.message);}
  }
  return {applyTheme,applyAppearance,saveAppearance,loadVisualAssets};
}

