package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func testBrawlRoom(now int64) *brawlRoom {
	g := &brawlRoom{ID: 1, Phase: "running", StartAt: now, EndAt: now + 120000}
	for i := 0; i < 2; i++ {
		p := &brawlFighter{ID: int64(i + 1), Slot: i, Connected: true, Lives: 3}
		p.spawn(now - 2000)
		g.Players = append(g.Players, p)
	}
	return g
}

func TestBrawlMovementAndInputExpiry(t *testing.T) {
	now := int64(10000)
	g := testBrawlRoom(now)
	p := g.Players[0]
	start := p.X
	p.input, p.inputAt = brawlInput{Right: true}, now
	for i := 0; i < 6; i++ {
		g.tick(now + int64(i)*33)
	}
	if p.X <= start+35 || !p.Grounded {
		t.Fatal("right movement should traverse the ground", p.X, p.Y)
	}
	p.input, p.inputAt, p.jumpQueued = brawlInput{Jump: true}, now+200, true
	for i := 0; i < 8; i++ {
		g.tick(now + 200 + int64(i)*33)
	}
	if p.Y >= 250 || p.Grounded {
		t.Fatal("jump must leave the floor and rise", p.Y)
	}
	for i := 0; i < 40; i++ {
		g.tick(now + 500 + int64(i)*33)
	}
	if !p.Grounded || p.Y != 235 {
		t.Fatal("descending player lands on the one-way platform", p.Y)
	}
	// Even a tap between two ticks must cross the supporting ledge.
	p.buttons(brawlInput{Crouch: true}, now+2000)
	p.buttons(brawlInput{}, now+2000)
	g.tick(now + 2000)
	if p.Grounded || p.Crouching || p.Y <= 235 {
		t.Fatal("tap down must drop through the raised platform", p.Y)
	}
	for i := 1; i <= 20; i++ {
		g.tick(now + 2000 + int64(i)*33)
	}
	if !p.Grounded || p.Y != brawlFloor {
		t.Fatal("dropping cannot pass through the arena floor", p.Y)
	}
	p.buttons(brawlInput{Crouch: true, Right: true}, now+2700)
	start = p.X
	g.tick(now + 2700)
	if !p.Crouching || p.X-start >= 4 || p.Y != brawlFloor {
		t.Fatal("crouch must lower stance and slow movement")
	}
	g.tick(now + 3200)
	stop := p.X
	g.tick(now + 3233)
	if p.Crouching || p.X != stop {
		t.Fatal("stale input must not leave movement or crouch stuck")
	}
	p.X, p.inputAt, p.input = 939, now+3300, brawlInput{Right: true}
	g.tick(now + 3300)
	if p.X > 940 {
		t.Fatal("arena walls contain the player")
	}
}

func TestBrawlHitsRespawnAndVictory(t *testing.T) {
	now := int64(10000)
	g := testBrawlRoom(now)
	a, b := g.Players[0], g.Players[1]
	a.X, b.X, a.Facing = 450, 500, 1
	a.buttons(brawlInput{Attack: true}, now)
	a.buttons(brawlInput{}, now)
	g.tick(now)
	if b.HP != 80 || b.VX <= 0 || b.HitUntil <= now {
		t.Fatal("one punch applies damage, knockback and hit reaction", b)
	}
	a.buttons(brawlInput{Attack: true}, now+33)
	g.tick(now + 33)
	if b.HP != 80 {
		t.Fatal("holding attack cannot bypass its cooldown")
	}
	a.X, b.X, b.Y, b.VY, b.Grounded = 450, 500, brawlFloor, 0, true
	a.inputAt, b.inputAt, b.input = now+400, now+400, brawlInput{Crouch: true}
	g.tick(now + 400)
	if b.HP != 70 {
		t.Fatal("crouch halves punch damage", b.HP)
	}
	// A lethal strike consumes one life; protected respawn is not another hit.
	a.X, b.X, b.Y, b.VY, b.HP = 450, 500, brawlFloor, 0, 20
	b.input = brawlInput{}
	a.inputAt = now + 800
	g.tick(now + 800)
	if b.Lives != 2 || b.RespawnAt == 0 || a.KOs != 1 {
		t.Fatal("knockout must consume exactly one life")
	}
	g.tick(now + 1801)
	if b.HP != 100 || b.Lives != 2 || b.Protected <= now+1801 || b.RespawnAt != 0 || b.Stamina != 3 {
		t.Fatal("respawn restores health with bounded protection")
	}
	a.X, b.X, a.Y, b.Y, b.VY, b.HP, b.Lives, b.Protected = 450, 500, brawlFloor, brawlFloor, 0, 20, 1, 0
	a.input, a.inputAt = brawlInput{Attack: true}, now+3200
	g.tick(now + 3200)
	if g.Phase != "finished" || len(g.Winners) != 1 || g.Winners[0] != a.ID || b.Lives != 0 {
		t.Fatal("final knockout settles the winner", g.view(now))
	}
}

