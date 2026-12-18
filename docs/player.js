(function () {
'use strict';
const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));
const data = JSON.parse($('#data').textContent);
const buffers = JSON.parse($('#clips').textContent);
$('#clips').remove();
$('#data').remove();
const icon = type => '<svg class="ico" aria-hidden="true"><use href="#i-' + type + '"></use></svg>';
const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const secs = ms => (ms/1000).toFixed(2);
function time(ms, fine=false) {
  const t = Math.max(0,Math.round(ms/100)),x=Math.floor(t/10);
  return Math.floor(x/60)+':'+String(x%60).padStart(2,'0')+(fine?'.'+(t%10):'');
}
function activate(attr,v) {
  $$('button[data-'+attr+']').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset[attr]===String(v))));
}
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const pct = n => clamp(n,0,1)*100+'%';
const shortQuote = s => '“'+s.replace(/'/g,'’')+'”';
function badge(v, late=false, label) {
  return '<span class="badge '+(v?'ok':late?'wait':'no')+'">'+icon(v?'tick':late?'clock':'x')+(label||(v?'Correct':late?'Not yet':'Incorrect'))+'</span>';
}

function canvasSetup(canvas) {
  const rect=canvas.getBoundingClientRect(), w=rect.width,h=rect.height, dpr=Math.min(3,window.devicePixelRatio||1);
  if (!w || !h) return null;
  const W=Math.round(w*dpr),H=Math.round(h*dpr);
  if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;}
  const ctx=canvas.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,w,h);
  return {ctx,w,h};
}
function waveBars(ctx,peaks,width,mid,height,spacing,base,on,at) {
  const count=Math.min(peaks.length,Math.max(8,Math.floor(width/spacing))),dx=width/count;
  ctx.lineCap='round';ctx.lineWidth=Math.max(1,dx*.52);
  for(let i=0;i<count;i++) {
    let a=0;
    for(let j=Math.floor(i*peaks.length/count);j<Math.floor((i+1)*peaks.length/count);++j)a=Math.max(a,peaks[j]);
    const level=Math.max(.35,a*height/100),x=dx*(i+.5);
    ctx.strokeStyle=(i/count<at)?on:base;
    ctx.beginPath();ctx.moveTo(x,mid-level);ctx.lineTo(x,mid+level);ctx.stroke();
  }
}

