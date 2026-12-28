package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func socialGame() estateGame {
	g := estateFixtureGame()
	g.Ruleset = "estate-v2"
	g.Deadline = 46000
	g.Properties[1] = estateProperty{Owner: 1, Level: 1}
	g.Properties[3] = estateProperty{Owner: 2, Level: 1}
	return g
}
func TestEstateTradeAtomicAndTimeout(t *testing.T) {
	g := socialGame()
	in := estateRequest{To: 2, GiveTiles: []int{1}, TakeTiles: []int{3}, GiveCash: 100, TakeCash: 20}
	if err := g.offerTrade(2, in, 1000); err == nil {
		t.Fatal("wrong turn accepted")
	}
	if err := g.offerTrade(1, in, 1000); err != nil {
		t.Fatal(err)
	}
	if g.Deadline != 21000 || g.Phase != "trade_decision" {
		t.Fatal("trade timer")
	}
	if err := g.action(1, "roll", 0, 2000); err == nil {
		t.Fatal("roll allowed while locked")
	}
	if err := g.respondTrade(1, "trade_accept", 2000); err == nil {
		t.Fatal("self accepted")
	}
	if err := g.respondTrade(2, "trade_accept", 2000); err != nil {
		t.Fatal(err)
	}
	if g.Players[0].Cash != 1920 || g.Players[1].Cash != 2080 || g.Properties[1].Owner != 2 || g.Properties[3].Owner != 1 || g.Deadline != 46000 {
		t.Fatal("trade accounting/resume")
	}
	if err := g.offerTrade(1, in, 2000); err == nil {
		t.Fatal("second trade")
	}
	g = socialGame()
	g.Deadline = 5000
	if err := g.offerTrade(1, in, 4000); err != nil {
		t.Fatal(err)
	}
	g.expire(5000)
	if g.Trade != nil || g.Phase != "management" || g.Deadline != 5000 || g.Players[0].Cash != 2000 {
		t.Fatal("timeout altered funds/deadline")
	}
	g.expire(5001)
	if g.Phase == "management" {
		t.Fatal("original timeout not respected")
	}
}
func TestEstateTradeValidation(t *testing.T) {
	for _, in := range []estateRequest{
		{To: 2, GiveCash: -1}, {To: 2, GiveCash: 2001}, {To: 1, GiveCash: 1},
		{To: 2, GiveTiles: []int{1, 1}}, {To: 2, GiveTiles: []int{3}}, {To: 2, TakeTiles: []int{1}}, {To: 2},
	} {
		g := socialGame()
		if g.offerTrade(1, in, 1000) == nil {
			t.Fatalf("invalid offer accepted %+v", in)
		}
	}
	for _, pr := range []estateProperty{{Owner: 1, Level: 2}, {Owner: 1, Level: 1, Mortgaged: true}} {
		g := socialGame()
		g.Properties[1] = pr
		if g.offerTrade(1, estateRequest{To: 2, GiveTiles: []int{1}}, 1000) == nil {
			t.Fatal("locked property traded")
		}
	}
	g := socialGame()
	g.offerTrade(1, estateRequest{To: 2, TakeCash: 100}, 1000)
	g.Players[1].Cash = 0
	if g.respondTrade(2, "trade_accept", 2000) == nil || g.Players[0].Cash != 2000 {
		t.Fatal("accept failed to recheck funds")
	}
}
func TestEstateAuctionAndLegacy(t *testing.T) {
	g := socialGame()
	g.Players[0].Position = 7
	g.Phase = "purchase_decision"
	if err := g.action(1, "decline", 0, 1000); err != nil {
		t.Fatal(err)
	}
	if g.Phase != "auction" || g.Deadline != 21000 {
		t.Fatal("auction missing")
	}
	if g.bid(99, 10, 1000) == nil || g.bid(2, 2001, 1000) == nil || g.bid(2, 9, 1000) == nil {
		t.Fatal("invalid bid")
	}
	if err := g.bid(2, 20, 2000); err != nil {
		t.Fatal(err)
	}
	if g.Players[1].Cash != 2000 || g.Properties[7].Owner != 0 {
		t.Fatal("bid settled early")
	}
	if g.bid(1, 29, 3000) == nil {
		t.Fatal("small increment")
	}
	if err := g.bid(1, 30, 3000); err != nil {
		t.Fatal(err)
	}
	g.expire(21000)
	if g.Properties[7].Owner != 1 || g.Players[0].Cash != 1970 || g.Players[1].Cash != 2000 || g.Auction != nil {
		t.Fatal("auction settlement")
	}
	if g.expire(21000) {
		t.Fatal("auction double settled")
	}
	g = socialGame()
	g.Ruleset = "estate-v1"
	g.Phase = "purchase_decision"
	g.Players[0].Position = 7
	g.action(1, "decline", 0, 1000)
	if g.Phase != "end_turn" {
		t.Fatal("legacy rules changed")
	}
}
func TestEstateSixPlayersComplete(t *testing.T) {
	g := socialGame()
	g.Properties = make([]estateProperty, 24)
	for i := 3; i <= 6; i++ {
		g.Players = append(g.Players, estatePlayer{ID: int64(i), Token: i - 1, Name: fmt.Sprint(i), Cash: 2000})
	}
	for i := range g.Players {
		g.Players[i].Ready = true
	}
	g.Phase = "lobby"
	if err := g.start(1000); err != nil {
		t.Fatal(err)
	}
	now := int64(1000)
	for step := 0; g.Phase != "finished" && step < 1500; step++ {
		now += 65000
		if !g.expire(now) {
			t.Fatal("stalled")
		}
	}
	if g.Phase != "finished" || g.Round != 12 {
		t.Fatalf("did not finish %s %d", g.Phase, g.Round)
	}
	for _, p := range g.Players {
		if !p.Bankrupt && p.Turns != 12 {
			t.Fatal("turn count")
		}
	}
}
func TestEstateSpectatorReplayAndRecords(t *testing.T) {
	f := testApp(t)
	member := f.member(t, "bob")
	watcher := f.member(t, "watcher")
	var v estateTestView
	f.request(t, f.admin, "POST", "/api/v1/estate/rooms", map[string]any{"client_id": randomToken(18), "title": "观战测试", "capacity": 6, "allow_spectators": true}, 200, &v)
	id := v.Game.ID
	room := fmt.Sprintf("/api/v1/estate/rooms/%d", id)
	match := fmt.Sprintf("/api/v1/estate/matches/%d", id)
	f.request(t, watcher, "GET", match, nil, 403, nil)
	f.request(t, watcher, "POST", room+"/watch", map[string]any{"client_id": randomToken(18), "version": v.Game.Version}, 200, &v)
	f.request(t, watcher, "GET", match, nil, 200, nil)
	f.request(t, watcher, "GET", fmt.Sprintf("/api/conversations/%d/messages", v.Game.ConversationID), nil, 403, nil)
	f.request(t, watcher, "POST", match+"/actions", map[string]any{"client_id": randomToken(18), "version": v.Game.Version, "action": "roll"}, 403, nil)
	var frames []struct {
		Version int64 `json:"version"`
	}
	f.request(t, watcher, "GET", match+"/replay", nil, 200, &frames)
	if len(frames) != 1 {
		t.Fatalf("presence inserted frame %+v", frames)
	}
	var snap map[string]any
	f.request(t, watcher, "GET", fmt.Sprintf("%s/replay?version=%d", match, frames[0].Version), nil, 200, &snap)
	if _, ok := snap["game"].(map[string]any)["deck"]; ok {
		t.Fatal("deck leaked in replay")
	}
	f.request(t, member, "POST", room+"/join", map[string]any{"client_id": randomToken(18), "version": v.Game.Version}, 200, &v)
	// Persist a finished result through the normal save function.
	tx, _ := f.app.store.Begin()
	g, _ := loadEstate(tx, id)
	g.finish(time.Now().UnixMilli())
	g.Version++
	if err := saveEstate(tx, &g); err != nil {
		t.Fatal(err)
	}
	tx.Commit()
	var records struct {
		Played int `json:"played"`
		Wins   int `json:"wins"`
	}
	f.request(t, f.admin, "GET", "/api/v1/estate/records", nil, 200, &records)
	if records.Played != 1 || records.Wins != 1 {
		t.Fatal("record summary")
	}
	f.request(t, watcher, "GET", "/api/v1/estate/records", nil, 200, &records)
	if records.Played != 0 {
		t.Fatal("watcher became contestant")
	}
	f.request(t, watcher, "POST", room+"/unwatch", map[string]any{"client_id": randomToken(18), "version": g.Version}, 200, &v)
	f.request(t, watcher, "GET", match+"/replay", nil, 403, nil)
	closed := createEstateTest(t, f)
	f.request(t, watcher, "POST", fmt.Sprintf("/api/v1/estate/rooms/%d/watch", closed.Game.ID), map[string]any{"client_id": randomToken(18), "version": closed.Game.Version}, 403, nil)
}

