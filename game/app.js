const coinMark = '<img class="bc-mark" src="assets/boundary-coin.svg" alt="">';
let PROFILE_KEY = "boundary-club-profile-v1";
const DECK_SIZE = 8;
const MATCH_ROUNDS = 5;
const PACKS = [
  { tier: "COMMON", price: 200, tagline: "THREE COMMON CARDS", promise: "3 COMMON" },
  { tier: "MID-RARE", price: 350, tagline: "ONE MID-RARE + TWO COMMON", promise: "1 MID-RARE · 2 COMMON" },
  { tier: "RARE", price: 500, tagline: "ONE RARE + TWO LOWER", promise: "1 RARE · 2 MID-RARE OR COMMON" },
  { tier: "EPIC", price: 900, tagline: "ONE EPIC + TWO LOWER", promise: "1 EPIC · 2 RARE OR LOWER" },
  { tier: "LEGEND", price: 1500, tagline: "ONE LEGEND + TWO LOWER", promise: "1 LEGEND · 2 EPIC OR LOWER" },
  { tier: "ICON", price: 2400, tagline: "ONE ICON + TWO LOWER", promise: "1 ICON · 2 LEGEND OR LOWER" },
];
const RARITY_WEIGHTS = { COMMON: 50, "MID-RARE": 26, RARE: 15, EPIC: 6, LEGEND: 2.5, ICON: 0.5 };
const STARTER_NAMES = [
  "Atharva Taide", "Harpreet Brar", "Shashank Singh", "Vijay Shankar",
  "Mayank Markande", "Anukul Roy", "Vijaykumar Vyshak", "Mohit Sharma",
];
const TIER_ORDER = ["COMMON", "MID-RARE", "RARE", "EPIC", "LEGEND", "ICON"];
const CHALLENGE_POOL = [
  { key: "runs", title: "MOST IPL RUNS", short: "RUNS", hint: "More career runs takes this round." },
  { key: "strikeRate", title: "STRIKE RATE", short: "SR", hint: "Higher strike rate wins." },
  { key: "sixes", title: "SIX-HITTING POWER", short: "SIXES", hint: "More sixes clears the rope." },
  { key: "wickets", title: "WICKET TAKER", short: "WICKETS", hint: "More career wickets wins." },
  { key: "economy", title: "ECONOMY BATTLE", short: "ECONOMY", hint: "Lower economy is better." },
  { key: "highScore", title: "HIGHEST SCORE", short: "HIGH SCORE", hint: "The bigger top score takes it." },
  { key: "bestBowling", title: "BEST BOWLING FIGURES", short: "BEST FIGURES", hint: "More wickets, then fewer runs." },
];
const TEAM_COLORS = {
  "Chennai Super Kings": "#f5bf3d", "Delhi Capitals": "#248ec7", "Delhi Daredevils": "#3970bc",
  "Gujarat Lions": "#ed764d", "Gujarat Titans": "#36a8c3", "Kings XI Punjab": "#d95361",
  "Kolkata Knight Riders": "#a17bd1", "Lucknow Super Giants": "#35b6aa", "Mumbai Indians": "#4d91d8",
  "Punjab Kings": "#e8585b", "Rajasthan Royals": "#e06ca6", "Rising Pune Supergiant": "#cc6380",
  "Rising Pune Supergiants": "#cc6380", "Royal Challengers Bangalore": "#e25453",
  "Royal Challengers Bengaluru": "#e25453", "Sunrisers Hyderabad": "#e99259",
};

let cards = [];
let cardsById = new Map();
let photoCredits = [];
let profile = null;
let currentRoute = "home";
let currentMatch = null;
let currentPeer = null;
let currentConnection = null;
let toastTimer = 0;
let deckDraft = [];

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function fmt(value) {
  return Number(value || 0).toLocaleString("en-IN");
}

function readProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY));
    if (saved && saved.owned && typeof saved.owned === "object") {
      const merged = { name: "CAPTAIN", coins: 0, owned: {}, deck: [], wins: 0, losses: 0, draws: 0, games: 0, ...saved };
      normalizeDeck(merged);
      return merged;
    }
  } catch (_) { /* Start a clean collection when local data is unreadable. */ }
  const owned = {};
  for (const name of STARTER_NAMES) {
    const card = cards.find((entry) => entry.name === name);
    if (card) owned[card.id] = 1;
  }
  while (Object.keys(owned).length < DECK_SIZE) {
    const next = cards.find((card) => !owned[card.id]);
    if (!next) break;
    owned[next.id] = 1;
  }
  const fresh = { name: "CAPTAIN", coins: 1500, owned, deck: Object.keys(owned).slice(0, DECK_SIZE), wins: 0, losses: 0, draws: 0, games: 0 };
  normalizeDeck(fresh);
  return fresh;
}

function normalizeDeck(target = profile) {
  if (!target?.owned) return [];
  // Keep a legal lineup after migration or the loss of a last copy online.
  let available = Object.keys(target.owned).filter(id => target.owned[id] > 0 && cardsById.has(id)).length;
  if (available < DECK_SIZE) {
    for (const card of cards) {
      if (card.rarity !== "COMMON" || target.owned[card.id] > 0) continue;
      target.owned[card.id] = 1;
      if (++available === DECK_SIZE) break;
    }
  }
  const chosen = [...new Set(Array.isArray(target.deck) ? target.deck : [])]
    .filter((id) => target.owned[id] > 0 && cardsById.has(id));
  for (const id of Object.keys(target.owned)) {
    if (chosen.length >= DECK_SIZE) break;
    if (target.owned[id] > 0 && cardsById.has(id) && !chosen.includes(id)) chosen.push(id);
  }
  target.deck = chosen.slice(0, DECK_SIZE);
  return target.deck;
}

function saveProfile() {
  stampAlbums();
  normalizeDeck(profile);
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); }
  catch { showToast("Browser storage is unavailable. Progress lasts for this session."); }
  queueCloud(profile);
  updateHeader();
  renderHomeStats();
  renderLocker();
  renderDeckControl();
  renderMarket();
}

function ownedCount() {
  return Object.values(profile.owned).reduce((sum, count) => sum + count, 0);
}

function ownedUniqueCards() {
  return Object.entries(profile.owned).filter(([, count]) => count > 0).map(([id]) => cardsById.get(id)).filter(Boolean);
}

function activeDeckCards() {
  return normalizeDeck(profile).map((id) => cardsById.get(id)).filter(Boolean);
}

function collectionValue() {
  return Object.entries(profile.owned).reduce((sum, [id, count]) => sum + (cardsById.get(id)?.value || 0) * count, 0);
}

function updateHeader() {
  const counter = $("#coin-count");
  const next = fmt(profile.coins);
  if (counter.dataset.ready && counter.textContent !== next && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    $(".wallet-coin").animate([{transform:"rotateY(0deg)"},{transform:"rotateY(360deg)"}],{duration:500});
  }
  counter.textContent = next;
  counter.dataset.ready = "1";
  $("#market-balance-amount").textContent = fmt(profile.coins);
  $("#nav-owned").textContent = fmt(ownedCount());
  $("#profile-name").textContent = profile.name.toUpperCase().slice(0, 12);
  $(".profile-avatar").textContent = (profile.name.trim()[0] || "C").toUpperCase();
}

function rarityClass(card) {
  return card.rarity.toLowerCase();
}

function teamColor(team) {
  return TEAM_COLORS[team] || "#7f8b93";
}

function metricText(card, key) {
  if (key === "bestBowling") return card.bestWickets != null ? `${card.bestWickets}/${card.bestRuns}` : "—";
  if (key === "economy") return card.economy == null ? "—" : Number(card.economy).toFixed(2);
  if (key === "strikeRate") return card.strikeRate == null ? "—" : Number(card.strikeRate).toFixed(1);
  const value = card[key];
  return value == null ? "—" : fmt(value);
}

function cardMarkup(card, options = {}) {
  const owned = options.owned ?? (profile.owned[card.id] || 0);
  const locked = options.locked ?? owned === 0;
  const cls = `player-card rarity-${rarityClass(card)}${locked ? " locked" : ""}${options.compact ? " compact" : ""}`;
  const color = teamColor(card.team);
  const initials = card.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  const photo = card.portrait
    ? `<img src="${escapeHTML(card.portrait)}" alt="${escapeHTML(card.name)}" loading="lazy" decoding="async">`
    : `<i></i><b class="pc-initials">${escapeHTML(initials)}</b>`;
  return `<div class="${cls}" style="--team:${color}" ${options.id ? `id="${options.id}"` : ""}>
    <div class="pc-top"><span class="pc-rarity">${card.rarity}</span><b class="pc-overall">${card.overall}<small>OVR</small></b></div>
    <div class="pc-photo${card.portrait ? "" : " fallback"}" style="--team:${color}">${photo}</div>
    <div class="pc-name">${escapeHTML(card.name.toUpperCase())}</div>
    ${owned && nickname(card.id) ? `<small class="card-title">${mastery[nickname(card.id)]}</small>` : ""}
    <div class="pc-team">${escapeHTML(card.team)} <span>·</span> ${card.firstSeason === card.lastSeason ? card.firstSeason : card.firstSeason + "–" + card.lastSeason}</div>
    <div class="pc-stats">
      ${[["matches","MATCHES"], ["runs","RUNS"], ["strikeRate","STRIKE RATE"], ["sixes","SIXES"],
          ["wickets","WICKETS"], ["economy","ECONOMY"], ["highScore","HIGH SCORE"], ["bestBowling","BEST FIGURES"]]
        .map(([key,label]) => `<div class="pc-stat${key === options.highlight ? " active-stat" : ""}"><span>${label}</span><b>${metricText(card,key)}</b></div>`).join("")}
    </div>
    <div class="pc-footer"><span class="pc-price">${coinMark} ${fmt(card.value)} BC</span><span class="pc-owned">${owned ? `OWNED <strong>×${owned}</strong>` : "NOT COLLECTED"}</span></div>
  </div>`;
}

