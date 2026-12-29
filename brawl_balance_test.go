package main

import (
	"math"
	"math/rand"
	"testing"
)

// Repeatable design probes, not an estimate of human win rates. Drive the same
// buttons and 30 Hz room simulation as a live match; never edit a fighter
// after the opening scenario is set. Measure from contact to the first tick on
// which movement is possible, excluding death, respawn and voluntary guarding.
func TestBrawlBalanceScenarios(t *testing.T) {
	const rounds = 12
	for _, seats := range []int{2, 4} {
		timeouts, worst, leadWins := 0, int64(0), 0
		for seed := 0; seed < rounds; seed++ {
			g, timeout, longest := brawlBalanceRound(seats, seed)
			if g.Phase != "finished" || longest == 0 {
				t.Fatal("scenario failed to exercise combat and reach a result", seats, seed)
			}
			if timeout {
				timeouts++
			}
			for _, winner := range g.Winners {
				if winner == g.Players[seed%seats].ID {
					leadWins++
				}
			}
			worst = max(worst, longest)
		}
		t.Logf("%d seats: timeouts %d/%d (%.0f%%), longest continuous hit lock %d ms", seats, timeouts, rounds, 100*float64(timeouts)/rounds, worst)
		if seats == 2 {
			t.Logf("retreating initial leader won or tied %d/%d", leadWins, rounds)
		}
	}
}

func brawlBalanceRoom(seats int, start int64) *brawlRoom {
	g := testBrawlRoom(start)
	for i := len(g.Players); i < seats; i++ {
		p := &brawlFighter{ID: int64(i + 1), Slot: i, Connected: true, Lives: 3}
		p.spawn(start - 2000)
		g.Players = append(g.Players, p)
	}
	return g
}

func brawlBalanceRound(seats, seed int) (*brawlRoom, bool, int64) {
	const start int64 = 10000
	g := brawlBalanceRoom(seats, start)
	rng := rand.New(rand.NewSource(int64(23 + seed)))
	leader := seed % seats
	if seats == 2 {
		g.Players[1-leader].HP = 80 // leader has already won a one-punch exchange
	}
	var held [4]brawlInput
	var nextThink [4]int
	var since [4]int64
	var worst int64
	escape := -1
	if g.Players[leader].X > brawlWidth/2 {
		escape = 1
	}
	for frame := 0; frame <= int(g.EndAt-start)*brawlHz/1000; frame++ {
		now := start + int64(frame)*1000/brawlHz
		for i, p := range g.Players {
			if since[i] != 0 && (now >= p.HitUntil || p.Lives == 0 || p.RespawnAt > 0) {
				worst = max(worst, now-since[i])
				since[i] = 0
			}
			if p.Lives == 0 || p.RespawnAt > 0 {
				continue
			}
			if frame >= nextThink[i] {
				var target *brawlFighter
				for _, other := range g.Players {
					if other == p || other.Lives == 0 || other.RespawnAt > 0 {
						continue
					}
					if seats == 4 && i != leader && other.Slot == leader {
						target = other // three pursuers focus one seat while it is alive
						break
					}
					if target == nil || math.Abs(other.X-p.X) < math.Abs(target.X-p.X) {
						target = other
					}
				}
				key := brawlInput{}
				if target != nil {
					dx, dy := target.X-p.X, target.Y-p.Y
					dist := math.Abs(dx)
					pursue := 1
					if dx < 0 {
						pursue = -1
					}
					if seats == 2 && i == leader {
						if escape < 0 && p.X < 50 || escape > 0 && p.X > brawlWidth-50 {
							escape = -escape
						}
						key.Left, key.Right = escape < 0, escape > 0
						key.Jump = p.Grounded && dist < 105 && pursue == escape
						key.Crouch = p.Y < brawlFloor && dy > 20 && dist < 100
						key.Guard = dist < 65 && rng.Intn(3) == 0
						key.Wave = p.Facing == pursue && dist < 240 && rng.Intn(4) == 0
					} else {
						key.Left, key.Right = dx < -26, dx > 26
						key.Attack = dist <= 76 && math.Abs(dy) < 48
						key.Jump = dy < -45 && p.Grounded
						key.Crouch = dy > 45 && p.Grounded
						key.Wave = dist > 76 && p.Facing == pursue && math.Abs(dy) < 44 && rng.Intn(4) == 0
						key.Guard = dist < 74 && rng.Intn(7) == 0
					}
				}
				held[i], nextThink[i] = key, frame+2+rng.Intn(4)
			}
			p.buttons(held[i], now)
		}
		g.tick(now)
		for i, p := range g.Players {
			if since[i] == 0 && now < p.HitUntil && p.Lives > 0 && p.RespawnAt == 0 {
				since[i] = now
			}
			if since[i] != 0 && (g.Phase == "finished" || p.RespawnAt > 0 || p.Lives == 0) {
				worst = max(worst, now-since[i])
				since[i] = 0
			}
		}
		if g.Phase == "finished" {
			return g, now >= g.EndAt, worst
		}
	}
	return g, true, worst
}

// A legal worst-case opening: three opponents punch in succession at a wall.
// Record the first opportunity to escape with a real jump (the target keeps
// tapping it). Attackers can also hit one another; nobody is teleported.
func TestBrawlCornerEscape(t *testing.T) {
	const start int64 = 10000
	g := brawlBalanceRoom(4, start)
	victim := g.Players[3]
	for i, x := range []float64{920, 900, 878, 940} {
		g.Players[i].X, g.Players[i].Facing = x, 1
	}
	for frame := 0; frame <= 30; frame++ {
		now := start + int64(frame)*1000/30
		for i, attackFrame := range []int{0, 3, 7} {
			g.Players[i].buttons(brawlInput{Attack: frame == attackFrame}, now)
		}
		if frame > 0 {
			victim.buttons(brawlInput{}, now)
			victim.buttons(brawlInput{Jump: true}, now)
		}
		g.tick(now)
		if !victim.Grounded {
			t.Logf("four-seat corner: first jump at %d ms, %d HP remaining", now-start, victim.HP)
			if now-start > 200 || victim.HP != 60 {
				t.Fatal("should have a chance to act before the third punch, with both earlier hits fully paid")
			}
			return
		}
	}
	t.Fatal("no opportunity to jump after the opening volley")
}