func TestEstateSocialUIFixture(t *testing.T) {
	dir := os.Getenv("LINCHAT_ESTATE_SOCIAL_DATA")
	if dir == "" {
		t.Skip("isolated UI seed only")
	}
	dir, err := filepath.Abs(dir)
	if err != nil {
		t.Fatal(err)
	}
	root, _ := filepath.Abs(filepath.Join("dist", "verification"))
	if filepath.Dir(dir) != root || !strings.HasPrefix(filepath.Base(dir), "campaign-demo-") {
		t.Fatal("not isolated fixture")
	}
	db, err := openStore(filepath.Join(dir, "linchat.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var userName string
	db.QueryRow("SELECT username FROM users WHERE id=1").Scan(&userName)
	if userName != "demo_owner" {
		t.Fatal("not test data")
	}
	tx, _ := db.Begin()
	defer tx.Rollback()
	var id int64
	tx.QueryRow("SELECT MAX(id) FROM estate_games").Scan(&id)
	g, err := loadEstate(tx, id)
	if err != nil {
		t.Fatal(err)
	}
	if len(g.Players) != 6 {
		t.Fatal("seed requires six players")
	}
	for i := range g.Players {
		g.Players[i].Ready = true
		g.Players[i].Position = 1
	}
	g.Current = 0
	g.Round = 1
	g.Phase = "management"
	g.Deadline = time.Now().Add(45 * time.Second).UnixMilli()
	g.Deck = []int{0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11}
	g.Properties[1] = estateProperty{Owner: g.Players[0].ID, Level: 1}
	g.Properties[3] = estateProperty{Owner: g.Players[1].ID, Level: 1}
	if os.Getenv("LINCHAT_ESTATE_SOCIAL_STAGE") == "auction" {
		g.Players[g.Current].Position = 7
		g.Phase = "purchase_decision"
		g.Trade = nil
		g.Auction = nil
	}
	if os.Getenv("LINCHAT_ESTATE_SOCIAL_STAGE") == "finished" {
		g.Round = 12
		g.finish(time.Now().UnixMilli())
	}
	g.Version++
	g.log(time.Now().UnixMilli(), "隔离社交验收：开始交易场景。")
	if err = saveEstate(tx, &g); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
}

func TestEstateSocialHTTPReceiptsAndRestart(t *testing.T) {
	f := testApp(t)
	member := f.member(t, "bob")
	v := createEstateTest(t, f)
	room := fmt.Sprintf("/api/v1/estate/rooms/%d", v.Game.ID)
	match := fmt.Sprintf("/api/v1/estate/matches/%d", v.Game.ID)
	f.request(t, member, "POST", room+"/join", map[string]any{"client_id": randomToken(18), "version": v.Game.Version}, 200, &v)
	tx, _ := f.app.store.Begin()
	g, _ := loadEstate(tx, v.Game.ID)
	g.Current = 0
	g.Round = 1
	g.Phase = "management"
	g.Deadline = time.Now().Add(time.Minute).UnixMilli()
	g.Properties[1] = estateProperty{Owner: 1, Level: 1}
	g.Properties[3] = estateProperty{Owner: 2, Level: 1}
	g.Version++
	saveEstate(tx, &g)
	tx.Commit()
	offer := map[string]any{"client_id": randomToken(18), "version": g.Version, "action": "trade_offer", "to": 2, "give_tiles": []int{1}, "take_tiles": []int{3}, "give_cash": 100}
	f.request(t, f.admin, "POST", match+"/actions", offer, 200, &v)
	accept := map[string]any{"client_id": randomToken(18), "version": v.Game.Version, "action": "trade_accept"}
	f.request(t, member, "POST", match+"/actions", accept, 200, &v)
	first := v.Game
	f.request(t, member, "POST", match+"/actions", accept, 200, &v)
	if v.Game.Version != first.Version || v.Game.Players[0].Cash != 1900 || v.Game.Players[1].Cash != 2100 {
		t.Fatal("trade replay charged twice")
	}
	accept["action"] = "trade_decline"
	f.request(t, member, "POST", match+"/actions", accept, 409, nil)
	tx, _ = f.app.store.Begin()
	g, _ = loadEstate(tx, g.ID)
	g.Players[0].Position = 7
	g.startAuction(time.Now().UnixMilli())
	g.Version++
	saveEstate(tx, &g)
	tx.Commit()
	bid := map[string]any{"client_id": randomToken(18), "version": g.Version, "action": "bid", "amount": 110}
	f.request(t, member, "POST", match+"/actions", bid, 200, &v)
	f.request(t, member, "POST", match+"/actions", bid, 200, &v)
	if v.Game.Auction.Bid != 110 || v.Game.Players[1].Cash != 2100 {
		t.Fatal("bid deducted early")
	}
	// Reopen the persisted game and execute the same expiration twice.
	f.app.closeGames()
	f.app.store.Close()
	var err error
	f.app.store, err = openStore(filepath.Join(f.app.cfg.DataDir, "linchat.db"))
	if err != nil {
		t.Fatal(err)
	}
	now := v.Game.Deadline + 1
	if err = f.app.expireEstate(g.ID, now); err != nil {
		t.Fatal(err)
	}
	if err = f.app.expireEstate(g.ID, now); err != nil {
		t.Fatal(err)
	}
	f.request(t, member, "GET", match, nil, 200, &v)
	if v.Game.Players[1].Cash != 1990 || v.Game.Properties[7].Owner != 2 || v.Game.Version != first.Version+3 {
		t.Fatalf("restart settlement %+v", v.Game)
	}
}
