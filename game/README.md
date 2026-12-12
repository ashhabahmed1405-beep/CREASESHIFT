# Crease Shift

A static IPL collectible card game built from the 809 player cards in the 2008–2026 archive.

## Play locally

From this folder, run:

```sh
python3 -m http.server 8177
```

Then open `http://localhost:8177`. The first visit grants eight starter cards and 1,500 Boundary Coins. Your deck, collection, and match record are saved in that browser's local storage.

## Build a eight-card deck

Open **Arena → Edit Deck** and select eight unique cards you own. The same deck is used for house and friend matches. After five rounds, the overall match winner may pick one of eight face-down cards from the rival's deck. The picked card transfers to the winner's collection and one copy is removed from the loser. Draws do not transfer a card.

Each round gets a hand-weighted attribute (repeats allowed) from runs, strike rate, sixes, wickets, economy, highest score, or best bowling. Higher wins except for economy, where lower wins. In a live duel both players lock a card from the same attribute before the host reveals the result.

## Market packs

Every pack opens exactly three distinct cards. Packs above Common guarantee exactly one card from their named tier; the other two are drawn only from lower tiers. A Rare pack contains one Rare plus two Mid-Rare or Common cards. The Common pack has three Common cards. Prices are 200 BC (Common), 350 BC (Mid-Rare), 500 BC (Rare), 900 BC (Epic), 1,500 BC (Legend), and 2,400 BC (Icon). Sell players at the transfer desk for one tenth of their displayed value while retaining eight unique players. Boundary Coins are virtual and have no real-world value.

## Online matchmaking

Choose **Arena → Find Match**. Two captains searching at the same time connect automatically through PeerJS signalling. The waiting seat becomes available for the next pair as soon as a duel starts. Both devices need internet access and a network that permits WebRTC. Collections are saved in each browser.

## Cards and images

The catalogue covers 809 players recorded in 1,243 Cricsheet IPL scorecards across 2008–2026. Totals exclude Super Overs. Cards with no local portrait use player initials. Run `python3 build_game_data.py` from this directory to regenerate the catalogue and career CSV.