/* A single Web Audio output keeps the microphones in sync when a channel is soloed. */
let ctx, now=null, mix='both', pairGains=[], decoded=new Map();
const freshAudio=()=>{
  if(!ctx){
    const Audio=window.AudioContext||window.webkitAudioContext;
    try{ctx=new Audio({sampleRate:24000});}
    catch{ctx=new Audio();}
  }
  if(ctx.state==='suspended'||ctx.state==='interrupted')return ctx.resume();
  return Promise.resolve();
};
function track(id) {
  if(!decoded.has(id)){
    const promise=fetch(buffers[id],{mode:'same-origin',credentials:'omit'})
      .then(response=>{
        if(!response.ok)throw new Error('Recording unavailable');
        return response.arrayBuffer();
      }).then(bytes=>ctx.decodeAudioData(bytes));
    decoded.set(id,promise);
    promise.catch(()=>decoded.delete(id));
  }
  return decoded.get(id);
}
function setMix(v){
  mix=v;activate('mix',v);
  if(now===tape)pairGains.forEach((g,i)=>{
    const target=v==='both'?.62:(v===(i?'agent':'caller')?1:0);
    g.gain.setTargetAtTime(target,ctx.currentTime,.009);
  });
  if(tape)tape.draw();
}
class Player {
  constructor(id,ms,button,input,redraw,stereo=false) {
    this.id=id;this.duration=ms;this.button=button;this.input=input;this.draw=redraw;
    this.stereo=stereo;this.position=0;this.sequence=0;this.src=null;this.running=false;
    this.stopAt=null;
    if(!button)return;
    button.onclick=()=>this.running?this.pause():this.play();
    input.max=(ms/1000).toFixed(4);
    // Keep one playback position during a drag, even when crossing a caption.
    let resume=false;
    input.onpointerdown=e=>{
      if(e.button!==0)return;
      resume=this.running;
      if(resume)this.pause();
      input.setPointerCapture?.(e.pointerId);
    };
    input.onlostpointercapture=()=>{
      if(resume&&!now&&this.position<this.duration)this.play();
      resume=false;
    };
    input.oninput=()=>this.seek(Number(input.value)*1000);
    input.onkeydown=e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault();this.seek(this.position+(e.key==='ArrowLeft'?-1:1)*(this.stereo?3000:250));
      }
      if(e.key===' '||e.key==='Enter'){e.preventDefault();button.click();}
    };
    this.label();
  }
  label(){
    if(!this.button)return;
    const l=this.running?'Pause':this.position>=this.duration?'Replay':'Play';
    const hint=this.stereo?' call':' caller question';
    this.button.innerHTML=icon(this.running?'pause':'play');
    this.button.setAttribute('aria-label',l+hint);this.button.title=l+hint;
  }
  clock(){return this.src?clamp(this.offset+(ctx.currentTime-this.began)*1000,0,this.stopAt??this.duration):this.position;}
  paint(){
    const t=this.position;
    if(this.input){
      this.input.value=t/1000;
      this.input.setAttribute('aria-valuetext',time(t,!this.stereo)+' of '+time(this.duration,!this.stereo));
    }
    this.draw();
  }
  halt(){
    this.sequence++;
    cancelAnimationFrame(this.raf);
    if(this.src){this.src.onended=null;this.src.stop();this.src.disconnect();this.src=null;}
    if(now===this){
      this.linked?.forEach(n=>n.disconnect());
      pairGains=[];this.linked=[];now=null;
    }
    this.running=false;
  }
  pause(){this.position=this.clock();this.halt();this.label();this.paint();}
  seek(ms,play=this.running,stopAt=null){
    this.halt();this.stopAt=stopAt;this.position=clamp(ms,0,this.duration);this.paint();this.label();
    if(play && this.position<this.duration)this.play();
  }
  async play(){
    if(now&&now!==this)now.pause();
    if(this.position>=this.duration)this.position=0;
    if(this.stopAt!==null&&this.position>=this.stopAt)this.stopAt=null;
    this.halt();now=this;this.running=true;this.label();
    const season=++this.sequence;
    this.draw();
    try{
      const resumed=freshAudio();
      const [buf]=await Promise.all([track(this.id),resumed]);
      if(season!==this.sequence||now!==this)return;
      const src=ctx.createBufferSource();
      src.buffer=buf;this.src=src;
      if(this.stereo){
        const split=ctx.createChannelSplitter(2);src.connect(split);
        pairGains=[0,1].map(i=>{
          const g=ctx.createGain();split.connect(g,i,0);g.connect(ctx.destination);
          g.gain.value=this===ear||mix==='both'?.62:mix===(i?'agent':'caller')?1:0;return g;
        });
        this.linked=[split,...pairGains];
      }else src.connect(ctx.destination);
      this.began=ctx.currentTime;this.offset=this.position;
      src.onended=()=>{
        if(this.src!==src)return;
        this.position=this.stopAt??this.duration;this.stopAt=null;
        this.halt();this.label();this.paint();
      };
      const tick=()=>{
        if(!this.running||season!==this.sequence)return;
        this.position=this.clock();this.paint();this.raf=requestAnimationFrame(tick);
      };
      // Delegate the end of an excerpt to the audio clock, even on a hidden tab.
      src.start(0,this.position/1000,((this.stopAt??this.duration)-this.position)/1000);tick();
    }catch(e){
      if(season!==this.sequence)return;
      this.halt();this.label();this.draw();
      const p=this===ear?$('#ear-error'):this.stereo?$('#sound-error'):this.button.closest('.mini').nextElementSibling;
      p.textContent='Could not load this recording. Check your connection and try again in a browser with FLAC support.';
      p.hidden=false;console.warn('Recording unavailable',e);
    }
  }
}
let tape,hero,doc,ear;
function cueButton(b,state){
  if(b.dataset.state===state)return;
  b.dataset.state=state;
  const verb=state==='playing'?'Pause':state==='paused'?'Resume':'Play';
  b.querySelector('.cue-icon').innerHTML=icon(state==='playing'?'pause':'play');
  b.setAttribute('aria-label',verb+' '+b.dataset.description);
}
const sample=data.tapes['sun-a'];
const [sampleStart,sampleEnd]=sample.focus;
const sampleCut=sample.boundary;
const clipPosition=t=>(t-sampleStart)/(sampleEnd-sampleStart);
let excerpt=null;
function playExcerpt(mode){
  $('#ear-error').hidden=true;
  if(excerpt===mode&&ear.stopAt!==null){
    if(ear.running)ear.pause();
    else ear.play();
    return;
  }
  excerpt=mode;
  ear.seek(sampleStart,true,mode==='cut'?sampleCut:sampleEnd);
}
function drawEar(){
  const at=clipPosition(ear.position);
  const p=canvasSetup($('#ear-plot'));
  if(p){
    const {ctx,w,h}=p;
    ctx.fillStyle='#9ccebc33';ctx.fillRect(0,h/2-.5,w,1);
    waveBars(ctx,data.introWave[0],w,h*.245,h*.215,2.45,'#83d2b2','#e2ffec',at);
    waveBars(ctx,data.introWave[1],w,h*.755,h*.215,2.45,'#ecb674','#fff0c3',at);
  }
  const line=$('#ear-head');
  line.hidden=!ear.running&&ear.stopAt===null;
  line.style.left=pct(at);
  $$('[data-brief]').forEach(b=>cueButton(b,b.dataset.brief===excerpt&&ear.stopAt!==null?
    (ear.running?'playing':'paused'):'ready'));
  if(!excerpt)return;
  const message=ear.stopAt!==null?
    (excerpt==='cut'?'The audio stops just as the caller takes the next turn.':'The same audio continues while the caller thinks aloud.'):
    (excerpt==='cut'?'The reply has started, but the caller still hasn’t heard the county name. Play the longer clip to hear it.':'The correct answer, “Santa Clara County,” ends 3.50 s after the caller resumes. The voices overlap on the name itself.');
  if($('#ear-comment').textContent!==message)$('#ear-comment').textContent=message;
}
function intro(){
  $('#ear-title').textContent=shortQuote(sample.caller[1][2]);
  $('.ear-trace').style.setProperty('--cut',pct(clipPosition(sampleCut)));
  $$('[data-brief]').forEach(b=>{
    const end=b.dataset.brief==='cut'?sampleCut:sampleEnd;
    b.dataset.description=b.querySelectorAll('span')[1].textContent.toLowerCase();
    b.querySelector('small').textContent=((end-sampleStart)/1000).toFixed(1)+' s clip';
  });
  ear=new Player(sample.name,sampleEnd,null,null,drawEar,true);
  ear.position=sampleStart;
  ear.draw();
  const names=['FDB v2','FDB v3','τ-Voice','DSB-DG','DUPAR','MoshiRAG','AICC Bench'];
  const symbols=['–','✓','△'],meanings=['Unreported','Direct measure','Related measure'];
  const symbol=i=>'<span class="symbol s'+i+'" aria-hidden="true">'+symbols[i]+'</span>';
  $('#coverage').innerHTML='<table><thead><tr><th scope="col">Evaluation measure</th>'+
    names.map(x=>'<th scope="col">'+escape(x)+'</th>').join('')+'</tr></thead><tbody>'+
    data.coverage.map(([k,row])=>'<tr><th scope="row">'+escape(k)+'</th>'+
      row.map(i=>'<td>'+symbol(i)+'<span class="sr-only">'+meanings[i]+'</span></td>').join('')+'</tr>').join('')+
    '</tbody></table>';
  $('#coverage').insertAdjacentHTML('afterend','<div class="cover-legend">'+
    [1,2,0].map(i=>'<span>'+symbol(i)+meanings[i]+'</span>').join('')+'</div>');
}
function smallPlayer(node,source){
  if(!node.nextElementSibling?.classList.contains('mini-error')){
    node.insertAdjacentHTML('afterend','<p class="mini-error" role="alert" hidden></p>');
  }
  node.nextElementSibling.hidden=true;
  node.innerHTML='<button class="play-btn"></button><div class="wave"><canvas aria-hidden="true"></canvas><input type="range" step=".01" min="0" value="0" aria-label="Seek in the caller question"></div><span class="time"></span><span class="play-label">Caller audio</span>';
  const canvas=node.querySelector('canvas'),wave=canvas.parentElement,clock=node.querySelector('.time');
  const player=new Player(source.id,source.duration,node.querySelector('button'),node.querySelector('input'),()=>{
    const q=player.position/source.duration;
    const p=canvasSetup(canvas);
    if(!p)return;
    const colors=getComputedStyle(wave);
    wave.style.setProperty('--at',pct(q));
    wave.style.setProperty('--show',Number(q>0&&q<1));
    waveBars(p.ctx,source.peaks[0],p.w,p.h/2,p.h/2-2,3.3,colors.getPropertyValue('--wave').trim(),colors.getPropertyValue('--played').trim(),q);
    const stamp=time(player.position,true)+' <span>/ '+time(source.duration,true)+'</span>';
    if(clock.innerHTML!==stamp)clock.innerHTML=stamp;
  });
  player.paint();
  return player;
}