func TestBrawlSimultaneousHitsTimeoutAndDisconnect(t *testing.T) {
	now := int64(10000)
	g := testBrawlRoom(now)
	a, b := g.Players[0], g.Players[1]
	a.X, b.X, a.Facing, b.Facing = 450, 500, 1, -1
	for _, p := range g.Players {
		p.input, p.inputAt = brawlInput{Attack: true}, now
	}
	g.tick(now)
	if a.HP != 80 || b.HP != 80 {
		t.Fatal("simultaneous punches must not favor player order")
	}
	g.EndAt = now + 33
	g.tick(now + 33)
	if g.Phase != "finished" || len(g.Winners) != 2 {
		t.Fatal("equal timeout scores produce a draw")
	}
	g = testBrawlRoom(now)
	b = g.Players[1]
	b.Connected, b.disconnected = false, now
	g.tick(now + 19999)
	if b.Lives == 0 {
		t.Fatal("reconnection grace ended too early")
	}
	g.tick(now + 20001)
	if b.Lives != 0 || g.Phase != "finished" {
		t.Fatal("disconnected player eventually forfeits")
	}
}

func TestBrawlPunchLightPush(t *testing.T) {
	for _, tc := range []struct{ x, victim, facing, away int }{
		{450, 500, 1, 1}, {500, 450, -1, -1}, {500, 495, 1, -1}, {900, 938, 1, 1},
	} {
		const now int64 = 10000
		g := testBrawlRoom(now)
		a, d := g.Players[0], g.Players[1]
		a.X, d.X, a.Facing = float64(tc.x), float64(tc.victim), tc.facing
		a.buttons(brawlInput{Attack: true}, now)
		a.buttons(brawlInput{}, now)
		g.tick(now)
		for i := int64(1); i <= 8; i++ {
			g.tick(now + i*33)
		}
		travel := (d.X - float64(tc.victim)) * float64(tc.away)
		if d.HP != 80 || d.Y != brawlFloor || d.VX != 0 || d.X > 940 || travel <= 0 || travel > 32 || (tc.victim != 938 && travel < 20) {
			t.Fatal("direct punch should push away briefly, respecting the wall", tc, d)
		}
	}
}