function renderHomeStats() {
  $("#home-card-count").textContent = fmt(ownedCount());
  $("#home-value").textContent = fmt(collectionValue());
  $("#home-wins").textContent = fmt(profile.wins);
  const feature = ownedUniqueCards().sort((a, b) => b.overall - a.overall)[0] || cards[0];
  if (feature) {
    $("#hero-art").innerHTML = `<span class="orbit-tag tag-top">CARD ${String(feature.number).padStart(3, "0")}</span>${cardMarkup(feature, { owned: profile.owned[feature.id] || 0, compact: true, id: "hero-card" })}<span class="orbit-tag tag-bottom">${feature.rarity} CLASS · ${feature.overall} OVR</span>`;
    $("#hero-card").classList.add("hero-feature-card");
  }
}

function setRoute(route) {
  if (!["home", "arena", "collection", "market"].includes(route)) route = "home";
  if (location.hash !== "#" + route) location.hash = route;
  if (queueActive) tidyPeer();
  currentRoute = route;
  $$(".view").forEach((view) => view.classList.toggle("active", view.id === `view-${route}`));
  $$(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.route === route));
  $(".main-nav").classList.remove("open");
  if (route === "collection") renderCollection();
  if (route === "arena") {
    if (currentMatch) renderMatch();
    else showArenaSetup();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderCollection() {
  renderAlbums();
  const search = $("#card-search").value.trim().toLowerCase();
  const teamFilter = $("#team-filter").value;
  const rarityFilter = $("#rarity-filter").value;
  const ownedOnly = $("#owned-filter").checked;
  const filtered = cards.filter((card) => {
    const owned = profile.owned[card.id] || 0;
    if (ownedOnly && !owned) return false;
    if (teamFilter !== "all" && card.team !== teamFilter) return false;
    if (rarityFilter !== "all" && card.rarity !== rarityFilter) return false;
    if (search && !`${card.name} ${card.team} ${card.role}`.toLowerCase().includes(search)) return false;
    return true;
  }).sort((a, b) => Number(Boolean(profile.owned[b.id])) - Number(Boolean(profile.owned[a.id])) || b.overall - a.overall || a.name.localeCompare(b.name));
  $("#collection-grid").innerHTML = filtered.map((card) => `<button class="collection-card" data-card-id="${card.id}" aria-label="View ${escapeHTML(card.name)} card">${cardMarkup(card)}</button>`).join("");
  $("#collection-grid").classList.toggle("hidden", filtered.length === 0);
  $("#collection-empty").classList.toggle("hidden", filtered.length > 0);
  $("#result-count").textContent = `${filtered.length} CARD${filtered.length === 1 ? "" : "S"} IN ARCHIVE`;
  $("#collection-count").textContent = fmt(ownedCount());
  $("#collection-unique").textContent = fmt(Object.keys(profile.owned).filter((id) => profile.owned[id] > 0).length);
}

function populateTeamFilter() {
  const teams = [...new Set(cards.map((card) => card.team))].sort();
  $("#team-filter").innerHTML = `<option value="all">All franchises</option>${teams.map((team) => `<option value="${escapeHTML(team)}">${escapeHTML(team)}</option>`).join("")}`;
}

function showArenaSetup() {
  currentMatch = null;
  $("#arena-setup").classList.remove("hidden");
  $("#online-lobby").classList.add("hidden");
  $("#game-board").classList.add("hidden");
  renderDeckControl();
}

function showOnlineLobby() {
  $("#arena-setup").classList.add("hidden");
  $("#game-board").classList.add("hidden");
  $("#online-lobby").classList.remove("hidden");
}

function renderDeckControl() {
  if (!profile || !$("#deck-preview")) return;
  const deck = activeDeckCards();
  $("#deck-selected-count").textContent = deck.length;
  $("#deck-preview").innerHTML = deck.map((card) => `<span class="deck-preview-card" title="${escapeHTML(card.name)}" style="--team:${teamColor(card.team)}">${card.portrait ? `<img src="${escapeHTML(card.portrait)}" alt="" loading="lazy">` : `<b>${escapeHTML(card.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join(""))}</b>`}</span>`).join("");
  $("#start-solo").disabled = deck.length !== DECK_SIZE;
  $("#show-online").disabled = deck.length !== DECK_SIZE;
}

function updateDeckDraftUI() {
  const count = $("#deck-draft-count");
  if (!count) return;
  count.textContent = `${deckDraft.length}/${DECK_SIZE}`;
  $("#deck-editor-save").disabled = deckDraft.length !== DECK_SIZE;
  $$("[data-deck-select]").forEach((input) => input.closest(".deck-select-card")?.classList.toggle("selected", input.checked));
}

function openDeckEditor() {
  deckDraft = [...normalizeDeck(profile)];
  const owned = ownedUniqueCards().sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name));
  const list = owned.map((card) => `<label class="deck-select-card ${deckDraft.includes(card.id) ? "selected" : ""}"><input type="checkbox" data-deck-select value="${card.id}" ${deckDraft.includes(card.id) ? "checked" : ""}><span>${cardMarkup(card, { owned: profile.owned[card.id], compact: true })}</span></label>`).join("");
  openModal("BUILD YOUR DECK", "MATCH SETUP · CHOOSE EIGHT UNIQUE PLAYERS", `<p class="deck-editor-copy">Pick eight cards from your club. You can play up to five of them during a match. <b><span id="deck-draft-count">${deckDraft.length}/${DECK_SIZE}</span> selected</b></p><div class="deck-editor-grid">${list || `<p class="empty-state">OPEN A PLAYER PACK TO BUILD YOUR DECK.</p>`}</div><div class="deck-editor-actions"><button id="deck-editor-save" class="button button-primary" ${deckDraft.length !== DECK_SIZE ? "disabled" : ""}><span>SAVE FIVE-CARD DECK</span><b>✓</b></button></div>`);
}

function saveDeckDraft() {
  if (deckDraft.length !== DECK_SIZE) return;
  profile.deck = [...deckDraft];
  saveProfile();
  closeModal();
  showToast("EIGHT-CARD DECK SAVED.");
}