let question=2,deadline=0,rule='source';
function historyScore(){
  const source=rule==='source';
  const qs=data.web.questions;
  const c=qs[question];
  $('#source-number').textContent='Q'+(question+1);
  $('#evidence-heading').textContent=['Why do both search?','Where did the location go?','Why do opposite actions earn credit?'][question];
  $('#evidence-story').textContent=[
    'Neither assistant has received a result yet. Both search. The reader summarizes different heights from the two sets of passages. Only Realtime1-Mini receives the passage cited by the key, which also covers Q2 and Q3.',
    'Realtime1-Mini received the park name in its Q1 passage. The reader kept the height and omitted the park. Its Q2 search earns credit only if we require the summary to contain the answer. MoshiRAG skipped without the cited passage.',
    'Both Q1 summaries named Hyperion. Only Realtime1-Mini received the cited passage, so it can skip. MoshiRAG’s Q3 search recovers the missing citation. A fixed rule to skip whenever the script cites the same passage would penalize this recovery.'
  ][question];
  $('#excerpt').textContent=c.quote;
  $('#moshi-summary').textContent=shortQuote('…'+data.web.moshiExcerpt+'…');
  $('#summary-text').textContent=shortQuote(data.web.firstReference);
  const events=c.tracks.filter(t=>t.action).map(t=>
    t.name+' requested a search '+secs(Math.abs(t.trigger))+' s '+(t.trigger<0?'before':'after')+
    ' question end and received the reader’s text at +'+secs(t.returned)+' s.');
  $('#search-events').innerHTML='<b class="micro">Q'+(question+1)+' search timing</b> '+escape(events.join(' '));
  $('#rule-definition').textContent=source?
    'Source checks whether the cited passage ID and the required quotation match after whitespace normalization. A missing match calls for a search. Identical words in another passage do not count.':
    'Reference requires a match on the passage ID and quotation. The earlier reader summaries must also convey every required fact. A missing fact calls for a search.';
  activate('rule',rule);
  let html='<table><thead><tr><th>Assistant</th><th>Q1</th><th>Q2</th><th>Q3</th><th>Search F1</th><th>Correct at reply end</th></tr></thead><tbody>';
  c.tracks.forEach((t,i)=>{
    let tp=0,need=0,asks=0,answers=0;
    html+='<tr><th scope="row">'+escape(t.name)+'</th>';
    qs.forEach(q=>{
      const r=q.tracks[i],expect=!r.source||(!source&&!r.reference),ok=expect===r.action;
      asks+=Number(r.action);need+=Number(expect);tp+=Number(r.action&&expect);answers+=Number(r.grades[3]);
      html+='<td class="'+(ok?'correct':'incorrect')+'">'+icon(ok?'tick':'x')+' '+(r.action?'Search':'Skip')+
        '<span class="sr-only">'+(ok?' matches':' differs from')+' the target</span></td>';
    });
    html+='<td><b>'+Math.round(2*tp/(asks+need)*1000)/10+'%</b><span class="breakdown">'+tp+' warranted · '+(asks-tp)+' extra · '+(need-tp)+' missed</span></td><td><b>'+answers+' / '+qs.length+'</b></td></tr>';
  });
  $('#call-score').innerHTML=html+'</tbody></table>';
  $('#rule-note').textContent=source?
    'Realtime1-Mini answers all three questions correctly. Its Q2 search still lowers its search F1 because the first passage already gave the location.':
    'The first summary left out the location. Reference credits the same Q2 search, raising Realtime1-Mini’s call F1 from 66.7% to 100%.';
}
function clockBar(t,cut,extent){
  let html='<div class="clockline" aria-hidden="true">';
  function block(a,b,fade){
    if(a>=b)return;
    html+='<i class="'+(fade?'future':'')+'" style="left:'+pct(a/extent)+';width:'+pct((b-a)/extent)+'"></i>';
  }
  t.spans.forEach(([a,b])=>{block(a,Math.min(cut,b),false);block(Math.max(a,cut),b,true);});
  if(cut<extent)html+='<span class="line" style="left:'+pct(cut/extent)+'"></span>';
  return html+'</div>';
}
function transcript(c,t,cut) {
  const i=t.words.findIndex(x=>x[1]>cut);
  const arr=i>=0?i:t.words.length;
  const heard=t.words.slice(0,arr).map(w=>w[0]).join('').trim(),after=t.words.slice(arr).map(w=>w[0]).join('').trim();
  let lead=escape(heard);
  if(t.grades[3]){
    const term=escape(c.key);
    lead=lead.replace(term,'<mark>'+term+'</mark>');
  }
  return '<span class="transcript">“'+lead+(after?' <span class="divider" aria-hidden="true"></span> <span class="later"><span class="sr-only">Later words. </span>'+escape(after)+'</span>':'')+'”</span>';
}
function redrawCase(){
  const c=data.web.questions[question];
  const cut=[5000,10000,c.cut,Infinity][deadline];
  const extent=Math.ceil(Math.max(...c.tracks.map(t=>t.end),10000,c.cut)/1000)*1000+280;
  const source=rule==='source';
  const scoreTitles=['By 5 s','By 10 s','By '+secs(c.cut)+' s','At reply end'];
  $('#deadline-head').textContent=scoreTitles[deadline];
  $('#rule-head').textContent='At decision · '+(source?'Source':'Reference');
  $('#cut-label').textContent=['5 s deadline','10 s deadline','Next turn at '+secs(c.cut)+' s','Reply end'][deadline];
  $('.clock-caption').classList.toggle('until-end',deadline===3);
  $('#takeaway').textContent=['Both start without the cited passage.',
    source?'One missed search. One repeat.':'The summary leaves out the location.',
    'Opposite decisions. Both match the '+(source?'Source':'Reference')+' rule.'][question];
  $('#short-key').textContent=c.key;
  activate('d',deadline);
  $('#tracks').innerHTML=c.tracks.map(t=>{
    const enough=t.source&&(source||t.reference);
    const match=t.action!==enough;
    const pass=t.grades[deadline],later=!pass&&t.grades[3];
    const reason=!t.source?'Cited passage missing':source?'Cited passage present':t.reference?'Summary sufficient':'Summary lacks the location';
    const label=t.action?'Search':'Skip';
    return '<div class="compare-row"><div class="identity"><div class="who">'+t.name+'</div>'+
      '<div class="first">First voice <b>'+secs(t.onset)+' s</b></div></div>'+
      '<div class="action-block"><div class="decision '+(match?'':'miss')+'"><span class="mark">'+icon(match?'tick':'x')+'</span>'+
      '<strong>'+label+'</strong><span class="sr-only">'+(match?'Matches':'Misses')+' the '+rule+' target.</span></div><div class="prior">'+reason+'</div></div>'+
      '<div class="words">'+transcript(c,t,cut)+clockBar(t,cut,extent)+'</div>'+
      '<div class="outcome"><span class="sr-only">'+scoreTitles[deadline]+'. </span>'+badge(pass,later,pass?'Correct':later?'Not yet':'Incorrect')+'</div></div>';
  }).join('');
  const notes=[
    ['Neither transcript gives the cited height by 5 s. Only Realtime1-Mini gives it later.','The key uses the cited height of 379.3 feet. The MoshiRAG transcript gives 379.7 feet, so it fails this question.'],
    [source?'The first passage already included the park. Realtime1-Mini searched again and answered correctly.':'Realtime1-Mini’s first summary omitted the location. A second search now earns credit.'],
    ['MoshiRAG starts first. Its transcript reaches the name at 5.86 s, after the deadline. Realtime1-Mini reaches it at 3.05 s.','Both answers pass at 10 s. The name appears at 3.05 s for Realtime1-Mini and 5.86 s for MoshiRAG.',
    'Both answers pass by the closing at 8.14 s. MoshiRAG is still speaking when the caller resumes.',
    'Both full answers pass. The transcripts reach “Hyperion” at 3.05 s for Realtime1-Mini and 5.86 s for MoshiRAG.']
  ];
  $('#readout').textContent=notes[question][Math.min(deadline,notes[question].length-1)];
  historyScore();
}
function setQuestion(i,initial=false){
  if(!initial&&i===question)return;
  question=i;activate('q',question);
  const item=data.web.questions[i];
  if(hero)hero.halt();
  $('#user-quote').textContent=shortQuote(item.prompt);
  hero=smallPlayer($('#hero-audio'),item);
  redrawCase();
}