func brawlSocketTest(t *testing.T, f *fixture, client *http.Client, id int64) (*websocket.Conn, string) {
	t.Helper()
	req, _ := http.NewRequest("GET", f.server.URL, nil)
	for _, cookie := range client.Jar.Cookies(req.URL) {
		req.AddCookie(cookie)
	}
	conn, _, err := websocket.DefaultDialer.Dial(fmt.Sprintf("ws%s/api/ws/brawl/%d", strings.TrimPrefix(f.server.URL, "http"), id),
		http.Header{"Origin": {f.server.URL}, "Cookie": {req.Header.Get("Cookie")}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	var hello struct {
		ConnectionID string `json:"connection_id"`
	}
	if err = conn.ReadJSON(&hello); err != nil || hello.ConnectionID == "" {
		t.Fatal("missing game handshake", err)
	}
	return conn, hello.ConnectionID
}

func TestBrawlWaitingRoomCanRecoverAbandonedHost(t *testing.T) {
	now := int64(100000)
	g := testBrawlRoom(now)
	g.Phase, g.OwnerID = "lobby", g.Players[0].ID
	g.Players[0].Connected, g.Players[0].disconnected = false, now
	g.freeAbsentSeats(now + 59000)
	if len(g.Players) != 2 || g.OwnerID != 1 {
		t.Fatal("allow lobby reconnect")
	}
	g.freeAbsentSeats(now + 61000)
	if len(g.Players) != 1 || g.OwnerID != 2 {
		t.Fatal("free abandoned seat and transfer host")
	}
}

func brawlAwait(t *testing.T, conn *websocket.Conn, predicate func(brawlView) bool) brawlView {
	t.Helper()
	_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	for {
		var e struct {
			Room brawlView `json:"room"`
		}
		if err := conn.ReadJSON(&e); err != nil {
			t.Fatal("snapshot wait", err)
		}
		if e.Room.ID != 0 && predicate(e.Room) {
			return e.Room
		}
	}
}

func TestBrawlRoomAndSocketLifecycle(t *testing.T) {
	f := testApp(t)
	friend, outsider := f.member(t, "fighter"), f.member(t, "bystander")
	var g brawlView
	f.request(t, f.admin, "POST", "/api/v1/brawl/rooms", map[string]string{"name": "好友擂台"}, 201, &g)
	base := fmt.Sprintf("/api/v1/brawl/rooms/%d", g.ID)
	// Retried creation returns the existing membership, never duplicates a room.
	var again brawlView
	f.request(t, f.admin, "POST", "/api/v1/brawl/rooms", map[string]string{"name": "好友擂台"}, 200, &again)
	if again.ID != g.ID {
		t.Fatal("duplicate creation")
	}
	f.request(t, outsider, "GET", base, nil, 403, nil)
	f.request(t, friend, "POST", base+"/join", map[string]any{}, 200, &g)
	f.request(t, outsider, "POST", base+"/actions", map[string]string{"action": "start"}, 403, nil)
	f.request(t, friend, "POST", base+"/actions", map[string]string{"action": "start"}, 403, nil)
	f.request(t, f.admin, "POST", base+"/actions", map[string]string{"action": "start"}, 409, nil)
	one, controller1 := brawlSocketTest(t, f, f.admin, g.ID)
	two, _ := brawlSocketTest(t, f, friend, g.ID)
	// Drain the second player's stream so this test doesn't simulate a slow client.
	go func() {
		for {
			if _, _, e := two.ReadMessage(); e != nil {
				return
			}
		}
	}()
	for _, c := range []*http.Client{f.admin, friend} {
		f.request(t, c, "POST", base+"/actions", map[string]any{"action": "ready", "ready": true}, 200, nil)
	}
	f.request(t, f.admin, "POST", base+"/actions", map[string]string{"action": "start"}, 200, &g)
	if g.Phase != "countdown" || g.Round != 1 {
		t.Fatal("must start with countdown", g)
	}
	f.request(t, f.admin, "POST", base+"/actions", map[string]string{"action": "start"}, 200, &again)
	if again.StartAt != g.StartAt {
		t.Fatal("repeated start reset the countdown")
	}
	f.request(t, outsider, "POST", base+"/join", map[string]any{}, 409, nil)
	if err := one.WriteJSON(brawlInput{Type: "claim"}); err != nil {
		t.Fatal(err)
	}
	brawlAwait(t, one, func(v brawlView) bool { return v.Phase == "running" && v.Players[0].Controller == controller1 })
	if err := one.WriteJSON(brawlInput{Type: "input", Seq: 10, Right: true}); err != nil {
		t.Fatal(err)
	}
	moving := brawlAwait(t, one, func(v brawlView) bool { return v.Players[0].X > 260 })
	if err := one.WriteJSON(brawlInput{Type: "input", Seq: 9, Left: true}); err != nil {
		t.Fatal(err)
	}
	later := brawlAwait(t, one, func(v brawlView) bool { return v.Seq > moving.Seq+2 })
	if later.Players[0].X < moving.Players[0].X {
		t.Fatal("out-of-order input reversed motion")
	}
	// A second window explicitly claims control; the original input is ignored.
	popup, controller2 := brawlSocketTest(t, f, f.admin, g.ID)
	if err := popup.WriteJSON(brawlInput{Type: "claim"}); err != nil {
		t.Fatal(err)
	}
	claimed := brawlAwait(t, popup, func(v brawlView) bool { return v.Players[0].Controller == controller2 })
	if err := one.WriteJSON(brawlInput{Type: "input", Seq: 11, Left: true}); err != nil {
		t.Fatal(err)
	}
	still := brawlAwait(t, popup, func(v brawlView) bool { return v.Seq > claimed.Seq+4 })
	if math.Abs(still.Players[0].X-claimed.Players[0].X) > .01 {
		t.Fatal("old window still controls fighter")
	}
	// Leave forfeits, transfers host ownership and synchronizes the outcome.
	f.request(t, friend, "POST", base+"/actions", map[string]string{"action": "leave"}, 200, nil)
	brawlAwait(t, popup, func(v brawlView) bool { return v.Phase == "finished" })
	f.request(t, f.admin, "POST", base+"/actions", map[string]string{"action": "rematch"}, 200, &again)
	if again.Phase != "lobby" || len(again.Players) != 1 || again.Players[0].Ready {
		t.Fatal("rematch must return remaining players to unready lobby")
	}
	f.request(t, f.admin, "POST", "/api/auth/logout", map[string]any{}, 200, nil)
	_ = popup.SetReadDeadline(time.Now().Add(2 * time.Second))
	for {
		if _, _, err := popup.ReadMessage(); err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseAbnormalClosure, websocket.CloseNormalClosure) {
				t.Fatal("logout should close socket promptly", err)
			}
			break
		}
	}
}

