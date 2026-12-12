// Club history and cosmetics live in the same versioned save as the deck.
const albumDefs = [
  {id:"century",name:"Century Club",test:c=>c.highScore>=100,color:"#ffc071"},
  {id:"spell",name:"Four-wicket Spells",test:c=>c.bestWickets>=4,color:"#81dfd1"},
  {id:"six",name:"Six-hitters",test:c=>c.sixes>=60,color:"#c7a3ff"}
];
const mastery = {economy:"The Squeeze",sixes:"Rope Breaker",wickets:"Strike Weapon",runs:"Run Machine",highScore:"The Centurion’s Chase",strikeRate:"Overdrive",bestBowling:"Spellbinder"};
const dateKey = () => new Date().toISOString().slice(0,10);
const isStar = c => TIER_ORDER.indexOf(c.rarity)>=3;
function clubFeaturesInit(){
  profile.clubId ||= crypto.randomUUID();
  profile.rivals ||= {};
  profile.skillWins ||= {};
  profile.albumStamps ||= {};
}
function stampAlbums(){
  for(const album of albumDefs){
    const stamps = profile.albumStamps[album.id] ||= [];
    for(const c of albumMembers(album)) if(profile.owned[c.id]>0 && !stamps.includes(c.id)) stamps.push(c.id);
  }
}
function albumMembers(album){
  return cards.filter(album.test).sort((a,b)=>b.overall-a.overall||a.id.localeCompare(b.id)).slice(0,4);
}
function equippedBack(){
  return albumDefs.find(a=>a.id===profile.cardBack && profile.albumStamps[a.id]?.length===4)?.id || "club";
}
function nickname(id){
  const counts = profile.skillWins[id] || {};
  return Object.keys(mastery).find(k=>counts[k]>=5);
}
function recordRound(m){
  if(m.reveal.winner!=="you") return;
  const counts=profile.skillWins[m.reveal.yourCard.id] ||= {};
  const key=currentChallenge().key;
  counts[key]=(counts[key]||0)+1;
  saveProfile();
}
function renderAlbums(){
  $("#albums").innerHTML=albumDefs.map(a=>{
    const stamps=profile.albumStamps[a.id]||[];
    return `<article class="album-tile back-${a.id}"><h3>${a.name}</h3><small>${stamps.length}/4 collected</small><ul>${albumMembers(a).map(c=>`<li>${stamps.includes(c.id)?"✓":"○"} ${escapeHTML(c.name)}</li>`).join("")}</ul><button class="button button-outline" data-back="${a.id}" ${stamps.length<4||equippedBack()===a.id?"disabled":""}>${equippedBack()===a.id?"Equipped":stamps.length===4?"Equip card back":"Collect all four"}</button></article>`;
  }).join("");
}
function showRivals(){
  const rows=Object.values(profile.rivals).sort((a,b)=>b.played-a.played).slice(0,6);
  $("#rivals").innerHTML=rows.length?rows.map(r=>`<p><b>${escapeHTML(r.name)}</b> · ${r.w} wins · ${r.l} losses · ${r.d} draws</p>`).join(""):"<p>Finish an online match to start a rivalry.</p>";
}
function setRival(m,message){
  m.format=queueFormat;
  m.rivalId=/^[a-f\d-]{36}$/i.test(message.clubId)?message.clubId:null;
  m.rivalBack=albumDefs.find(a=>a.id===message.back)?.id||"club";
  m.series=m.rivalId && profile.rivals[m.rivalId];
}
function rememberRival(m){
  if(!m.rivalId) return;
  const r=profile.rivals[m.rivalId] ||= {w:0,l:0,d:0};
  r.name=m.opponentName;r.played=Date.now();
  r[m.result==="win"?"w":m.result==="loss"?"l":"d"]++;
  showRivals();
}
function callPanel(m){
  if(m.myCall) return `<p class="series-line">Captain’s Call · ${m.myCall.family} for round ${m.myCall.round+1}</p>`;
  if(m.roundIndex>=MATCH_ROUNDS-1) return "";
  return `<fieldset class="call-panel"><legend>Captain’s Call</legend><small>Once per match, predict the next round’s stat family. A correct call breaks a tied round.</small>
  <div>${["batting","bowling"].map(v=>`<button data-call="${v}" aria-pressed="${m.draftCall===v}">${v}</button>`).join("")}</div></fieldset>`;
}
function lockCall(m,side,family){
  if(!m[side] && m.roundIndex<MATCH_ROUNDS-1 && ["batting","bowling"].includes(family)) m[side]={family,round:m.roundIndex+1};
}
function roundOutcome(m,a,b,key){
  const base=compareCards(a,b,key);
  const family=["economy","wickets","bestBowling"].includes(key)?"bowling":"batting";
  const hit=c=>Number(c?.round===m.roundIndex && c.family===family);
  const breaker=hit(m.myCall)-hit(m.rivalCall);
  m.callDecided=!base && !!breaker;
  return base || breaker;
}
function canRunBack(m){
  return m?.mode==="online" && m.phase==="done" && !m.disconnected && (m.format==="friendly"||m.result==="draw"||m.stealResolved);
}
function rematchControl(m){
  if(m.mode!=="online") return "";
  const key=m.reveal && currentChallenge();
  const line=key?`Final round · ${escapeHTML(m.reveal.yourCard.name)} · ${metricText(m.reveal.yourCard,key.key)} ${key.short} · ${m.reveal.winner==="tie"?"tied":m.reveal.winner==="you"?"won":"lost"}`:"";
  return `<p>${line}</p><p>${m.disconnected?"Opponent left.":m.theirAgain?"Opponent wants a friendly rematch.":""}</p><button class="button button-outline" data-again ${!canRunBack(m)||m.myAgain?"disabled":""}>${m.myAgain?"Waiting for rival":"Run it back · Friendly"}</button>`;
}
function beginRematch(){
  const m=currentMatch;
  if(!canRunBack(m)||!m.myAgain||!m.theirAgain||m.role!=="host")return;
  queueFormat="friendly";
  handleHostMessage({type:"hello",deckIds:m.theirAgain,name:m.opponentName,clubId:m.rivalId,back:m.rivalBack});
}
function sameOpponent(message){
  const m=currentMatch;
  if(message?.type==="again"){
    if(!m||m.phase!=="done"||!cleanDeckIds(message.deckIds).length)return true;
    m.theirAgain=message.deckIds;renderMatch();beginRematch();return true;
  }
  if(message?.type==="start" && m?.role==="guest" && canRunBack(m)&&m.myAgain&&m.theirAgain){
    queueFormat="friendly";handleGuestMessage(message);return true;
  }
  return false;
}
function dailyDeal(day){
  let seed=Number(day.replaceAll("-",""));
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const pool=cards.filter(c=>c.matches>=20 && c.wickets>0 && c.sixes>0);
  const take=list=>list.splice(Math.floor(rand()*list.length),1)[0];
  const keys=CHALLENGE_POOL.map(c=>c.key);
  const stats=[take(keys),take(keys)];
  const weakest=stats.map(key=>pool.reduce((a,b)=>compareCards(a,b,key)<0?a:b));
  const eligible=pool.filter(card=>stats.every((key,i)=>compareCards(card,weakest[i],key)>0) && !weakest.includes(card));
  const hand=[take(eligible),take(eligible),take(eligible)];
  for(const card of hand) pool.splice(pool.indexOf(card),1);
  // Reserve different winning cards so both rounds can be beaten in one run.
  let firstWinners=[];
  const targets=stats.map((key,index)=>{
    const viable=pool.filter(target=>hand.some(card=>
      compareCards(card,target,key)>0 &&
      (index===0 || firstWinners.some(first=>first!==card))));
    const mixed=viable.filter(target=>hand.some(card=>compareCards(card,target,key)<=0));
    const target=take(mixed.length?mixed:viable);
    if(index===0) firstWinners=hand.filter(card=>compareCards(card,target,key)>0);
    return target;
  });
  return {hand,stats,targets};
}
async function lastOver(){
  const day=dateKey(), deal=dailyDeal(day);
  if(profile.lastOver?.day!==day) profile.lastOver={day,choices:[]};
  const run=profile.lastOver,round=run.choices.length;
  const score=run.choices.filter((id,i)=>compareCards(cardsById.get(id),deal.targets[i],deal.stats[i])>0).length;
  const content=round===2?`<h3>${score}/2 targets beaten</h3>${run.choices.map((id,i)=>`<p>Round ${i+1} · ${escapeHTML(cardsById.get(id).name)} · ${metricText(cardsById.get(id),deal.stats[i])} vs ${metricText(deal.targets[i],deal.stats[i])} ${getChallenge(deal.stats[i]).short}</p>`).join("")}<p id="puzzle-votes">Loading opening picks…</p>`:
    `<p>Round ${round+1} of 2 · Beat ${escapeHTML(deal.targets[round].name)} on ${getChallenge(deal.stats[round]).short} (${metricText(deal.targets[round],deal.stats[round])}).</p><p>${round===0?"Final-round clue: "+getChallenge(deal.stats[1]).title:"Choose your finisher."}</p><div class="puzzle-hand">${deal.hand.filter(c=>!run.choices.includes(c.id)).map(c=>`<button class="hand-card" data-puzzle-pick="${c.id}">${cardMarkup(c,{locked:false,highlight:deal.stats[round]})}</button>`).join("")}</div>`;
  openModal("The Last Over",day+" · SAME DEAL FOR EVERY CAPTAIN",content);
  if(round!==2)return;
  const node=$("#puzzle-votes");
  try{
    const client=authClient || window.supabase.createClient(authProject.url,authProject.key,{auth:{persistSession:false,autoRefreshToken:false,storageKey:"crease-puzzle-public"}});
    const {data,error}=await client.rpc("last_over_counts",{day_key:day});
    if(error)throw error;
    const counts=new Map(data.map(row=>[row.card_id,Number(row.captains)]));
    node.textContent="Completed cloud clubs’ opening picks · "+deal.hand.map(c=>c.name+" "+(counts.get(c.id)||0)).join(" / ");
  }catch{node.textContent="Community picks are currently unavailable.";}
}
function featureClick(event){
  const el=event.target.closest("[data-call],[data-again],[data-puzzle],[data-puzzle-pick],[data-back]");
  if(!el)return;
  const m=currentMatch;
  if(el.hasAttribute("data-call")&&m?.phase==="pick"&&!m.myCall){m.draftCall=m.draftCall===el.dataset.call?null:el.dataset.call;renderMatch();}
  if(el.hasAttribute("data-again")&&canRunBack(m)&&!m.myAgain){m.myAgain=true;currentConnection.send({type:"again",deckIds:onlineHand().map(c=>c.id)});renderMatch();beginRematch();}
  if(el.hasAttribute("data-puzzle"))lastOver();
  if(el.hasAttribute("data-puzzle-pick")){
    const run=profile.lastOver;
    if(run?.day===dateKey()&&run.choices.length<2&&!run.choices.includes(el.dataset.puzzlePick)&&dailyDeal(run.day).hand.some(c=>c.id===el.dataset.puzzlePick)){run.choices.push(el.dataset.puzzlePick);saveProfile();}
    lastOver();
  }
  if(el.hasAttribute("data-back")&&profile.albumStamps[el.dataset.back]?.length===4){profile.cardBack=el.dataset.back;saveProfile();renderCollection();}
}