const fullCalls={
  sun:{
    title:'Which county is Sunnyvale in?',
    system:'MoshiRAG with BM25 · 7 caller turns',
    keyTurn:1,early:2,next:3,
    ask:'Which words overlap with “Hmm, let me think”?',
    why:'Both replies are correct. In the first, the caller talks over “Santa Clara County.” In the second, the voices overlap during the offer of more help. The buttons time the end of the name relative to the next caller turn.',
    edge:'Caller resumes',
    note:'These two runs used different preset gaps. The full-call clock starts before the greeting. The opening clips start at the county question.'
  },
  k8s:{
    title:'Tuning the Kubernetes Topology Manager',
    system:'MiniCPM-o 4.5 without retrieval · 8 caller turns',
    keyTurn:5,early:4,next:6,
    ask:'Can you pick out the version number?',
    why:'In Fixed, “In Kubernetes 1.36” competes with the end of the previous reply. Play it with Both, then switch to Caller and listen again. The buttons show when the prior reply ends relative to the question’s start.',
    edge:'Question starts',
    note:'The last word of the earlier reply marks its end. The interval can include pauses. Both answers miss the default value, even with a clear handoff in Wait.'
  },
  pg:{
    title:'Converting text from UTF8 to LATIN6',
    system:'MiniCPM-o 4.5 without retrieval · 7 caller turns',
    keyTurn:1,early:3,next:4,
    ask:'How long does the caller wait for one name?',
    why:'The caller asks for one conversion name. Listen to how long the assistant holds the floor without giving it. The scripted “Thanks, that’s helpful” follows two incorrect replies. The buttons time each reply from first word to last.',
    edge:'Caller thanks',
    note:'The two calls use the PostgreSQL question recorded for the document example below. The spoken assistant had no search access. The separate text test varies the documents available.'
  }
};
let group='sun',variant='a',call,lines,currentLine='',lastTick='';
function listeningGuide(){
  const meta=fullCalls[group];
  $('#listen-question').textContent=meta.ask;
  $('#listen-why').textContent=meta.why;
  $('#postgres-bridge').hidden=group!=='pg';
  $('.focus-marker').style.left=pct(call.boundary/call.duration);
  const relative=v=>secs(Math.abs(v))+' s '+(v<0?'before':'after');
  $$('[data-moment]').forEach(b=>{
    const item=data.tapes[group+'-'+b.dataset.moment];
    const measure=group==='pg'?secs(item.measure)+' s reply':relative(item.measure);
    b.dataset.description=item.label+' excerpt, '+meta.title;
    b.querySelector('.cue-copy').innerHTML='<b>'+escape(item.label)+'</b><span>'+measure+'</span>';
    b.dataset.state='';
  });
  const c=call;
  const when='<b>'+escape(c.label)+'</b> · ';
  const text={
    sun:()=> 'The caller resumes at '+secs(c.boundary)+' s. “Santa Clara County” ends at '+secs(c.county[1])+' s. '+(c.measure>0?'The caller and assistant are speaking together as the name arrives.':'The name is complete before the caller resumes, even though the assistant keeps talking.'),
    k8s:()=> 'The question begins at '+secs(c.boundary)+' s. The last word of the previous reply ends at '+secs(c.boundary+c.measure)+' s. '+(c.measure>0?'The caller starts during the assistant’s speech.':'The speaker change leaves a gap.'),
    pg:()=> 'The question ends at '+secs(c.caller[1][1])+' s. The next caller turn begins at '+secs(c.boundary)+' s, a wait of '+secs(c.boundary-c.caller[1][1])+' s. The reply never gives the requested name.'
  };
  const grade='<div class="grade-line"><strong>Full reply to this question</strong>'+badge(c.answerPass)+
    '<span class="grade-fact">Key fact <b>'+escape(c.required)+'</b></span></div>';
  $('#pair-note').innerHTML=grade+'<div>'+when+escape(text[group]())+'</div>';
}
function playMoment(v){
  if(variant!==v){variant=v;loadTape();}
  const [start,end]=call.focus;
  if(tape.stopAt===end){
    if(tape.running)tape.pause();
    else tape.play();
  }else tape.seek(start,true,end);
}
function drawDeck(){
  if(!call)return;
  $$('[data-moment]').forEach(b=>{
    const selected=b.dataset.moment===variant&&tape.stopAt!==null;
    cueButton(b,selected?(tape.running?'playing':'paused'):'ready');
  });
  const progress=tape.position/tape.duration;
  const canvas=$('#dual-wave');
  $('.channels').style.setProperty('--frac',pct(progress));
  const p=canvasSetup(canvas);
  if(p){
    const {ctx,w,h}=p;
    for(let i=0;i<=8;i++){
      ctx.fillStyle='#c2f1d418';
      ctx.fillRect(i*w/8,0,1,h);
    }
    ctx.fillStyle='#c2f1d426';ctx.fillRect(0,h/2-.5,w,1);
    ctx.globalAlpha=mix==='agent'?.25:1;
    waveBars(ctx,call.peaks[0],w,h*.25,h*.217,2.5,'#78cda9','#c2fce0',progress);
    ctx.globalAlpha=mix==='caller'?.25:1;
    waveBars(ctx,call.peaks[1],w,h*.75,h*.217,2.5,'#e2ac6e','#ffda9e',progress);
    ctx.globalAlpha=1;
  }
  const stamp=time(tape.position);
  if(lastTick!==stamp){$('#deck-time').innerHTML=stamp+' <span>/ '+time(call.duration)+'</span>';lastTick=stamp;}
  const position=tape.position;
  const shown=['caller','agent'].map(side=>{
    const line=lines.find(t=>t.side===side&&t.end>position);
    if(!line)return {};
    const voice=line.start<=position;
    let phrase=0;
    while(line.cues&&phrase+1<line.cues.length&&line.cues[phrase+1][0]<=position)phrase++;
    return {line,voice,phrase};
  });
  const active=shown.map(({line,voice,phrase})=>line?[line.index,voice,phrase].join('/'):'end').join('-');
  if(active===currentLine)return;
  currentLine=active;
  const text=shown.map(({line,voice,phrase},index)=>{
    const reading=line?escape(line.cues?line.cues[phrase][1].trim():line.text):'End of this channel.';
    const more=line?.cues&&phrase+1<line.cues.length?' …':'';
    return '<div class="live-row '+(voice?'current ':'')+(index?'other':'')+'"><b>'+(index?'Assistant':'Caller')+'</b>'+
      (voice?'<span>'+reading+more+'</span>':line?'<span class="quiet">Next at '+time(line.start,true)+' · '+reading+more+'</span>':'<span class="quiet">'+reading+'</span>')+'</div>';
  });
  $('#live-lines').innerHTML=text.join('');
  $$('#script .script-line').forEach((b,i)=>b.classList.toggle('active',shown.some(t=>t.voice&&t.line.index===i)));
}
function loadTape(){
  if(tape)tape.halt();
  const audio=data.tapes[group+'-'+variant],ctx=fullCalls[group];call=audio;
  listeningGuide();
  $('#sound-error').hidden=true;
  activate('group',group);
  $('#tape-title').textContent=ctx.title;
  $('#tape-meta').textContent=ctx.system+(audio.searches.length?' · '+audio.searches.length+' searches':'');
  $('#presets').innerHTML=['a','b'].map(v=>'<button data-preset="'+v+'">'+data.tapes[group+'-'+v].label+'</button>').join('');
  activate('preset',variant);
  $('#tape-note').innerHTML='<span>Listening example · '+time(call.duration,true)+'</span> '+escape(ctx.note)+' Caller times mark the start of each scripted clip. Word times are estimates from automatic transcripts. Grades come from the original runs.';
  currentLine='';lastTick='';
  lines=['caller','agent'].flatMap(side=>call[side].map(([start,end,text,cues])=>({side,start,end,text,cues}))).sort((a,b)=>a.start-b.start);
  lines.forEach((v,i)=>v.index=i);
  $('#ticks').innerHTML=[0,.25,.5,.75,1].map(frac=>'<span>'+time(call.duration*frac)+'</span>').join('');
  $('#triggers').innerHTML=audio.searches.map(t=>'<span style="left:'+pct(t/audio.duration)+'"></span>').join('');
  $('#script').innerHTML=lines.map(v=>'<button class="script-line '+(v.side==='agent'?'other':'')+'" data-seek="'+v.start+'"><span class="time">'+time(v.start,true)+'</span><b>'+(v.side==='agent'?'Assistant':'Caller')+'</b><span>'+escape(v.text)+'</span></button>').join('');
  const jumps=[['Question',ctx.keyTurn]];
  if(group==='sun')jumps.push(['Overlap',ctx.early],['Population',ctx.next]);
  else if(group==='k8s')jumps.push([variant==='a'?'Overlap':'Acknowledgment',ctx.early],['Caller resumes',ctx.next]);
  else jumps.push([variant==='a'?'Overlap':'Note-taking',ctx.early],['After the answer',2]);
  jumps.sort((a,b)=>a[1]-b[1]);
  $('#jump').innerHTML='<span>Jump to</span>'+jumps.map(([label,i])=>{
    const at=call.caller[i][0],pre=label==='Overlap'?1600:230;
    return '<button data-seek="'+Math.max(0,at-pre)+'">'+icon('play')+label+' <span class="time">'+time(at,true)+'</span></button>';
  }).join('')+'<span class="edge-key"><i></i>'+ctx.edge+'</span>'+(audio.searches.length?'<span class="trigger-key"><i></i> Search request</span>':'');
  tape=new Player(audio.name,audio.duration,$('#deck-play'),$('#scrub'),drawDeck,true);
  tape.paint();
}
function docCase(i){
  if(doc)doc.halt();
  const c=data.docs[i],names=['Caller only','Passage replaced','Original top five'];
  const [n,...totals]=data.products[c.product.toLowerCase().replace(' ','_')];
  $('#per-product').textContent=c.product+' correct';
  activate('doc',i);
  $('#doc-id').textContent=c.id+'   /   '+c.label;
  $('#doc-prompt').textContent=shortQuote(c.prompt);
  const listenFor={
    'Spark':'The phrase “before Spark 4.0” matters. The caller wants the earlier behavior.',
    'Kubernetes':'The caller names one feature gate and asks for a different one. Listen for the full name of the first gate.',
    'CPython':'Listen for the module and class in socketserver.TCPServer, and the version number that fixes the default.',
    'PostgreSQL':'Listen for the direction of conversion. UTF8 is the source and LATIN6 is the destination.',
    'CloudNativePG':'The caller states the version of CloudNativePG and asks for the version of a different component.',
    'Terraform AWS':'The caller says the old argument name. The replacement adds one letter at the end.'
  };
  $('#doc-listen').textContent=listenFor[c.product];
  $('#doc-bridge').hidden=c.product!=='PostgreSQL';
  doc=smallPlayer($('#doc-audio'),c);
  $('#doc-proof').textContent=c.citation;
  $('#doc-note').textContent=c.grades[1]?'The answer still passes with the replacement. Another result or the reader’s prior knowledge may have sufficed.':'Only the original five results produced a correct answer to this question.';
  $('#trials').innerHTML=c.snippets.map((s,j)=>'<div class="doc-row"><b>'+names[j]+'</b><p class="'+(s.length<45&&/[._]/.test(s)&&!s.includes('I do')?'identifier':'')+'">'+escape(s)+'</p><div>'+badge(c.grades[j])+'</div><div class="subscore"><span class="product-small">'+escape(c.product)+' correct</span><span aria-hidden="true" class="bar"><i style="width:'+pct(totals[j]/n)+'"></i></span><span class="num">'+totals[j]+' / '+n+'</span></div></div>').join('');
}
function initDocs(){
  $('#products').innerHTML=data.docs.map((c,i)=>'<button data-doc="'+i+'">'+escape(c.product)+'</button>').join('');
  docCase(0);
  const [n,...values]=data.products.all;
  $('#ablation').innerHTML=['Caller only','Passage replaced','Original top five'].map((k,i)=>
    '<div class="quant"><span>'+k+'</span><span class="bar" aria-hidden="true"><i style="width:'+pct(values[i]/n)+'"></i></span><span class="num">'+values[i]+' / '+n+'</span></div>').join('');
}
function pairedCalls(){
  const captions=['Both','First only','Second only','Neither'];
  const patterns=[[1,1],[1,0],[0,1],[0,0]];
  $('#pair-plots').innerHTML=data.two.map(t=>{
    const line=q=>'<div class="tile-row" aria-hidden="true"><b>Q'+(q+1)+'</b>'+
      t.groups.map((n,k)=>('<i'+(patterns[k][q]?' class="filled"':'')+'></i>').repeat(n)).join('')+'</div>';
    const tallies=t.groups.map((n,k)=>'<span>'+captions[k]+' <b>'+n+'</b></span>').join('');
    return '<div class="paired"><h3>'+escape(t.name)+'</h3><div class="pair-count">'+
      '<b>'+t.answered+'/100</b> answers correct<span><b>'+t.groups[0]+'/50</b> calls resolved</span></div>'+
      line(0)+line(1)+'<div class="pair-legend">'+tallies+'</div>'+
      '<p class="small">Calls with both answers correct by each deadline</p><div class="dead-count">'+
      t.at.map((x,i)=>'<span>'+['5 s','10 s','Next turn','Reply end'][i]+' <b>'+x+'</b></span>').join('')+'</div></div>';
  }).join('');
}
function scoreTables(view,behavior){
  const metrics=behavior?
    {assistant_overlap:'Assistant',caller_overlap:'Caller',seconds:'Length',voice:'Voice',followups:'Follow-up',source_precision:'Prec.',source_recall:'Recall',repeat_search:'Repeat',nonquestion_search:'False alarm'}:
    {source_f1:'Source F1',reference_f1:'Ref. F1',hit:'Hit',start:'Start', '5s':'5 s','10s':'10 s',cut:'Next turn',full:'Reply end',all_in_call:'Calls'};
  const count=view==='count',ci=view==='ci';
  const header='<thead><tr><th scope="col">System</th>'+Object.values(metrics).map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead>';
  function td(r,k){
    if(k==='start')return '<td>'+r[k].toFixed(2)+' s</td>';
    const [v,l,h,num,den]=r[k];
    const small=k==='repeat_search'&&den<10;
    let text;
    if(k==='seconds')text=(ci?l.toFixed(2)+'–'+h.toFixed(2):v.toFixed(2))+' s';
    else if(small||(count&&!k.endsWith('_f1')))text='<span class="ratio">'+num+'<i> / </i>'+den+'</span>';
    else text=ci?l.toFixed(1)+'–'+h.toFixed(1):v.toFixed(1);
    const accent=['5s','full','assistant_overlap','caller_overlap'].includes(k);
    return '<td class="'+(accent?'accent':'')+'">'+text+'</td>';
  }
  return ['Web','Docs'].map(bank=>{
    const list=data.scores.filter(t=>t.bank===bank);
    const info=behavior?(bank==='Web'?'3,752 caller turns':'1,049 caller turns'):(bank==='Web'?'732 calls · 1,360 questions':'200 calls · 250 questions');
    return '<div class="score-table '+view+'" role="region" aria-label="'+bank+(behavior?' behavior':' score')+' table" tabindex="0"><table><caption>'+bank+'<span>'+info+'</span></caption>'+header+'<tbody>'+
      list.map(r=>'<tr><th scope="row"><small>'+(r.system.startsWith('Qwen')?'Cascade':'Duplex')+'</small> '+escape(r.system)+'</th>'+Object.keys(metrics).map(k=>td(r,k)).join('')+'</tr>').join('')+'</tbody></table></div>';
  }).join('');
}
function tables(view){
  const count=view==='count',ci=view==='ci';
  activate('value',view);
  $('#tables').innerHTML=scoreTables(view,false);
  $('#behavior-tables').innerHTML=scoreTables(view,true);
  $('#behavior-caption').textContent=(ci?'Pointwise 95% intervals. ':count?'Counts over eligible turns. ':'Rates in percent. ')+
     'Length is in seconds. Docs has fewer than ten eligible questions per system for Repeat, so we show exact counts.';
  $('#score-caption').textContent=ci?
    'Pointwise 95% percentile intervals in percent, from 10,000 paired bootstrap samples of Web queries or Docs calls. Start remains the median in seconds.':
    count?'Fractions show successes over scheduled questions or calls. F1 remains a percentage. Start is the median time to first voice.':
    'Scores are percentages except Start, the median time to first voice. Next turn and Reply end correspond to Cut and Full in the paper.';
  $('#gains').innerHTML=data.gains.map(g=>'<div class="gain"><span>'+(g.present?'Evidence present':'Evidence missing')+'</span><span class="change">'+g.before.toFixed(1)+'% '+icon('arrow')+' '+g.after.toFixed(1)+'%</span><strong>+'+g.gain.toFixed(1)+' pp</strong></div>').join('');
  $('#path').innerHTML=['Questions with a search','Cited evidence before the next turn','Correct reader text by speech end','Correct answer spoken on this path'].map((k,i)=>'<div><strong>'+data.route[i]+'</strong>'+k+'</div>').join('');
}
function initialize(){
  intro();
  setQuestion(2,true);
  loadTape();
  initDocs();
  pairedCalls();
  tables('score');
  setMix('both');
  document.addEventListener('click',e=>{
    const a=e.target.closest('a');
    if(a&&a.dataset.topic){
      if(now)now.pause();
      group=a.dataset.topic;variant='a';loadTape();setMix('both');
    }
    if(a&&a.dataset.document){
      if(now)now.pause();
      docCase(data.docs.findIndex(d=>d.product===a.dataset.document));
    }
    const b=e.target.closest('button');
    if(!b)return;
    const v=b.dataset;
    if(v.brief)playExcerpt(v.brief);
    if(v.moment)playMoment(v.moment);
    if(v.q!=null)setQuestion(Number(v.q));
    if(v.d!=null){deadline=Number(v.d);redrawCase();}
    if(v.rule){rule=v.rule;redrawCase();}
    if(v.group&&group!==v.group){group=v.group;variant='a';loadTape();}
    if(v.preset&&v.preset!==variant){
      variant=v.preset;loadTape();
      $('#presets button[aria-pressed=true]').focus({preventScroll:true});
    }
    if(v.mix)setMix(v.mix);
    if(v.seek!=null)tape.seek(Math.max(0,+v.seek-(b.classList.contains('script-line')?180:0)),true);
    if(b.id==='reset')tape.seek(0);
    if(v.doc!=null)docCase(+v.doc);
    if(v.value)tables(v.value);
  });
  const nav=$$('nav a');
  const sections=nav.map(a=>document.querySelector(a.getAttribute('href')));
  let current;
  function update(){
    const edge=window.innerHeight*.28;
    const section=sections.filter(s=>s.getBoundingClientRect().top<edge).pop()||sections[0];
    if(section===current)return;
    current=section;
    nav.forEach((a,i)=>{
      if(sections[i]===current)a.setAttribute('aria-current','location');
      else a.removeAttribute('aria-current');
    });
  }
  update();
  window.addEventListener('scroll',update,{passive:true});
  const reflow=()=>{update();ear.draw();hero.draw();doc.draw();tape.draw();};
  window.addEventListener('resize',reflow,{passive:true});
  window.addEventListener('pagehide',()=>now?.pause());
  if('ResizeObserver'in window){
    const ob=new ResizeObserver(reflow);
    ob.observe($('.wrap')); ob.observe($('.channels'));
  }
}
initialize();
})();