func TestBrawlFullLobbyOwnershipAndInputSchema(t *testing.T) {
	f := testApp(t)
	friends := []*http.Client{f.member(t, "blue"), f.member(t, "orange"), f.member(t, "purple")}
	var g brawlView
	f.request(t, f.admin, "POST", "/api/v1/brawl/rooms", map[string]string{"name": "四人房间"}, 201, &g)
	base := fmt.Sprintf("/api/v1/brawl/rooms/%d", g.ID)
	for _, friend := range friends {
		f.request(t, friend, "POST", base+"/join", map[string]any{}, 200, &g)
	}
	f.request(t, f.member(t, "extra"), "POST", base+"/join", map[string]any{}, 409, nil)
	if len(g.Players) != 4 {
		t.Fatal("four player capacity")
	}
	f.request(t, f.admin, "POST", base+"/actions", map[string]string{"action": "leave"}, 200, &g)
	if g.OwnerID == 1 || len(g.Players) != 3 {
		t.Fatal("host departure must transfer room ownership")
	}
	conn, _ := brawlSocketTest(t, f, friends[0], g.ID)
	// No protocol field can set position or damage.
	if err := conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"input","seq":1,"x":900,"hp":0}`)); err != nil {
		t.Fatal(err)
	}
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	for {
		_, raw, err := conn.ReadMessage()
		if err != nil {
			break
		}
		var e map[string]json.RawMessage
		if json.Unmarshal(raw, &e) != nil {
			t.Fatal("invalid server JSON")
		}
	}
	f.request(t, friends[0], "GET", base, nil, 200, &g)
	if g.Players[0].X != 720 || g.Players[0].HP != 100 {
		t.Fatal("client state fields changed authoritative fighter")
	}
}