function randomItem(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function shuffled(list) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function callAttribute(hand, rivals, allowed, previous) {
  const candidates = CHALLENGE_POOL.filter(({key}) => !allowed || allowed.includes(key));
  const weighted = candidates.map(({key}) => {
    let wins = 0, losses = 0;
    for (const own of hand) for (const rival of rivals) {
      const outcome = compareCards(own, rival, key);
      if (outcome > 0) wins++;
      if (outcome < 0) losses++;
    }
    // Prefer calls that give both captains a meaningful choice.
    const pairs = hand.length * rivals.length;
    const balance = 2 * Math.min(wins, losses) / pairs;
    const variety = (wins + losses) / pairs;
    return { key, weight: (.03 + 3 * balance + variety) * (key === previous ? .65 : 1) };
  });
  let roll = Math.random() * weighted.reduce((sum,c) => sum + c.weight, 0);
  return (weighted.find(c => (roll -= c.weight) < 0) || weighted.at(-1)).key;
}

function getChallenge(key) {
  return CHALLENGE_POOL.find((challenge) => challenge.key === key) || CHALLENGE_POOL[0];
}

function pickHand(candidates, size = DECK_SIZE) {
  const unique = [...new Map(candidates.map((card) => [card.id, card])).values()];
  return shuffled(unique).slice(0, Math.min(size, unique.length));
}

const ARENA_EVENTS = [
  {id:"underdog",name:"Underdog Cup",description:"One Epic or higher per deck. The featured stat family rotates daily.",color:"#fac28a"},
  { id: "boundary", name: "Boundary Rush", description: "Five batting duels testing runs, high score and sixes.", keys: ["runs", "highScore", "sixes"], color: "#ffb36e" },
  { id: "bowling", name: "Spell Masters", description: "Build a bowling attack for wickets, economy and best figures.", keys: ["wickets", "economy", "bestBowling"], color: "#75d9ed" },
  { id: "sprint", name: "Death Overs", description: "Face five calls from strike rate, economy and high score.", keys: ["strikeRate", "economy", "highScore"], color: "#cfacff" }
];

let audioEngine;
let soundOn = true;
function refreshSound() {
  $("#sound-toggle").textContent = soundOn ? "Sound on" : "Sound off";
  $("#sound-toggle").setAttribute("aria-pressed", String(soundOn));
}

function soundCue(type) {
  if (!soundOn || !audioEngine || audioEngine.state !== "running") return;
  const notes = {pick:[440], start:[330,495], win:[440,554,660], loss:[330,247], tie:[370,370], latch:[147,220], coins:[784,988,1175], card:[494,622,740,988]};
  (notes[type] || []).forEach((hz,i) => {
    const t = audioEngine.currentTime + i * .095;
    const oscillator = audioEngine.createOscillator();
    const gain = audioEngine.createGain();
    oscillator.type = type === "pick" ? "sine" : "triangle";
    oscillator.frequency.value = hz;
    gain.gain.setValueAtTime(.0001,t);
    gain.gain.exponentialRampToValueAtTime(.055,t+.012);
    gain.gain.exponentialRampToValueAtTime(.0001,t+.14);
    oscillator.connect(gain).connect(audioEngine.destination);
    oscillator.start(t); oscillator.stop(t+.15);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  });
}

function startSolo(eventId) {
  const hand = activeDeckCards();
  if (hand.length < DECK_SIZE) {
    showToast("COLLECT EIGHT UNIQUE CARDS TO ENTER THE ARENA.");
    setRoute("market");
    return;
  }
  const arenaEvent = ARENA_EVENTS.find(item => item.id === eventId);
  const cup=eventId==="underdog";
  if(cup && hand.filter(isStar).length>1){showToast("Underdog Cup allows one Epic or higher. Edit your deck.");openDeckEditor();return;}
  const average = hand.reduce((sum, card) => sum + card.overall, 0) / hand.length;
  const rivals = cards.filter((card) => !hand.some((own) => own.id === card.id) && card.overall <= average + 13 && card.overall >= average - 10);
  const botHand = cup ? pickHand(cards.filter(c=>!isStar(c)&&!hand.some(h=>h.id===c.id)),DECK_SIZE) : pickHand(rivals.length >= DECK_SIZE ? rivals : cards.filter((card) => !hand.some((own) => own.id === card.id)), DECK_SIZE);
  const eventKeys=cup ? (Number(dateKey().slice(-2))%2 ? ["sixes","runs","strikeRate"] : ["economy","wickets","bestBowling"]) : arenaEvent?.keys;
  currentMatch = {
    mode: "solo", phase: "pick", roundIndex: 0, eventName: arenaEvent?.name, eventKeys, challenges: [callAttribute(hand, botHand, eventKeys)],
    hand, deckIds: hand.map((card) => card.id), botHand, selectedId: null, wins: 0, losses: 0, ties: 0,
    playerName: profile.name, opponentName: "THE HOUSE",
  };
  renderMatch();
}

function challengeRaw(card, key) {
  if (key === "bestBowling") return card.bestWickets != null ? [card.bestWickets, -card.bestRuns] : null;
  if (key === "economy") return card.economy == null ? null : [-card.economy];
  const value = card[key];
  return value == null ? null : [Number(value)];
}

function compareCards(first, second, key) {
  const a = challengeRaw(first, key);
  const b = challengeRaw(second, key);
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const av = a[i] ?? -Infinity;
    const bv = b[i] ?? -Infinity;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }
  return 0;
}

function aiPick(hand, challengeKey) {
  const ordered = [...hand].sort((a, b) => compareCards(b, a, challengeKey));
  if (Math.random() < 0.28 && ordered.length > 2) return randomItem(ordered.slice(1, 4));
  return ordered[0];
}

function currentChallenge() {
  return getChallenge(currentMatch.challenges[currentMatch.roundIndex]);
}

function blindPickMarkup(match) {
  if (match.mode !== "online" || match.format==="friendly") return "";
  if (match.result === "draw") return `<div class="blind-pick-panel"><span class="eyebrow">NO CARD TRANSFER</span><p>The five-round duel finished level. Your eight-card decks stay with their captains.</p></div>`;
  if (match.stealResolved && match.stolenCard) {
    const winnerOwnsCard = match.result === "win";
    return `<div class="blind-pick-panel transfer-done"><span class="eyebrow">${winnerOwnsCard ? "CARD ADDED TO YOUR CLUB" : "RIVAL’S BLIND PICK"}</span><div class="transfer-card-line"><span class="blind-card-mini" style="--team:${teamColor(match.stolenCard.team)}">${match.stolenCard.portrait ? `<img src="${escapeHTML(match.stolenCard.portrait)}" alt="" loading="lazy">` : "✦"}</span><div><b>${escapeHTML(match.stolenCard.name.toUpperCase())}</b><small>${escapeHTML(match.stolenCard.rarity)} · ${coinMark} ${fmt(match.stolenCard.value)} BC</small></div></div></div>`;
  }
  if (match.result === "win") {
    if (match.stealPending) return `<div class="blind-pick-panel"><span class="eyebrow">PICK SENT · WAITING</span><p>The host is checking the card transfer.</p></div>`;
    const backs = (match.opponentDeckIds || []).map((id, index) => `<button class="blind-card-back back-${match.rivalBack}" data-blind-card="${escapeHTML(id)}" aria-label="Blind pick ${index + 1}"><span>CS</span><b>0${index + 1}</b></button>`).join("");
    return `<div class="blind-pick-panel"><span class="eyebrow">WINNER’S PICK · CHOOSE ONE</span><h3>TAKE A CARD FROM THEIR DECK.</h3><p>These eight cards stay hidden until you choose. The selected card moves to your club.</p><div class="blind-pick-grid">${backs}</div></div>`;
  }
  return `<div class="blind-pick-panel"><span class="eyebrow">RIVAL’S PICK</span><p>The winner is choosing one hidden card from your eight-card deck.</p></div>`;
}

function renderMatch() {
  if (!currentMatch) return;
  $("#arena-setup").classList.add("hidden");
  $("#online-lobby").classList.add("hidden");
  $("#game-board").classList.remove("hidden");
  const match = currentMatch;
  if (match.phase === "reveal" && match.soundedRound !== match.roundIndex) {
    match.soundedRound = match.roundIndex;
    soundCue({you:"win",opponent:"loss",tie:"tie"}[match.reveal.winner]);
  }
  const roundNo = match.roundIndex + 1;
  const challenge = currentChallenge();
  const youName = match.playerName || profile.name;
  const opponentName = match.opponentName || (match.mode === "solo" ? "THE HOUSE" : "FRIEND");
  const yourMark = (youName[0] || "Y").toUpperCase();
  const oppMark = (opponentName[0] || "O").toUpperCase();
  const roundBars = Array.from({ length: MATCH_ROUNDS }, (_, index) => `<span class="${index < roundNo - (match.phase === "pick" ? 1 : 0) ? "done" : ""}"></span>`).join("");
  let content = "";
  if (match.phase === "pick") {
    const available = match.hand;
    const selected = available.find((card) => card.id === match.selectedId);
    content = `<p class="pick-hint">SELECT ONE PLAYER CARD FOR <b>${challenge.short}</b></p>
      <div class="hand-grid">${available.map((card) => `<button class="hand-card ${card.id === match.selectedId ? "selected" : ""}" data-hand-card="${card.id}" aria-label="Choose ${escapeHTML(card.name)}">${cardMarkup(card, { owned: profile.owned[card.id] || 1, highlight: challenge.key })}</button>`).join("")}</div>
      ${callPanel(match)}<div class="hand-commit">${match.mode === "online" && match.phase === "wait" ? "" : `<button class="button button-primary" id="confirm-pick" ${selected ? "" : "disabled"}><span>${match.mode === "online" ? "LOCK IN CARD" : "PLAY THIS CARD"}</span><b>↗</b></button>`}</div>`;
  } else if (match.phase === "wait") {
    content = `<div class="waiting-turn"><div class="waiting-card"><span class="back-${equippedBack()}">CS</span></div><b>YOUR CARD IS LOCKED.</b><p>Waiting for ${escapeHTML(opponentName)} to make their pick.</p><span class="waiting-pulse"><i></i><i></i><i></i></span></div>`;
  } else if (match.phase === "reveal") {
    const result = match.reveal;
    const won = result.winner === "you";
    const tied = result.winner === "tie";
    const verdict = tied ? "TIED ROUND" : won ? "ROUND WON" : "ROUND LOST";
    const verdictClass = tied ? "tie" : won ? "" : "lose";
    const side = (card, label) => `<div class="duel-score"><small>${label}</small><strong>${escapeHTML(metricText(card, challenge.key))}</strong></div>`;
    content = `<section class="battle-reveal ${verdictClass}" aria-label="Round result">
       <div class="round-result">
         ${side(result.yourCard,"YOUR CARD")}
         <div class="round-verdict"><small>${challenge.short}</small><strong>${verdict}</strong>${match.callDecided ? "<small>Captain’s Call broke the tie</small>" : ""}</div>
         ${side(result.opponentCard,"RIVAL CARD")}
       </div>
       <div class="reveal-card">${cardMarkup(result.yourCard, { highlight: challenge.key, owned: profile.owned[result.yourCard.id] || 1 })}</div>
       <div class="reveal-card">${cardMarkup(result.opponentCard, { highlight: challenge.key, owned: 0, locked: false })}</div>
      </section>
      <div class="reveal-actions"><button class="button button-primary" id="continue-match"><span>${roundNo === MATCH_ROUNDS ? "VIEW MATCH RESULT" : "NEXT ROUND"}</span><b>→</b></button></div>`;
  } else if (match.phase === "done") {
    const won = match.result === "win";
    const draw = match.result === "draw";
    const title = draw ? "SQUARE." : won ? "CLUB VICTORY." : "NEXT INNINGS.";
    content = `<div class="match-finish"><span class="finish-stamp">FULL TIME · ${match.wins} ROUND${match.wins === 1 ? "" : "S"} WON</span><h2>${draw ? "A CLOSE" : won ? "YOUR CLUB" : match.mode === "solo" ? "THE HOUSE" : "YOUR OPPONENT"}<br><em>${draw ? "CALL." : "TAKES IT."}</em></h2><p>${match.wins} rounds won <span>·</span> ${match.losses} lost <span>·</span> ${match.ties} tied</p><div class="finish-payout">${match.mode === "solo" ? "Practice · 0 BC" : "+" + fmt(match.reward) + " BC"}${match.trophyGain ? " · +" + match.trophyGain + " trophies" : ""}</div>${won && match.format!=="friendly" ? '<button class="button button-outline" data-wallet>View victory chest</button>' : ""}${blindPickMarkup(match)}${rematchControl(match)}<div class="finish-actions"><button class="button button-primary" id="rematch"><span>${match.mode === "solo" ? "RUN IT BACK" : "FIND NEXT MATCH"}</span><b>↗</b></button><button class="button button-quiet" id="leave-match">BACK TO ARENA <span>→</span></button></div></div>`;
  }
  const phaseTag = match.mode === "online" ? match.format.toUpperCase()+" MATCH" : (match.eventName || "HOUSE MATCH");
  const opponentScore = match.opponentWins ?? match.losses;
  $("#game-board").innerHTML = `<div class="game-topbar"><span class="game-title"><b>CREASE SHIFT</b> / ${phaseTag}</span><span class="round-count">${match.phase === "done" ? "MATCH COMPLETE" : `ROUND ${String(roundNo).padStart(2, "0")} <em>/ 0${MATCH_ROUNDS}</em>`}</span><button class="icon-button" id="exit-match" aria-label="Exit match">×</button></div>
     ${match.series ? `<p class="series-line">Head to head · ${match.series.w}W / ${match.series.l}L / ${match.series.d}D</p>` : ""}<div class="scoreboard"><div class="score-side"><span class="score-crest back-${equippedBack()}">${escapeHTML(yourMark)}</span><div><b>${escapeHTML(youName.toUpperCase())}</b><small>YOUR CLUB</small></div></div><div class="score-number">${match.wins}<i>:</i>${opponentScore}</div><div class="score-side"><div><b>${escapeHTML(opponentName.toUpperCase())}</b><small>${match.mode === "solo" ? "HOUSE XI" : "OPPONENT"}</small></div><span class="score-crest back-${match.rivalBack||"club"}">${escapeHTML(oppMark)}</span></div></div>
     ${match.phase === "done" ? content : `<div class="challenge-banner"><span>ROUND ${String(roundNo).padStart(2, "0")} · CHALLENGE</span><h2>${escapeHTML(challenge.title.split(" ").slice(0, -1).join(" ") || challenge.title)} <em>${escapeHTML(challenge.title.split(" ").at(-1))}</em></h2><p>${escapeHTML(challenge.hint)}</p></div><div class="round-progress">${roundBars}</div>${content}`}`;
}

