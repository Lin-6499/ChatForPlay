package main

// Brawl is a short-lived, server-authoritative arena. Clients send buttons, never
// positions or damage. Rooms deliberately live in memory, not campaign storage.
import (
	"math"
	"sync"
	"time"
)

const (
	brawlWidth      = 960
	brawlHeight     = 400
	brawlFloor      = 340
	brawlStep       = 1.0 / 30
	brawlMaxStamina = 3
	brawlRechargeMS = 4000
	brawlGuardMS    = 450
	brawlCounterHP  = 12
	brawlChipHP     = 4
)

type brawlPlatform struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	W float64 `json:"w"`
}

var brawlPlatforms = []brawlPlatform{{0, brawlFloor, brawlWidth}, {180, 235, 160}, {620, 235, 160}, {420, 165, 120}}

type brawlInput struct {
	Type   string `json:"type"`
	Seq    uint64 `json:"seq"`
	Left   bool   `json:"left"`
	Right  bool   `json:"right"`
	Jump   bool   `json:"jump"`
	Crouch bool   `json:"crouch"`
	Attack bool   `json:"attack"`
	Guard  bool   `json:"guard"`
}

type brawlFighter struct {
	ID             int64   `json:"id"`
	Name           string  `json:"name"`
	Slot           int     `json:"slot"`
	Ready          bool    `json:"ready"`
	Connected      bool    `json:"connected"`
	Left           bool    `json:"left"`
	X              float64 `json:"x"`
	Y              float64 `json:"y"`
	VX             float64 `json:"vx"`
	VY             float64 `json:"vy"`
	Facing         int     `json:"facing"`
	Crouching      bool    `json:"crouching"`
	Grounded       bool    `json:"grounded"`
	HP             int     `json:"hp"`
	Stamina        int     `json:"stamina"`
	StaminaReadyAt int64   `json:"stamina_ready_at"`
	GuardUntil     int64   `json:"guard_until"`
	GuardHitUntil  int64   `json:"guard_hit_until"`
	Lives          int     `json:"lives"`
	KOs            int     `json:"kos"`
	AttackUntil    int64   `json:"attack_until"`
	HitUntil       int64   `json:"hit_until"`
	RespawnAt      int64   `json:"respawn_at"`
	Protected      int64   `json:"protected_until"`
	Controller     string  `json:"controller"`
	input          brawlInput
	inputAt        int64
	jumpQueued     bool
	downQueued     bool
	attackQueued   bool
	guardQueued    bool
	cooldown       int64
	disconnected   int64
}

type brawlRoom struct {
	ID        int64
	Name      string
	OwnerID   int64
	Phase     string
	Round     int
	Seq       uint64
	StartAt   int64
	EndAt     int64
	Winners   []int64
	Players   []*brawlFighter
	peers     map[*brawlPeer]bool
	touchedAt int64
}

type brawlView struct {
	ID         int64           `json:"id"`
	Name       string          `json:"name"`
	OwnerID    int64           `json:"owner_id"`
	Phase      string          `json:"phase"`
	Round      int             `json:"round"`
	Seq        uint64          `json:"seq"`
	ServerTime int64           `json:"server_time"`
	RechargeMS int             `json:"stamina_recharge_ms"`
	StartAt    int64           `json:"start_at"`
	EndAt      int64           `json:"end_at"`
	Winners    []int64         `json:"winners"`
	Players    []brawlFighter  `json:"players"`
	Platforms  []brawlPlatform `json:"platforms"`
}

type brawlService struct {
	sync.Mutex
	rooms  map[int64]*brawlRoom
	nextID int64
}

func (g *brawlRoom) player(id int64) *brawlFighter {
	for _, p := range g.Players {
		if p.ID == id {
			return p
		}
	}
	return nil
}

func (g *brawlRoom) view(now int64) brawlView {
	v := brawlView{ID: g.ID, Name: g.Name, OwnerID: g.OwnerID, Phase: g.Phase,
		Round: g.Round, Seq: g.Seq, ServerTime: now, RechargeMS: brawlRechargeMS, StartAt: g.StartAt, EndAt: g.EndAt,
		Winners: append([]int64{}, g.Winners...), Platforms: brawlPlatforms, Players: []brawlFighter{}}
	for _, p := range g.Players {
		v.Players = append(v.Players, *p)
	}
	return v
}

