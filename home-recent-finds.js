(function(root){
'use strict';
let cleanup=()=>{};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function latest(products,n){return products.filter(p=>p.is_active).slice().sort((a,b)=>{const x=Date.parse(a.created_at),y=Date.parse(b.created_at);return (Number.isFinite(y)?y:0)-(Number.isFinite(x)?x:0)||String(a.id).localeCompare(String(b.id));}).slice(0,n);}
function markup(products){const rows=latest(products,5);if(!rows.length)return '';
return '<section class="recent-finds" aria-label="最近的小發現"><a class="recent-finds-link" href="#new"><span class="recent-finds-label">最近的小發現</span><span class="recent-finds-name">'+esc(rows[0].name)+'</span><span class="recent-finds-more">查看新品 <span aria-hidden="true">→</span></span></a>'+(rows.length>1?'<button class="recent-finds-pause" type="button" aria-label="暫停新品輪播" aria-pressed="false">暫停</button>':'')+'</section>';}
function stop(){cleanup();cleanup=()=>{};}
function mount(main,products){
stop();const box=main.querySelector('.recent-finds');if(!box)return;const rows=latest(products,5);if(rows.length<2)return;
const name=box.querySelector('.recent-finds-name'),button=box.querySelector('button');
const reduced=root.matchMedia('(prefers-reduced-motion: reduce)').matches;let index=0,paused=reduced,hover=false,focused=false,fade=null;
const sync=()=>{button.textContent=paused?'播放':'暫停';button.setAttribute('aria-pressed',String(paused));button.setAttribute('aria-label',paused?'播放新品輪播':'暫停新品輪播');};
sync();
const click=()=>{paused=!paused;sync();};
const enter=()=>{hover=true;},leave=()=>{hover=false;},focus=()=>{focused=true;},blur=e=>{focused=box.contains(e.relatedTarget);};
button.addEventListener('click',click);box.addEventListener('mouseenter',enter);box.addEventListener('mouseleave',leave);box.addEventListener('focusin',focus);box.addEventListener('focusout',blur);
const timer=setInterval(()=>{if(paused||hover||focused||document.hidden)return;name.classList.add('is-changing');fade=setTimeout(()=>{if(!box.isConnected)return;index=(index+1)%rows.length;name.textContent=rows[index].name;name.classList.remove('is-changing');},180);},5000);
cleanup=()=>{clearInterval(timer);clearTimeout(fade);button.removeEventListener('click',click);box.removeEventListener('mouseenter',enter);box.removeEventListener('mouseleave',leave);box.removeEventListener('focusin',focus);box.removeEventListener('focusout',blur);};
}
root.FreaRecentFinds={latest,markup,mount,stop};
})(window);