function playSoloCard() {
  const match = currentMatch;
  if (!match?.selectedId) return;
  const playerCard = match.hand.find((card) => card.id === match.selectedId);
  const challenge = currentChallenge();
  const botCard = aiPick(match.botHand, challenge.key);
  lockCall(match,"myCall",match.draftCall);
  if(Math.random()<.35) lockCall(match,"rivalCall",randomItem(["batting","bowling"]));
  match.draftCall=null;
  const result = roundOutcome(match,playerCard,botCard,challenge.key);
  match.hand = match.hand.filter((card) => card.id !== playerCard.id);
  match.botHand = match.botHand.filter((card) => card.id !== botCard.id);
  match.selectedId = null;
  match.phase = "reveal";
  match.reveal = { yourCard: playerCard, opponentCard: botCard, winner: result > 0 ? "you" : result < 0 ? "opponent" : "tie" };
  recordRound(match);
  if (result > 0) match.wins++;
  else if (result < 0) match.losses++;
  else match.ties++;
  renderMatch();
}

function advanceSoloMatch() {
  const match = currentMatch;
  if (match?.phase !== "reveal") return;
  if (match.roundIndex + 1 >= MATCH_ROUNDS) {
    const status = match.wins > match.losses ? "win" : match.wins < match.losses ? "loss" : "draw";
    match.result = status;
    match.reward = 0;
    match.phase = "done";
    profile.games++;
    if (status === "win") profile.wins++;
    else if (status === "draw") profile.draws++;
    else profile.losses++;
    if (match.result === "win") awardChest(true);
    saveProfile();
  } else {
    match.challenges.push(callAttribute(match.hand, match.botHand, match.eventKeys, currentChallenge().key));
    match.roundIndex++;
    match.phase = "pick";
    match.selectedId = null;
  }
  renderMatch();
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function openModal(title, kicker, body) {
  $("#modal-root").innerHTML = `<div class="modal-backdrop" data-modal-backdrop><section class="modal" role="dialog" aria-modal="true" aria-label="${escapeHTML(title)}"><header class="modal-head"><div><span>${escapeHTML(kicker)}</span><h2>${escapeHTML(title)}</h2></div><button class="icon-button" data-close-modal aria-label="Close">×</button></header><div class="modal-body">${body}</div></section></div>`;
  $("[data-close-modal]").focus();
}

function closeModal() {
  $("#modal-root").innerHTML = "";
}

function openCardDetail(id) {
  const card = cardsById.get(id);
  if (!card) return;
  const count = profile.owned[id] || 0;
  const own = count > 0;
  const button = own ? saleButton(card) : '<button class="button button-primary" data-market-panel="packs">Find this player</button>';
  const source = card.photoSource ? `<p class="locked-note">Portrait source: <a href="${escapeHTML(card.photoSource)}" target="_blank" rel="noopener">${escapeHTML(new URL(card.photoSource).hostname)}</a></p>` : "";
  openModal(own ? "CLUB CARD" : "ARCHIVE CARD", `${card.rarity} · ${card.overall} OVR · ${fmt(card.value)} BC`, `<div class="detail-layout">${cardMarkup(card, { owned: count, locked: !own })}<div class="detail-meta"><div class="detail-overall" style="--rarity:${getComputedStyle(document.documentElement).getPropertyValue(`--rarity-${rarityClass(card)}`)}">${card.overall}<small>OVERALL RATING · ${card.rarity}</small></div><h3>${escapeHTML(card.name.toUpperCase())}</h3><p class="team">${escapeHTML(card.team.toUpperCase())} · ${escapeHTML(card.role.toUpperCase())}</p><p>${card.matches} appearances from ${card.firstSeason} to ${card.lastSeason}. This card’s estimated game value is <b>${coinMark} ${fmt(card.value)} BC</b>.</p><div class="detail-actions">${button}</div>${!own ? `<p class="locked-note">${card.rarity === "COMMON" ? "Common packs contain three Common cards." : `Open a ${card.rarity} pack for one guaranteed ${card.rarity} card. Its other two cards are from lower tiers.`}</p>` : ""}${source}</div></div>`);
}

const RANKS = [
  {name:"Club XI", min:0, gain:20}, {name:"District XI", min:100, gain:25},
  {name:"State XI", min:300, gain:30}, {name:"Premier XI", min:600, gain:35},
  {name:"Champions XI", min:1000, gain:40}
];
const CASES = [
  {name:"Net Bag", mark:"N", tint:"#71d7bb", minutes:5, tier:"COMMON", coins:100},
  {name:"Tour Case", mark:"T", tint:"#79baff", minutes:15, tier:"MID-RARE", coins:250},
  {name:"Pavilion Trunk", mark:"P", tint:"#c39bff", minutes:40, tier:"RARE", coins:500},
  {name:"Honours Vault", mark:"H", tint:"#efbf63", minutes:90, tier:"EPIC", coins:900}
];
function currentRank() { return RANKS.filter(rank => profile.trophies >= rank.min).at(-1); }
function awardChest(practice) {
  const roll = Math.random();
  const level = roll < .50 ? 0 : roll < .80 ? 1 : roll < .95 ? 2 : 3;
  const spec = CASES[level];
  const reward = practice || Math.random() < .5
    ? {cardId:randomItem(cards.filter(c => c.rarity === spec.tier)).id}
    : {coins:spec.coins};
  profile.chests.push({id:crypto.randomUUID(),level,unlockAt:Date.now()+spec.minutes*60000,reward});
}
function chestRack() {
  const slots = profile.chests.map(chest => {
    const spec = CASES[chest.level] || {name:"Victory Case",mark:"V",tint:"#afc29a"};
    return `<article class="case-slot" style="--case:${spec.tint}"><i class="kit-case shape-${spec.mark}" aria-hidden="true">${spec.mark}</i><strong>${spec.name}</strong><button data-open-chest="${escapeHTML(chest.id)}" data-unlock="${chest.unlockAt}">Check timer</button></article>`;
  });
  while(slots.length < 4) slots.push('<div class="case-slot vacant"><i aria-hidden="true">+</i><small>Open slot</small></div>');
  return slots.join("");
}
function renderLocker() {
  const rank = currentRank(), next = RANKS[RANKS.indexOf(rank)+1];
  $("#rank-line").textContent = rank.name + " · " + profile.trophies + " trophies";
  $("#rank-detail").textContent = "+" + rank.gain + " per online win" + (next ? " · " + (next.min-profile.trophies) + " to " + next.name : " · Top division");
  $("#case-rack").innerHTML = chestRack();
  updateChestTimers();
}

function updateChestTimers() {
  for (const button of $$("[data-open-chest]")) {
    const seconds = Math.max(0, Math.ceil((Number(button.dataset.unlock) - Date.now()) / 1000));
    button.disabled = seconds > 0;
    button.textContent = seconds ? `Opens in ${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s` : "Open chest";
  }
}

function openWallet() {
  openModal("Club wallet", "BOUNDARY COINS", `<div class="club-wallet"><strong>${coinMark} ${fmt(profile.coins)} BC</strong>
    <p>Demo top-up · ₹50 = 500 BC. No payment is taken.</p>
    <button class="button button-primary" data-market-panel="coins">Browse demo BC offers</button>
    <h3>Kit locker</h3><p>Timers start when you win. Open your case when it’s ready.</p>
    <div class="case-rack">${chestRack()}</div></div>`);
  updateChestTimers();
}

function claimChest(id) {
  const index = profile.chests.findIndex(chest => chest.id === id);
  if (index < 0 || Date.now() < profile.chests[index].unlockAt) return;
  const { reward, level } = profile.chests.splice(index, 1)[0];
  const spec = CASES[level] || {name:"Victory Case",tint:"#afc29a"};
  let prize;
  if (reward.cardId) {
    profile.owned[reward.cardId] = (profile.owned[reward.cardId] || 0) + 1;
    prize = cardsById.get(reward.cardId).name;
  } else {
    profile.coins += reward.coins;
    prize = reward.coins + " BC";
  }
  saveProfile();
  if (currentRoute === "collection") renderCollection();
  const loot = reward.cardId ? cardMarkup(cardsById.get(reward.cardId)) : coinMark;
  openModal(spec.name, "CHEST REWARD", `<div class="chest-show" style="--case:${spec.tint}">
    <div class="opening-case" aria-hidden="true"><i></i><b></b></div>
    <div class="loot-reveal"><div class="loot-art">${loot}</div><strong>${escapeHTML(prize)}</strong>
    <small>${reward.cardId ? "Added to your collection" : "Added to your wallet"}</small></div>
    <button class="button button-outline" data-wallet>Back to wallet</button></div>`);
  const stage = $(".chest-show");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const playOpening = async () => {
    if (!soundOn || !audioEngine) return;
    if (audioEngine.state === "suspended") await audioEngine.resume();
    if (!stage.isConnected) return;
    soundCue("latch");
    setTimeout(() => { if (stage.isConnected) soundCue(reward.cardId ? "card" : "coins"); }, reduced ? 180 : 640);
  };
  playOpening().catch(() => {});

}

function openProfileEditor() {
  openModal("CAPTAIN PROFILE", activeAccount ? "YOUR CLUB · CLOUD PROFILE" : "YOUR CLUB · GUEST PROFILE", `<p class="credits-note">Choose the name displayed in the arena. ${activeAccount ? "Your club syncs to your account." : "Your guest club is saved in this browser."}</p><p class="locked-note">${isKeyClub(activeAccount) ? "Club key enabled · keep your downloaded key" : activeAccount?.is_anonymous ? "Instant club" : activeAccount ? "Signed in as " + escapeHTML(activeAccount.email) : "Playing as guest"}</p><button class="button button-outline" data-account-exit>${activeAccount ? "Sign out" : "Go to sign-in"}</button><label class="field-label" for="captain-name-input">CAPTAIN NAME</label><div class="profile-edit"><input id="captain-name-input" maxlength="14" value="${escapeHTML(profile.name)}"><button class="button button-primary" id="save-profile-name"><span>SAVE NAME</span><b>✓</b></button></div><p class="locked-note">${profile.games} matches · ${profile.wins} wins · ${fmt(collectionValue())} BC collection value</p>`);
}

function openCredits() {
  const list = photoCredits.map((entry) => `<div class="credit-row"><span>${escapeHTML(entry.name)}</span>${entry.source ? `<a href="${escapeHTML(entry.source)}" target="_blank" rel="noopener">PHOTO SOURCE ↗</a>` : `<small class="credit-source-missing">SOURCE NOT RECORDED</small>`}</div>`).join("");
  openModal("IMAGE CREDITS", "PLAYER PORTRAITS · SOURCE DIRECTORY", `<p class="credits-note">Portraits are shown as player identity artwork with source links. Image copyright and reuse rights remain with the respective publishers or photographers. The stat archive uses Cricsheet records under ODbL 1.0. Crease Shift is fan-made and is not affiliated with the IPL or BCCI.</p><div class="credits-list">${list}</div>`);
}

function drawPackCard(usedIds, allowedTiers) {
  const availableTiers = allowedTiers.filter((tier) => cards.some((card) => card.rarity === tier && !usedIds.has(card.id)));
  const weightedTiers = availableTiers.length ? availableTiers : allowedTiers;
  const totalWeight = weightedTiers.reduce((sum, tier) => sum + (RARITY_WEIGHTS[tier] || 1), 0);
  let point = Math.random() * totalWeight;
  let desired = weightedTiers[0];
  for (const tier of weightedTiers) {
    point -= RARITY_WEIGHTS[tier] || 1;
    if (point <= 0) { desired = tier; break; }
  }
  let pool = cards.filter((card) => !usedIds.has(card.id) && card.rarity === desired);
  if (!pool.length) pool = cards.filter((card) => card.rarity === desired);
  const unowned = pool.filter((card) => !profile.owned[card.id]);
  const chosen = randomItem(unowned.length && Math.random() < 0.82 ? unowned : pool);
  usedIds.add(chosen.id);
  return chosen;
}

function buyPack(tier) {
  const pack = PACKS.find((item) => item.tier === tier);
  if (!pack) return;
  if (profile.coins < pack.price) {
    showToast("NOT ENOUGH BOUNDARY COINS. WIN A MATCH TO EARN MORE.");
    return;
  }
  profile.coins -= pack.price;
  const drawn = [];
  const used = new Set();
  const tierIndex = TIER_ORDER.indexOf(tier);
  const lowerTiers = TIER_ORDER.slice(0, tierIndex);
  drawn.push(drawPackCard(used, [tier]));
  for (let index = 1; index < 3; index++) drawn.push(drawPackCard(used, lowerTiers.length ? lowerTiers : [tier]));
  const dupes = [];
  drawn.forEach((card) => {
    if (profile.owned[card.id]) dupes.push(card);
    profile.owned[card.id] = (profile.owned[card.id] || 0) + 1;
  });
  profile.packsOpened = (profile.packsOpened || 0) + 1;
  saveProfile();
  renderCollection();
  renderPackReveal(drawn, dupes, pack);
}

function renderMarket() {
  const node = $("#pack-store-grid");
  if (!node) return;
  if (!$("#market-sell").hidden) renderSaleList();
  $("#coin-offers").innerHTML = BC_OFFERS.map((offer,index) => `<article class="coin-ticket">
    <div class="coin-face" aria-hidden="true">${coinMark}</div><h3>${offer.name}</h3><strong>${fmt(offer.base + offer.bonus)} <small>BC</small></strong>
    <p>${offer.bonus ? fmt(offer.base) + " BC + " + offer.bonus + " bonus BC" : "Standard top-up"}</p>
    <button data-bc-offer="${index}" class="button button-outline">Add demo BC · ₹${offer.rupees}</button></article>`).join("");
  node.innerHTML = PACKS.map((pack, index) => {
    const lower = index === 0 ? "ALL THREE COMMON" : `ONE ${pack.tier} · TWO LOWER`;
    return `<article class="rarity-pack rarity-${pack.tier.toLowerCase()}" style="--rarity-accent:var(--rarity-${pack.tier.toLowerCase()})"><div class="rarity-pack-top"><span>PACK 0${index + 1}</span><b>${pack.tier}</b></div><div class="rarity-pack-art"><span class="pack-halo"></span><div class="pack-ticket"><small>CREASE SHIFT</small><b>${pack.tier}<br><em>DROP</em></b><span>IPL PLAYER CARDS · 2008—2026</span><i>✦</i></div></div><p>${escapeHTML(pack.tagline)}</p><small class="rarity-pack-promise">${escapeHTML(pack.promise)}</small><button class="button ${index > 2 ? "button-primary" : "button-outline"}" data-buy-pack="${pack.tier}" ${profile.coins < pack.price ? "disabled" : ""}><span>OPEN <i>${coinMark}</i> ${fmt(pack.price)} BC</span><b>↗</b></button><small class="rarity-pack-count">EXACTLY 3 CARDS</small></article>`;
  }).join("");
}

function renderPackReveal(drawn, dupes, pack) {
  const highest = drawn.reduce((best, card) => TIER_ORDER.indexOf(card.rarity) > TIER_ORDER.indexOf(best.rarity) ? card : best, drawn[0]);
  const dupesWorth = dupes.reduce((sum, card) => sum + salePrice(card), 0);
  openModal("NEW ARRIVALS", `${pack.tier} PACK · TOP PULL ${highest.rarity}`, `<div class="pack-result-line">${escapeHTML(pack.promise)}${dupes.length ? ` · ${dupes.length} DUPLICATE${dupes.length === 1 ? "" : "S"} · EXCHANGE VALUE ${coinMark} ${fmt(dupesWorth)} BC` : " · THREE PLAYERS JOIN YOUR CLUB."}</div><div class="pack-reveal">${drawn.map((card) => `<div class="reveal-pack-card">${cardMarkup(card, { owned: profile.owned[card.id] })}</div>`).join("")}</div><div class="reveal-actions" style="margin-top:16px"><button class="button button-primary" data-close-modal><span>ADD TO MY CLUB</span><b>✓</b></button></div>`);
}

const BC_OFFERS = [
  {name:"Single", rupees:50, base:500, bonus:0},
  {name:"Boundary", rupees:100, base:1000, bonus:100}
];

function salePrice(card) { return card.value / 10; }

function saleLock(card) {
  if (!(profile.owned[card.id] > 0)) return "Already sold";
  if (profile.owned[card.id] > 1) return "";
  if (currentMatch?.mode === "online" && currentMatch.deckIds.includes(card.id) &&
      (currentMatch.phase !== "done" || (currentMatch.result === "loss" && !currentMatch.stealResolved))) return "In online match";
  if (ownedUniqueCards().length <= DECK_SIZE) return "Needed for deck";
  return "";
}

function saleButton(card) {
  const lock = saleLock(card);
  return `<button class="button button-outline" data-sell-id="${card.id}" ${lock ? "disabled" : ""}>${lock || "Sell · " + fmt(salePrice(card)) + " BC"}</button>`;
}

function renderSaleList() {
  const query = $("#sale-search").value.trim().toLowerCase();
  const available = ownedUniqueCards().filter(card => card.name.toLowerCase().includes(query))
    .sort((a,b) => Number(Boolean(saleLock(a))) - Number(Boolean(saleLock(b))) || b.value-a.value);
  $("#sale-list").innerHTML = available.map(card => `<article class="sale-row">
    <div class="sale-portrait" style="--team:${teamColor(card.team)}">${card.portrait ? `<img src="${escapeHTML(card.portrait)}" loading="lazy" alt="">` : escapeHTML(card.name[0])}</div>
    <div><strong>${escapeHTML(card.name)}</strong><small>${card.rarity} · ${profile.owned[card.id]} owned</small>
    <small>Value ${fmt(card.value)} BC · Sale ${fmt(salePrice(card))} BC</small></div>${saleButton(card)}</article>`).join("") || "<p>No matching players.</p>";
}

function sellPlayer(id) {
  const card = cardsById.get(id);
  if (!card || saleLock(card)) return;
  profile.owned[id]--;
  profile.coins += salePrice(card);
  saveProfile();
  closeModal();
  renderCollection();
  marketReceipt(`${card.name} sold · +${fmt(salePrice(card))} BC`);
}

function marketReceipt(message) {
  soundCue("win");
  showToast(message);
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    $("#market-balance-amount").animate([{color:"#fff", transform:"translateY(4px)"},{color:"#d5f25f",transform:"translateY(0)"}],{duration:420});
  }
}

