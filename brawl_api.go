package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gorilla/websocket"
)

type brawlPeer struct {
	*peer
	id      string
	lastSeq uint64
}

func (g *brawlRoom) broadcast(now int64) {
	data, _ := json.Marshal(map[string]any{"type": "brawl.state", "room": g.view(now)})
	for p := range g.peers {
		select {
		case p.send <- data:
		case <-p.done:
		default:
			p.close() // reconnect to a fresh snapshot rather than replay stale frames
		}
	}
}

func (a *app) registerBrawl(m *http.ServeMux) {
	m.Handle("GET /api/v1/brawl/rooms", a.auth(a.brawlList))
	m.Handle("POST /api/v1/brawl/rooms", a.auth(a.brawlCreate))
	m.Handle("GET /api/v1/brawl/rooms/{id}", a.auth(a.brawlRead))
	m.Handle("POST /api/v1/brawl/rooms/{id}/join", a.auth(a.brawlJoin))
	m.Handle("POST /api/v1/brawl/rooms/{id}/actions", a.auth(a.brawlAction))
	// The shipped reverse proxy forwards WebSocket upgrades under /api/ws.
	m.Handle("GET /api/ws/brawl/{id}", a.auth(a.brawlSocket))
}

func (s *brawlService) membership(uid int64) *brawlRoom {
	for _, g := range s.rooms {
		if p := g.player(uid); p != nil && !p.Left {
			return g
		}
	}
	return nil
}

func (a *app) brawlList(w http.ResponseWriter, r *http.Request, u user) {
	a.brawls.Lock()
	type summary struct {
		ID      int64  `json:"id"`
		Name    string `json:"name"`
		Phase   string `json:"phase"`
		Count   int    `json:"count"`
		Joined  bool   `json:"joined"`
		OwnerID int64  `json:"owner_id"`
	}
	list := []summary{}
	for _, g := range a.brawls.rooms {
		count := 0
		for _, p := range g.Players {
			if !p.Left {
				count++
			}
		}
		p := g.player(u.ID)
		list = append(list, summary{g.ID, g.Name, g.Phase, count, p != nil && !p.Left, g.OwnerID})
	}
	a.brawls.Unlock()
	sort.Slice(list, func(i, j int) bool { return list[i].ID > list[j].ID })
	writeJSON(w, 200, list)
}

