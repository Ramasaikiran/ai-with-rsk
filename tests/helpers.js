import {JSDOM} from 'jsdom';
import fs from 'node:fs';
export const wait=ms=>new Promise(r=>setTimeout(r,ms));
export function loadPage({search='',stored=null}={}){
  const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
  return new JSDOM(html,{url:'https://shiplab.test/'+search,runScripts:'dangerously',pretendToBeVisual:true,
    beforeParse(w){w.Element.prototype.scrollIntoView=()=>{};w.scrollTo=()=>{};if(stored)w.localStorage.setItem('sl_ab',stored)}});
}
export const ev=(d,c)=>d.window.eval(c);
export const doc=d=>d.window.document;
export const text=d=>{const c=doc(d).body.cloneNode(true);c.querySelectorAll('script,style').forEach(e=>e.remove());return c.textContent};
export const btn=(d,t)=>[...doc(d).querySelectorAll('button,a')].find(b=>b.textContent.trim().includes(t));
export const clickText=(d,t)=>{const b=btn(d,t);if(!b)throw new Error('no button: '+t);b.click()};
export const val=(d,sel,v)=>{doc(d).querySelector(sel).value=v};