func (p *brawlFighter) neutral() {
	p.input = brawlInput{}
	p.jumpQueued, p.downQueued, p.attackQueued, p.guardQueued = false, false, false, false
	p.Crouching = false
}

func (p *brawlFighter) buttons(input brawlInput, now int64) {
	// A brief press and release may both arrive between simulation ticks.
	p.jumpQueued = p.jumpQueued || (input.Jump && !p.input.Jump)
	p.downQueued = p.downQueued || (input.Crouch && !p.input.Crouch)
	p.attackQueued = p.attackQueued || (input.Attack && !p.input.Attack)
	p.guardQueued = p.guardQueued || (input.Guard && !p.input.Guard)
	p.input, p.inputAt = input, now
}

func (p *brawlFighter) spawn(now int64) {
	p.X = []float64{240, 720, 380, 580}[p.Slot]
	p.Y, p.VX, p.VY = brawlFloor, 0, 0
	p.Facing = 1
	if p.X > brawlWidth/2 {
		p.Facing = -1
	}
	p.HP, p.RespawnAt, p.Protected, p.Grounded = 100, 0, now+1200, true
	p.resetGuard(brawlMaxStamina)
	p.AttackUntil, p.HitUntil, p.cooldown = 0, 0, 0
	p.neutral()
}

func (g *brawlRoom) start(now int64) {
	g.Round++
	g.Phase, g.StartAt, g.EndAt = "countdown", now+3000, now+123000
	g.Winners = nil
	for _, p := range g.Players {
		p.Lives, p.KOs = 3, 0
		p.spawn(g.StartAt)
	}
}

func (g *brawlRoom) finish() {
	g.Phase = "finished"
	g.Winners = []int64{}
	best := -1
	for _, p := range g.Players {
		p.neutral()
		p.resetGuard(p.Stamina)
		p.VX, p.VY = 0, 0
		if p.Left || p.Lives == 0 {
			continue
		}
		score := p.Lives*10000 + p.HP*10 + p.KOs
		if score > best {
			best, g.Winners = score, []int64{p.ID}
		} else if score == best {
			g.Winners = append(g.Winners, p.ID)
		}
	}
}