func (a *app) brawlCreate(w http.ResponseWriter, r *http.Request, u user) {
	var in struct {
		Name string `json:"name"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	if utf8.RuneCountInString(in.Name) < 1 || utf8.RuneCountInString(in.Name) > 40 {
		fail(w, 400, "房间名称需为 1–40 个字符")
		return
	}
	a.brawls.Lock()
	defer a.brawls.Unlock()
	now := time.Now().UnixMilli()
	if g := a.brawls.membership(u.ID); g != nil {
		writeJSON(w, 200, g.view(now))
		return
	}
	if len(a.brawls.rooms) >= 64 {
		fail(w, 429, "当前房间较多，请先加入已有房间")
		return
	}
	a.brawls.nextID++
	g := &brawlRoom{ID: a.brawls.nextID, Name: in.Name, OwnerID: u.ID, Phase: "lobby", touchedAt: now, peers: make(map[*brawlPeer]bool)}
	p := &brawlFighter{ID: u.ID, Name: u.Nickname, Slot: 0, Lives: 3, disconnected: now}
	p.spawn(now)
	g.Players = []*brawlFighter{p}
	a.brawls.rooms[g.ID] = g
	writeJSON(w, 201, g.view(now))
}

// All callers hold the service lock. Room reads and sockets require membership.
func (a *app) brawlRoom(w http.ResponseWriter, r *http.Request, uid int64) *brawlRoom {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	g := a.brawls.rooms[id]
	if g == nil {
		fail(w, 404, "房间已结束或服务已重启，请返回房间列表")
		return nil
	}
	if uid != 0 {
		if p := g.player(uid); p == nil || p.Left {
			fail(w, 403, "请先加入这个房间")
			return nil
		}
	}
	return g
}

func (a *app) brawlRead(w http.ResponseWriter, r *http.Request, u user) {
	a.brawls.Lock()
	g := a.brawlRoom(w, r, u.ID)
	if g == nil {
		a.brawls.Unlock()
		return
	}
	view := g.view(time.Now().UnixMilli())
	a.brawls.Unlock()
	writeJSON(w, 200, view)
}

func (a *app) brawlJoin(w http.ResponseWriter, r *http.Request, u user) {
	a.brawls.Lock()
	defer a.brawls.Unlock()
	g := a.brawlRoom(w, r, 0)
	if g == nil {
		return
	}
	now := time.Now().UnixMilli()
	if existing := a.brawls.membership(u.ID); existing != nil {
		if existing.ID == g.ID {
			writeJSON(w, 200, g.view(now))
		} else {
			fail(w, 409, "请先离开当前大乱斗房间")
		}
		return
	}
	if g.Phase != "lobby" || len(g.Players) >= 4 {
		fail(w, 409, "房间已开战或已满，请选择其他房间")
		return
	}
	slot := 0
	for ; slot < 4; slot++ {
		used := false
		for _, p := range g.Players {
			used = used || p.Slot == slot
		}
		if !used {
			break
		}
	}
	p := &brawlFighter{ID: u.ID, Name: u.Nickname, Slot: slot, Lives: 3, disconnected: now}
	p.spawn(now)
	g.Players = append(g.Players, p)
	g.touchedAt = now
	g.broadcast(now)
	writeJSON(w, 200, g.view(now))
}

func (a *app) brawlAction(w http.ResponseWriter, r *http.Request, u user) {
	var in struct {
		Action string `json:"action"`
		Ready  bool   `json:"ready"`
	}
	if !decode(w, r, &in) {
		return
	}
	a.brawls.Lock()
	defer a.brawls.Unlock()
	g := a.brawlRoom(w, r, u.ID)
	if g == nil {
		return
	}
	now := time.Now().UnixMilli()
	p := g.player(u.ID)
	switch in.Action {
	case "ready":
		if g.Phase != "lobby" {
			fail(w, 409, "本局已经开始")
			return
		}
		p.Ready = in.Ready
	case "start":
		if g.OwnerID != u.ID {
			fail(w, 403, "由房主开始对局")
			return
		}
		if g.Phase == "lobby" {
			if len(g.Players) < 2 {
				fail(w, 409, "至少需要两位玩家")
				return
			}
			for _, player := range g.Players {
				if !player.Ready || !player.Connected {
					fail(w, 409, "等待所有玩家上线并准备")
					return
				}
			}
			g.start(now)
		}
	case "rematch":
		if g.OwnerID != u.ID {
			fail(w, 403, "由房主开启下一局")
			return
		}
		if g.Phase != "finished" && g.Phase != "lobby" {
			fail(w, 409, "请等待本局结束")
			return
		}
		if g.Phase == "finished" {
			remaining := []*brawlFighter{}
			for _, player := range g.Players {
				if !player.Left {
					player.Ready, player.Lives, player.KOs = false, 3, 0
					player.spawn(now)
					remaining = append(remaining, player)
				}
			}
			g.Players, g.Phase, g.Winners = remaining, "lobby", nil
			g.Impacts = nil
		}
	case "leave":
		p.Left, p.Lives, p.HP, p.Connected, p.Controller = true, 0, 0, false, ""
		p.neutral()
		p.resetGuard(0)
		for c := range g.peers {
			if c.userID == u.ID {
				c.close()
			}
		}
		if g.Phase == "lobby" {
			remaining := []*brawlFighter{}
			for _, player := range g.Players {
				if !player.Left {
					remaining = append(remaining, player)
				}
			}
			g.Players = remaining
		}
		if g.OwnerID == u.ID {
			g.OwnerID = 0
			for _, player := range g.Players {
				if !player.Left {
					g.OwnerID = player.ID
					break
				}
			}
		}
		if g.OwnerID == 0 {
			delete(a.brawls.rooms, g.ID)
		} else if g.Phase == "running" || g.Phase == "countdown" {
			live := 0
			for _, player := range g.Players {
				if !player.Left && player.Lives > 0 {
					live++
				}
			}
			if live <= 1 {
				g.finish()
			}
		}
	default:
		fail(w, 400, "未知操作")
		return
	}
	g.touchedAt = now
	g.broadcast(now)
	writeJSON(w, 200, g.view(now))
}

func (a *app) brawlSocket(w http.ResponseWriter, r *http.Request, u user) {
	_, expiry, err := a.currentUser(r)
	if err != nil {
		fail(w, 401, "请重新登录")
		return
	}
	a.brawls.Lock()
	g := a.brawlRoom(w, r, u.ID)
	if g == nil {
		a.brawls.Unlock()
		return
	}
	count := 0
	for p := range g.peers {
		if p.userID == u.ID {
			count++
		}
	}
	if count >= 4 {
		a.brawls.Unlock()
		fail(w, 429, "打开的大乱斗窗口过多，请关闭旧窗口")
		return
	}
	upgrader := websocket.Upgrader{ReadBufferSize: 512, WriteBufferSize: 4096, CheckOrigin: sameOrigin, HandshakeTimeout: 5 * time.Second}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		a.brawls.Unlock()
		return
	}
	cookie, _ := r.Cookie("linchat_session")
	p := &brawlPeer{peer: &peer{conn: conn, userID: u.ID, roomOnly: true, session: tokenHash(cookie.Value), expires: time.UnixMilli(expiry),
		send: make(chan []byte, 8), done: make(chan struct{})}, id: randomToken(12)}
	g.peers[p] = true
	fighter := g.player(u.ID)
	fighter.Connected = true
	g.touchedAt = time.Now().UnixMilli()
	// The common session registry makes logout/expiry close game sockets as well.
	a.hub.Lock()
	a.hub.peers[p.peer] = true
	a.hub.Unlock()
	hello, _ := json.Marshal(map[string]any{"type": "brawl.hello", "connection_id": p.id})
	p.send <- hello
	g.broadcast(g.touchedAt)
	a.brawls.Unlock()
	go p.writeLoop()
	defer func() {
		p.close()
		a.brawls.Lock()
		delete(g.peers, p)
		if fighter.Controller == p.id {
			fighter.Controller = ""
			fighter.neutral()
		}
		fighter.Connected = false
		for other := range g.peers {
			if other.userID == u.ID {
				fighter.Connected = true
			}
		}
		fighter.disconnected = time.Now().UnixMilli()
		g.touchedAt = fighter.disconnected
		if !fighter.Connected {
			fighter.Ready = false
		}
		g.broadcast(fighter.disconnected)
		a.brawls.Unlock()
		a.hub.Lock()
		delete(a.hub.peers, p.peer)
		a.hub.Unlock()
	}()
	conn.SetReadLimit(512)
	_ = conn.SetReadDeadline(time.Now().Add(65 * time.Second))
	conn.SetPongHandler(func(string) error { return conn.SetReadDeadline(time.Now().Add(65 * time.Second)) })
	window, messages := time.Now(), 0
	for {
		_, raw, readErr := conn.ReadMessage()
		if readErr != nil {
			return
		}
		if time.Since(window) >= time.Second {
			window, messages = time.Now(), 0
		}
		messages++
		if messages > 90 {
			return
		}
		var input brawlInput
		decoder := json.NewDecoder(bytes.NewReader(raw))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&input) != nil {
			return
		}
		a.brawls.Lock()
		if fighter.Left || a.brawls.rooms[g.ID] != g {
			a.brawls.Unlock()
			return
		}
		switch input.Type {
		case "claim":
			fighter.neutral()
			fighter.Controller = p.id
		case "release":
			if fighter.Controller == p.id {
				fighter.neutral()
				fighter.Controller = ""
			}
		case "input":
			if fighter.Controller == p.id && input.Seq > p.lastSeq {
				p.lastSeq = input.Seq
				if g.Phase == "running" && fighter.Lives > 0 && fighter.RespawnAt == 0 {
					fighter.buttons(input, time.Now().UnixMilli())
				}
			}
		}
		a.brawls.Unlock()
	}
}