function showMarketPanel(key) {
  if (!["packs","sell","coins"].includes(key)) return;
  closeModal();
  if (currentRoute !== "market") setRoute("market");
  for (const button of $$(".market-switch button")) {
    const selected = button.dataset.marketPanel === key;
    button.setAttribute("aria-pressed",String(selected));
    $("#market-" + button.dataset.marketPanel).hidden = !selected;
  }
  if (key === "sell") renderSaleList();
}

// The first waiting client holds this signalling ID until a pair is connected.
let queueFormat="ranked";
const queueId=()=>"crease-shift-v3-"+queueFormat;
let queueActive = false;
let queueTimer;

function tidyPeer() {
  queueActive = false;
  clearTimeout(queueTimer);
  const peer = currentPeer;
  currentPeer = null;
  currentConnection = null;
  peer?.destroy();
}

function searchFailed(message) {
  tidyPeer();
  $("#queue-status").textContent = message;
  $("#retry-search").classList.remove("hidden");
}

function findMatch() {
  tidyPeer();
  showOnlineLobby();
  $("#retry-search").classList.add("hidden");
  if (!window.Peer) return searchFailed("The online game library could not load. Reload the game and try again.");
  try { onlineHand(); } catch (error) { return searchFailed(error.message); }
  queueActive = true;
  enterQueue(true);
}