func (g *brawlRoom) tick(now int64) {
	g.Seq++
	if g.Seq%30 == 0 && (g.Phase == "lobby" || g.Phase == "finished") {
		g.freeAbsentSeats(now)
	}
	if g.Phase == "countdown" && now >= g.StartAt {
		g.Phase = "running"
	}
	if g.Phase != "running" {
		return
	}
	// Fixed time steps bound movement even if a client floods input packets.
	for _, p := range g.Players {
		if p.Left || p.Lives <= 0 {
			continue
		}
		if !p.Connected && now-p.disconnected > 20000 {
			p.Lives, p.HP = 0, 0
			p.resetGuard(0)
			p.neutral()
			continue
		}
		if p.RespawnAt > 0 {
			if now >= p.RespawnAt {
				p.spawn(now)
			}
			continue
		}
		if now-p.inputAt > 400 {
			p.neutral()
		}
		p.stepGuard(now)
		p.Crouching = p.input.Crouch && p.Grounded && p.Y == brawlFloor
		drop := p.downQueued && p.Grounded && p.Y < brawlFloor && now >= p.HitUntil
		if now >= p.HitUntil {
			direction := 0
			if p.input.Left {
				direction--
			}
			if p.input.Right {
				direction++
			}
			p.VX = float64(direction) * 215
			if p.Crouching {
				p.VX *= .42
			}
			if direction != 0 {
				p.Facing = direction
			}
			if drop {
				p.VY, p.Grounded = 0, false
			} else if p.jumpQueued && p.Grounded {
				p.VY, p.Grounded, p.Crouching = -600, false, false
			}
		}
		p.jumpQueued, p.downQueued = false, false
		p.X = math.Max(20, math.Min(brawlWidth-20, p.X+p.VX*brawlStep))
		oldY := p.Y
		p.VY += 1480 * brawlStep
		p.Y += p.VY * brawlStep
		p.Grounded = false
		for _, platform := range brawlPlatforms {
			// Ignore just the supporting surface for this crossing. Gravity
			// puts the feet below it; lower platforms and the floor stay solid.
			if drop && platform.Y == oldY {
				continue
			}
			if p.VY >= 0 && oldY <= platform.Y && p.Y >= platform.Y && p.X+10 > platform.X && p.X-10 < platform.X+platform.W {
				p.Y, p.VY, p.Grounded = platform.Y, 0, true
			}
		}
	}
	// Collect strikes before resolving damage, so simultaneous hits don't depend
	// on the player list's order. Each attack has one server-owned hit opportunity.
	type strike struct {
		from, to *brawlFighter
		blocked  bool
	}
	hits := []strike{}
	for _, p := range g.Players {
		attack := p.attackQueued || p.input.Attack
		p.attackQueued = false
		if p.Left || p.Lives <= 0 || p.RespawnAt > 0 || now < p.HitUntil || now < p.GuardUntil || now < p.GuardHitUntil || !attack || now < p.cooldown {
			continue
		}
		p.cooldown, p.AttackUntil = now+360, now+170
		p.Protected = 0 // attacking ends spawn protection
		for _, target := range g.Players {
			if p.ID == target.ID || target.Left || target.Lives <= 0 || target.RespawnAt > 0 || now < target.Protected {
				continue
			}
			dx := (target.X - p.X) * float64(p.Facing)
			if dx >= -8 && dx <= 76 && math.Abs(target.Y-p.Y) < 48 {
				hits = append(hits, strike{from: p, to: target})
			}
		}
	}
	// One K press catches one punch. If several arrive on the same tick,
	// pick the nearest attacker (seat breaks ties), independently of list order.
	for _, defender := range g.Players {
		if now >= defender.GuardUntil {
			continue
		}
		best, distance := -1, math.Inf(1)
		for i, hit := range hits {
			if hit.to != defender {
				continue
			}
			d := math.Abs(hit.from.X - defender.X)
			if best < 0 || d < distance || (d == distance && hit.from.Slot < hits[best].from.Slot) {
				best, distance = i, d
			}
		}
		if best >= 0 {
			hits[best].blocked = true
			defender.counter(hits[best].from, now)
		}
	}
	for _, hit := range hits {
		p, target := hit.from, hit.to
		if hit.blocked || target.Lives <= 0 || target.RespawnAt > 0 {
			continue
		}
		damage := 20
		if target.Crouching {
			damage = 10
		}
		target.HitUntil, target.VX, target.VY = now+150, float64(p.Facing)*300, -110
		target.takeDamage(damage, p, now)
	}
	alive := 0
	for _, p := range g.Players {
		if !p.Left && p.Lives > 0 {
			alive++
		}
	}
	if alive <= 1 || now >= g.EndAt {
		g.finish()
	}
}

// When everyone is away the room TTL gives the group time to reconnect. When
// someone is waiting, abandoned lobby seats must not block starts indefinitely.
func (g *brawlRoom) freeAbsentSeats(now int64) {
	var nextHost *brawlFighter
	for _, p := range g.Players {
		if p.Connected && !p.Left {
			nextHost = p
			break
		}
	}
	if nextHost == nil {
		return
	}
	if owner := g.player(g.OwnerID); owner == nil || owner.Left || !owner.Connected && now-owner.disconnected > 60000 {
		g.OwnerID = nextHost.ID
	}
	if g.Phase == "lobby" {
		remaining := g.Players[:0]
		for _, p := range g.Players {
			if p.Connected || now-p.disconnected <= 60000 {
				remaining = append(remaining, p)
			}
		}
		g.Players = remaining
	}
}

func (a *app) initBrawls() {
	a.brawls = &brawlService{rooms: make(map[int64]*brawlRoom)}
	a.gameWG.Add(1)
	go func() {
		defer a.gameWG.Done()
		ticker := time.NewTicker(time.Second / 30)
		defer ticker.Stop()
		for {
			select {
			case <-a.gameCtx.Done():
				a.brawls.Lock()
				for _, room := range a.brawls.rooms {
					for p := range room.peers {
						p.close()
					}
				}
				a.brawls.Unlock()
				return
			case t := <-ticker.C:
				now := t.UnixMilli()
				a.brawls.Lock()
				for id, room := range a.brawls.rooms {
					if len(room.peers) == 0 && now-room.touchedAt > 10*60*1000 {
						delete(a.brawls.rooms, id)
						continue
					}
					playing := room.Phase == "running" || room.Phase == "countdown"
					room.tick(now)
					if len(room.peers) > 0 && (playing && room.Seq%2 == 0 || !playing && room.Seq%30 == 0) {
						room.broadcast(now)
					}
				}
				a.brawls.Unlock()
			}
		}
	}()
}