function enterQueue(waitingSeat) {
  if (!queueActive) return;
  $("#queue-status").textContent = "Searching for another captain…";
  const peer = waitingSeat ? new Peer(queueId()) : new Peer();
  currentPeer = peer;
  const active = () => currentPeer === peer;
  function retry(seat = true) {
    if (!active() || !queueActive) return;
    tidyPeer();
    queueActive = true;
    queueTimer = setTimeout(() => enterQueue(seat), 250 + Math.random() * 750);
  }
  function timeout() {
    clearTimeout(queueTimer);
    queueTimer = setTimeout(() => retry(), 12000);
  }
  function bind(connection) {
    if (!active() || currentConnection) {
      connection.on("open", () => connection.close());
      return;
    }
    currentConnection = connection;
    timeout();
    connection.on("open", () => {
      if (!active()) return;
      $("#queue-status").textContent = "Opponent found. Preparing your decks…";
      if (!waitingSeat) connection.send({ type: "hello", clubId:profile.clubId,back:equippedBack(),name: profile.name, deckIds: onlineHand().map(card => card.id) });
    });
    connection.on("data", message => {
      if (!active()) return;
      if (queueActive && message?.type !== (waitingSeat ? "hello" : "start")) return retry();
      if (!queueActive && sameOpponent(message)) return;
      if (!queueActive && ["hello", "start"].includes(message?.type)) return;
      if (waitingSeat) handleHostMessage(message);
      else handleGuestMessage(message);
      if (queueActive && currentMatch?.mode === "online") {
        queueActive = false;
        clearTimeout(queueTimer);
        // Keep the established data channel while releasing the waiting seat.
        if (waitingSeat) peer.disconnect();
      }
    });
    const closed = () => {
      if (!active()) return;
      if (queueActive) retry();
      else handleDisconnect();
    };
    connection.on("close", closed);
    connection.on("error", closed);
  }
  queueTimer = setTimeout(() => {
    if (active()) searchFailed("Matchmaking could not connect. Check your connection and retry.");
  }, 18000);
  peer.on("open", () => {
    if (!active()) return;
    clearTimeout(queueTimer);
    if (!waitingSeat) bind(peer.connect(queueId(), { reliable: true }));
  });
  peer.on("connection", bind);
  peer.on("error", error => {
    if (!active() || !queueActive) return;
    if (waitingSeat && error.type === "unavailable-id") return retry(false);
    if (error.type === "peer-unavailable") return retry();
    searchFailed("Matchmaking is unavailable. Check your connection and retry.");
  });
  peer.on("disconnected", () => {
    if (active() && queueActive) searchFailed("Lost contact with matchmaking. Retry to find an opponent.");
  });
}

function onlineHand() {
  const hand = activeDeckCards();
  if (hand.length !== DECK_SIZE) throw new Error("Select eight owned cards in your match deck before joining.");
  return hand;
}

function cleanDeckIds(ids) {
  if (!Array.isArray(ids) || ids.length !== DECK_SIZE) return [];
  const normalized = ids.map(String);
  if (new Set(normalized).size !== DECK_SIZE || normalized.some((id) => !cardsById.has(id))) return [];
  return normalized;
}

function handleHostMessage(message) {
  if (!message || typeof message !== "object") return;
  if (message.type === "hello") {
    const guestName = String(message.name || "FRIEND").slice(0, 14).toUpperCase();
    try {
      const hand = onlineHand();
      const guestDeckIds = cleanDeckIds(message.deckIds);
      if (guestDeckIds.length !== DECK_SIZE) throw new Error("Your opponent needs to choose eight cards before joining.");
      const challenges = [callAttribute(hand, guestDeckIds.map(id => cardsById.get(id)))];
      const deckIds = hand.map((card) => card.id);
      currentMatch = { mode: "online", role: "host", phase: "pick", roundIndex: 0, challenges, hand, deckIds, opponentDeckIds: guestDeckIds, opponentRemainingIds: [...guestDeckIds], selectedId: null, wins: 0, opponentWins: 0, ties: 0, playerName: profile.name, opponentName: guestName, hostName: profile.name, guestName, stealResolved: false };
      setRival(currentMatch,message);
      currentConnection.send({ type: "start", clubId:profile.clubId,back:equippedBack(), hostName: profile.name, guestName, hostDeckIds: deckIds, challenges });
      renderMatch();
    } catch (error) {
      currentConnection?.send({ type: "error", message: error.message });
      showToast(error.message.toUpperCase());
    }
  } else if (message.type === "play" && currentMatch?.mode === "online") {
    const cardId = String(message.cardId || "");
    if (message.round !== currentMatch.roundIndex || !currentMatch.opponentRemainingIds.includes(cardId) || currentMatch.guestPickId) return;
    lockCall(currentMatch,"rivalCall",message.call);
    currentMatch.guestPickId = cardId;
    resolveOnlineRound();
  } else if (message.type === "claim") {
    const cardId = String(message.cardId || "");
    if (!currentMatch || currentMatch.format!=="ranked" || currentMatch.role !== "host" || currentMatch.result !== "loss" || currentMatch.stealResolved || !currentMatch.deckIds.includes(cardId) || !(profile.owned[cardId] > 0)) {
      currentConnection?.send({ type: "claim-rejected" });
      return;
    }
    profile.owned[cardId]--;
    currentMatch.stealResolved = true;
    currentMatch.stolenCard = cardsById.get(cardId);
    saveProfile();
    currentConnection?.send({ type: "claimed", cardId });
    renderMatch();
  } else if (message.type === "leave") {
    handleDisconnect();
  }
}

function handleGuestMessage(message) {
  if (!message || typeof message !== "object") return;
  if (message.type === "start") {
    try {
      const hand = onlineHand();
      const hostDeckIds = cleanDeckIds(message.hostDeckIds);
      if (hostDeckIds.length !== DECK_SIZE || !Array.isArray(message.challenges) || message.challenges.length !== 1 || !CHALLENGE_POOL.some(c => c.key === message.challenges[0])) throw new Error("The opponent sent an incomplete match setup.");
      const deckIds = hand.map((card) => card.id);
      currentMatch = { mode: "online", role: "guest", phase: "pick", roundIndex: 0, challenges: message.challenges, hand, deckIds, opponentDeckIds: hostDeckIds, opponentRemainingIds: [...hostDeckIds], selectedId: null, wins: 0, opponentWins: 0, ties: 0, playerName: profile.name, opponentName: message.hostName, hostName: message.hostName, guestName: message.guestName, stealResolved: false };
      setRival(currentMatch,message);
      renderMatch();
    } catch (error) {
      currentConnection?.send({ type: "leave" });
      searchFailed(error.message);
      showOnlineLobby();
    }
  } else if (message.type === "round") {
    if (!currentMatch || message.round !== currentMatch.roundIndex + 1) return;
    if (!CHALLENGE_POOL.some(c => c.key === message.attribute) || message.round >= MATCH_ROUNDS) return;
    currentMatch.challenges.push(message.attribute);
    currentMatch.roundIndex = message.round;
    currentMatch.phase = "pick";
    currentMatch.selectedId = null;
    currentMatch.hostPickId = null;
    currentMatch.guestPickId = null;
    renderMatch();
  } else if (message.type === "reveal") {
    const hostCard = cardsById.get(message.hostCardId);
    const guestCard = cardsById.get(message.guestCardId);
    if (!currentMatch || message.round !== currentMatch.roundIndex || !hostCard || !guestCard || !currentMatch.opponentRemainingIds.includes(hostCard.id) || !currentMatch.hand.some((card) => card.id === guestCard.id) || currentMatch.selectedId !== guestCard.id) return;
    currentMatch.hand = currentMatch.hand.filter((card) => card.id !== guestCard.id);
    currentMatch.opponentRemainingIds = currentMatch.opponentRemainingIds.filter((id) => id !== hostCard.id);
    currentMatch.selectedId = null;
    currentMatch.wins = message.winner === "guest" ? currentMatch.wins + 1 : currentMatch.wins;
    currentMatch.opponentWins = message.winner === "host" ? currentMatch.opponentWins + 1 : currentMatch.opponentWins;
    currentMatch.ties = message.winner === "tie" ? currentMatch.ties + 1 : currentMatch.ties;
    currentMatch.phase = "reveal";
    currentMatch.callDecided=message.callDecided===true;
    currentMatch.reveal = { yourCard: guestCard, opponentCard: hostCard, winner: message.winner === "guest" ? "you" : message.winner === "host" ? "opponent" : "tie" };
    recordRound(currentMatch);
    renderMatch();
  } else if (message.type === "finish") {
    finishOnlineGuest(message);
  } else if (message.type === "steal") {
    const cardId = String(message.cardId || "");
    if (!currentMatch || currentMatch.format!=="ranked" || currentMatch.role !== "guest" || currentMatch.result !== "loss" || currentMatch.stealResolved || !currentMatch.deckIds.includes(cardId) || !(profile.owned[cardId] > 0)) return;
    profile.owned[cardId]--;
    currentMatch.stealResolved = true;
    currentMatch.stolenCard = cardsById.get(cardId);
    saveProfile();
    renderMatch();
    showToast(`${currentMatch.stolenCard.name.toUpperCase()} WAS CLAIMED BY YOUR RIVAL.`);
  } else if (message.type === "claimed") {
    const cardId = String(message.cardId || "");
    if (!currentMatch || currentMatch.format!=="ranked" || currentMatch.role !== "guest" || currentMatch.result !== "win" || currentMatch.stealResolved || !currentMatch.opponentDeckIds.includes(cardId)) return;
    profile.owned[cardId] = (profile.owned[cardId] || 0) + 1;
    currentMatch.stealResolved = true;
    currentMatch.stealPending = false;
    currentMatch.stolenCard = cardsById.get(cardId);
    saveProfile();
    renderMatch();
    showToast(`${currentMatch.stolenCard.name.toUpperCase()} ADDED TO YOUR CLUB.`);
  } else if (message.type === "claim-rejected") {
    if (currentMatch) currentMatch.stealPending = false;
    showToast("THAT CARD COULD NOT BE TRANSFERRED. PICK AGAIN.");
    renderMatch();
  } else if (message.type === "error") {
    showToast("MATCH SETUP FAILED.");
    showToast((message.message || "MATCH ERROR").toUpperCase());
  }
}

function submitOnlinePick() {
  const match = currentMatch;
  if (!match?.selectedId) return;
  const ownCard = match.hand.find((card) => card.id === match.selectedId);
  if (!ownCard) return;
  const call=match.draftCall;
  lockCall(match,"myCall",call);match.draftCall=null;
  if (match.role === "host") {
    match.hostPickId = ownCard.id;
    resolveOnlineRound();
  } else {
    currentConnection?.send({ type: "play", call, round: match.roundIndex, cardId: ownCard.id });
    match.phase = "wait";
    renderMatch();
  }
}

function resolveOnlineRound() {
  const match = currentMatch;
  if (!match || match.role !== "host" || !match.hostPickId || !match.guestPickId) {
    if (match?.role === "host" && match.hostPickId) {
      match.phase = "wait";
      renderMatch();
    }
    return;
  }
  const hostCard = cardsById.get(match.hostPickId);
  const guestCard = cardsById.get(match.guestPickId);
  const challenge = currentChallenge();
  const outcome = roundOutcome(match,hostCard,guestCard,challenge.key);
  const winner = outcome > 0 ? "host" : outcome < 0 ? "guest" : "tie";
  match.hand = match.hand.filter((card) => card.id !== hostCard.id);
  match.opponentRemainingIds = match.opponentRemainingIds.filter((id) => id !== guestCard.id);
  match.wins = winner === "host" ? match.wins + 1 : match.wins;
  match.opponentWins = winner === "guest" ? match.opponentWins + 1 : match.opponentWins;
  match.ties = winner === "tie" ? match.ties + 1 : match.ties;
  match.phase = "reveal";
  match.reveal = { yourCard: hostCard, opponentCard: guestCard, winner: winner === "host" ? "you" : winner === "guest" ? "opponent" : "tie" };
  recordRound(match);
  currentConnection?.send({ type: "reveal", callDecided:match.callDecided, round: match.roundIndex, hostCardId: hostCard.id, guestCardId: guestCard.id, winner });
  renderMatch();
}

function advanceOnlineMatch() {
  const match = currentMatch;
  if (match.role === "guest") {
    showToast("THE HOST IS MOVING THE MATCH FORWARD.");
    return;
  }
  const nextRound = match.roundIndex + 1;
  if (nextRound >= MATCH_ROUNDS) {
    const hostResult = match.wins > match.opponentWins ? "win" : match.wins < match.opponentWins ? "loss" : "draw";
    const guestResult = hostResult === "win" ? "loss" : hostResult === "loss" ? "win" : "draw";
    const hostReward = hostResult === "win" ? 350 : hostResult === "draw" ? 250 : 150;
    const guestReward = guestResult === "win" ? 350 : guestResult === "draw" ? 250 : 150;
    const final = { type: "finish", hostWins: match.wins, guestWins: match.opponentWins, hostReward, guestReward };
    currentConnection?.send(final);
    applyOnlineFinish(match, final, "host");
  } else {
    const attribute = callAttribute(match.hand, match.opponentRemainingIds.map(id => cardsById.get(id)), null, currentChallenge().key);
    match.challenges.push(attribute);
    match.roundIndex = nextRound;
    match.phase = "pick";
    match.selectedId = null;
    match.hostPickId = null;
    match.guestPickId = null;
    currentConnection?.send({ type: "round", round: nextRound, attribute });
    renderMatch();
  }
}

function finishOnlineGuest(message) {
  if (!currentMatch || currentMatch.role !== "guest") return;
  applyOnlineFinish(currentMatch, message, "guest");
}

function applyOnlineFinish(match, message, role) {
  if (match.phase !== "reveal" || match.roundIndex !== MATCH_ROUNDS - 1) return;
  match.phase = "done";
  match.wins = role === "host" ? message.hostWins : message.guestWins;
  match.opponentWins = role === "host" ? message.guestWins : message.hostWins;
  match.losses = match.opponentWins;
  match.result = match.wins > match.opponentWins ? "win" : match.wins < match.opponentWins ? "loss" : "draw";
  rememberRival(match);
  match.reward = match.format==="friendly" ? 0 : match.result==="win" ? 350 : match.result==="draw" ? 250 : 150;
  profile.games++;
  if (match.result === "win") profile.wins++;
  else if (match.result === "loss") profile.losses++;
  else profile.draws++;
  if (match.format==="ranked" && match.result === "win") {
    match.trophyGain = currentRank().gain;
    profile.trophies += match.trophyGain;
    awardChest(false);
  }
  profile.coins += match.reward;
  saveProfile();
  renderMatch();
}

function chooseBlindCard(cardId) {
  const match = currentMatch;
  const id = String(cardId || "");
  if (!match || match.mode !== "online" || match.format!=="ranked" || match.result !== "win" || match.stealResolved || match.stealPending || !match.opponentDeckIds.includes(id)) return;
  if (match.role === "host") {
    profile.owned[id] = (profile.owned[id] || 0) + 1;
    match.stealResolved = true;
    match.stolenCard = cardsById.get(id);
    saveProfile();
    currentConnection?.send({ type: "steal", cardId: id });
    renderMatch();
    showToast(`${match.stolenCard.name.toUpperCase()} ADDED TO YOUR CLUB.`);
  } else {
    match.stealPending = true;
    currentConnection?.send({ type: "claim", cardId: id });
    renderMatch();
  }
}

function handleDisconnect() {
  if(currentMatch?.mode==="online" && currentMatch.phase==="done"){currentMatch.disconnected=true;renderMatch();return;}
  if (currentMatch?.mode === "online" && currentMatch.phase !== "done") {
    showToast("OPPONENT DISCONNECTED. THIS MATCH HAS ENDED.");
    currentMatch = null;
    tidyPeer();
    showArenaSetup();
  }
}

function exitMatch() {
  if (currentMatch?.mode === "online") currentConnection?.send({ type: "leave" });
  tidyPeer();
  showArenaSetup();
}

function bindEvents() {
  showRivals();
  document.addEventListener("click",featureClick);
  window.addEventListener("hashchange", () => {
    const route = location.hash.slice(1);
    if (route !== currentRoute) { closeModal(); setRoute(route); }
  });
  $("#sale-search").addEventListener("input",renderSaleList);
  soundOn = localStorage.getItem("boundary-sound") !== "off";
  refreshSound();
  $("#event-list").innerHTML = ARENA_EVENTS.map(event => `<button class="event-entry" data-event="${event.id}" style="--event-color:${event.color}"><strong>${event.name}</strong><span>${event.description}</span><b>Play AI event ↗</b></button>`).join("");
  document.addEventListener("click", () => {
    const Engine = window.AudioContext || window.webkitAudioContext;
    if (Engine && soundOn) {
      audioEngine ||= new Engine();
      if (audioEngine.state === "suspended") audioEngine.resume().catch(() => {});
    }
  }, true);
  document.addEventListener("click", (event) => {
    if (event.target.closest("#sound-toggle")) {
      soundOn = !soundOn;
      localStorage.setItem("boundary-sound", soundOn ? "on" : "off");
      refreshSound();
      return;
    }
    const eventEntry = event.target.closest("[data-event]");
    if (eventEntry) { soundCue("start"); startSolo(eventEntry.dataset.event); return; }
    if (event.target.closest("[data-wallet]")) { openWallet(); return; }
    const panel = event.target.closest("[data-market-panel]");
    if (panel) { showMarketPanel(panel.dataset.marketPanel); return; }
    const topUp = event.target.closest("[data-bc-offer]");
    if (topUp) {
      const offer = BC_OFFERS[Number(topUp.dataset.bcOffer)];
      if (!offer) return;
      const amount = offer.base + offer.bonus;
      profile.coins += amount;
      saveProfile();
      marketReceipt("+" + fmt(amount) + " demo BC added to your club");
      return;
    }
    const chestButton = event.target.closest("[data-open-chest]");
    if (chestButton) { claimChest(chestButton.dataset.openChest); return; }
    const routeButton = event.target.closest("[data-route]");
    if (routeButton) {
      setRoute(routeButton.dataset.route);
      return;
    }
    if (event.target.closest("[data-action=credits]")) { openCredits(); return; }
    if (event.target.closest("[data-close-modal]")) { closeModal(); return; }
    if (event.target.matches("[data-modal-backdrop]")) { closeModal(); return; }
    const card = event.target.closest("[data-card-id]");
    if (card) { openCardDetail(card.dataset.cardId); return; }
    const handCard = event.target.closest("[data-hand-card]");
    if (handCard && currentMatch?.phase === "pick") {
      soundCue("pick");
      currentMatch.selectedId = handCard.dataset.handCard;
      renderMatch();
      return;
    }
    const sell = event.target.closest("[data-sell-id]");
    if (sell) {
      const player = cardsById.get(sell.dataset.sellId);
      if (player && !saleLock(player)) openModal("Sell " + player.name + "?", "TRANSFER DESK", `<p>Sell one copy for <b>${fmt(salePrice(player))} BC</b>. You’ll have ${profile.owned[player.id]-1} left.</p><button class="button button-primary" data-confirm-sale="${player.id}">Confirm sale</button>`);
      return;
    }
    const confirmSale = event.target.closest("[data-confirm-sale]");
    if (confirmSale) { sellPlayer(confirmSale.dataset.confirmSale); return; }
    if (event.target.closest("#profile-open")) { openProfileEditor(); return; }
    if (event.target.closest("#save-profile-name")) {
      const name = $("#captain-name-input").value.trim().replace(/\s+/g, " ").slice(0, 14);
      if (!name) { showToast("CAPTAIN NAME CAN’T BE EMPTY."); return; }
      profile.name = name.toUpperCase(); saveProfile(); closeModal();
      if (currentMatch && currentMatch.mode === "solo") currentMatch.playerName = profile.name;
      showToast("CAPTAIN PROFILE UPDATED.");
      return;
    }
    if (event.target.closest("#start-solo")) { startSolo(); return; }
    if (event.target.closest("#friendly-match,#show-online,#retry-search")) {
      if (!event.target.closest("#retry-search")) queueFormat=event.target.closest("#friendly-match")?"friendly":"ranked";
      findMatch(); return;
    }
    if (event.target.closest("#edit-deck")) { openDeckEditor(); return; }
    if (event.target.closest("#deck-editor-save")) { saveDeckDraft(); return; }
    if (event.target.closest("#lobby-close")) { tidyPeer(); showArenaSetup(); return; }
    if (event.target.closest("#confirm-pick")) {
      if (currentMatch?.mode === "online") submitOnlinePick(); else playSoloCard();
      return;
    }
    if (event.target.closest("#continue-match")) {
      if (currentMatch?.mode === "online") advanceOnlineMatch(); else advanceSoloMatch();
      return;
    }
    if (event.target.closest("#rematch")) {
      const eventId = ARENA_EVENTS.find(item => item.name === currentMatch?.eventName)?.id;
      const wasOnline = currentMatch?.mode === "online";
      tidyPeer(); currentMatch = null;
      if (wasOnline) findMatch(); else startSolo(eventId);
      return;
    }
    if (event.target.closest("#leave-match") || event.target.closest("#exit-match")) { exitMatch(); return; }
    if (event.target.closest("[data-buy-pack]")) { buyPack(event.target.closest("[data-buy-pack]").dataset.buyPack); return; }
    if (event.target.closest("[data-blind-card]")) { chooseBlindCard(event.target.closest("[data-blind-card]").dataset.blindCard); return; }
    if (event.target.closest("#clear-filters")) {
      $("#card-search").value = ""; $("#team-filter").value = "all"; $("#rarity-filter").value = "all"; $("#owned-filter").checked = false; renderCollection(); return;
    }
  });
  $("#card-search").addEventListener("input", renderCollection);
  document.addEventListener("change", (event) => {
    const input = event.target.closest("[data-deck-select]");
    if (!input) return;
    const cardId = input.value;
    if (input.checked) {
      if (deckDraft.length >= DECK_SIZE) { input.checked = false; showToast("YOUR DECK HOLDS EIGHT UNIQUE CARDS."); }
      else if (!deckDraft.includes(cardId)) deckDraft.push(cardId);
    } else deckDraft = deckDraft.filter((id) => id !== cardId);
    updateDeckDraftUI();
  });
  $("#team-filter").addEventListener("change", renderCollection);
  $("#rarity-filter").addEventListener("change", renderCollection);
  $("#owned-filter").addEventListener("change", renderCollection);
  $("#mobile-menu").addEventListener("click", () => $(".main-nav").classList.toggle("open"));
  window.addEventListener("beforeunload", () => { if (currentConnection?.open) currentConnection.send({ type: "leave" }); });
}

async function startApp() {
  try {
    cards = window.boundaryCards;
    if (!Array.isArray(cards) || !cards.length) throw new Error("The card catalogue is missing.");
    photoCredits = cards.map(card => ({ name: card.name, source: card.photoSource }));
    cardsById = new Map(cards.map((card) => [card.id, card]));
    profile = readProfile();
    clubFeaturesInit();
    profile.chests ??= [];
    profile.trophies = Math.max(0, Number(profile.trophies) || 0);
    saveProfile();
    populateTeamFilter();
    updateHeader();
    renderHomeStats();
    renderMarket();
    bindEvents();
    window.setInterval(updateChestTimers, 1000);
    const initialRoute = window.location.hash.slice(1);
    if (["home", "arena", "collection", "market"].includes(initialRoute)) setRoute(initialRoute);
    else setRoute("home");
  } catch (error) {
    document.querySelector("#app").innerHTML = `<div class="load-error"><h1>THE ARCHIVE IS OFF THE AIR.</h1><p>${escapeHTML(error.message)} Keep index.html and the data folder together.</p></div>`;
  }
}

