package main

import "testing"

func TestBrawlLastSkillInRecovery(t *testing.T) {
	const start int64 = 10000
	for _, tc := range []struct {
		name        string
		first, last brawlInput
		guard       bool
	}{
		{"K then L", brawlInput{Guard: true}, brawlInput{Wave: true}, false},
		{"L then K", brawlInput{Wave: true}, brawlInput{Guard: true}, true},
		{"same packet", brawlInput{}, brawlInput{Guard: true, Wave: true}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := testBrawlRoom(start)
			p := g.Players[0]
			p.HitUntil = start + 125
			p.buttons(tc.first, start+36)
			p.buttons(tc.last, start+43)
			p.buttons(brawlInput{}, start+44)
			for _, ms := range []int64{66, 100} {
				g.tick(start + ms)
				if p.Stamina != 3 || len(g.Waves) != 0 || p.GuardUntil != 0 {
					t.Fatal("acted before recovery")
				}
			}
			g.tick(start + 133)
			if p.Stamina != 2 || (p.GuardUntil > start+133) != tc.guard || (len(g.Waves) == 1) == tc.guard {
				t.Fatal("only the last edge should execute on the first free tick", p, g.Waves)
			}
			for i := int64(5); i < 30; i++ {
				g.tick(start + i*1000/30)
			}
			if p.Stamina != 2 {
				t.Fatal("one edge spent twice")
			}
		})
	}
}

func TestBrawlSkillDeadlineAndCancellation(t *testing.T) {
	const start int64 = 10000
	for _, tc := range []struct {
		name      string
		press     int64
		cancel    bool
		wantWaves int
	}{
		{"too early by one ms", 149, false, 1},
		{"exactly 100 ms before cooldown", 150, false, 2},
		{"release control clears buffer", 151, true, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := testBrawlRoom(start)
			p := g.Players[0]
			// Use an actual cast for the 450 ms wave recovery.
			p.buttons(brawlInput{Wave: true}, start-200)
			g.tick(start - 200)
			p.buttons(brawlInput{}, start)
			p.buttons(brawlInput{Wave: true}, start+tc.press)
			g.tick(start + 167)
			if tc.cancel {
				p.neutral()
			}
			g.tick(start + 233)
			g.tick(start + 267) // cooldown ended between two ticks at +250
			if int(g.nextWaveID) != tc.wantWaves {
				t.Fatalf("got %d casts, want %d", g.nextWaveID, tc.wantWaves)
			}
		})
	}
	g := testBrawlRoom(start)
	p := g.Players[0]
	p.HitUntil = start + 70
	p.buttons(brawlInput{Guard: true}, start)
	g.tick(start + 33)
	p.HitUntil = start + 160 // another hit invalidates the original request
	g.tick(start + 66)
	g.tick(start + 166)
	if p.Stamina != 3 || p.GuardUntil != 0 {
		t.Fatal("old buffer survived a new lock")
	}
}

func TestBrawlEmptyEdgeDoesNotBorrowRecharge(t *testing.T) {
	const start int64 = 10000
	for _, key := range []brawlInput{{Guard: true}, {Wave: true}} {
		g := testBrawlRoom(start)
		p := g.Players[0]
		p.Stamina, p.StaminaReadyAt = 0, start+100
		p.buttons(key, start+99)
		p.buttons(brawlInput{}, start+99)
		g.tick(start + 101)
		if p.EmptyUntil <= start+101 || p.Stamina != 1 || p.GuardUntil != 0 || len(g.Waves) != 0 {
			t.Fatal("empty tap crossing recharge must acknowledge rejection without spending", p)
		}
		p.buttons(key, start+125)
		g.tick(start + 133)
		if p.Stamina != 0 || p.EmptyUntil != 0 || (len(g.Waves) == 0 && p.GuardUntil == 0) {
			t.Fatal("fresh post-recharge press did not execute")
		}
	}
}

func TestBrawlHighAndLowContact(t *testing.T) {
	const start int64 = 10000
	for _, dir := range []int{-1, 1} {
		for _, tc := range []struct {
			name                     string
			low, crouch, guard, jump bool
			hp                       int
		}{
			{"duck high", false, true, false, false, 100}, {"low catches crouch", true, true, false, false, 82},
			{"jump low", true, false, false, true, 100}, {"shield low from behind", true, true, true, false, 96},
			{"standing hit", false, false, false, false, 82},
		} {
			t.Run(tc.name, func(t *testing.T) {
				g := testBrawlRoom(start)
				a, d := g.Players[0], g.Players[1]
				a.X, a.Facing, d.X, d.Facing = 480, dir, 480+float64(dir)*110, dir
				a.buttons(brawlInput{Wave: true, Crouch: tc.low}, start)
				d.buttons(brawlInput{Crouch: tc.crouch, Guard: tc.guard, Jump: tc.jump}, start)
				g.tick(start)
				pose, y := "high_wave", float64(brawlFloor-43)
				if tc.low {
					pose, y = "low_wave", brawlFloor-20
				}
				if a.AttackPose != pose || a.AttackFacing != dir || len(g.Waves) != 1 || g.Waves[0].Y != y {
					t.Fatal("launch pose and height disagree")
				}
				a.Facing = -dir // a turn in flight must not reverse either the impact or the committed pose
				for i := int64(1); i <= 7; i++ {
					g.tick(start + i*33)
				}
				if a.HP != 100 || d.HP != tc.hp {
					t.Fatal("wrong high/low outcome", d.HP)
				}
				if tc.hp == 100 {
					if len(g.Impacts) != 0 {
						t.Fatal("a miss produced a contact mark")
					}
					return
				}
				view := g.view(start + 233)
				if len(view.Impacts) != 1 {
					t.Fatal("expected one authoritative contact", view.Impacts)
				}
				h := view.Impacts[0]
				if h.Dir != dir || h.Kind != "wave" || h.Blocked != tc.guard || h.Source != a.ID || h.Target != d.ID || h.Y != y {
					t.Fatal("wrong impact metadata", h)
				}
				g.tick(h.Until)
				if len(g.Impacts) != 0 || len(view.Impacts) != 1 {
					t.Fatal("contact was replayed or published snapshot mutated")
				}
			})
		}
	}
}

func TestBrawlContactsBetweenBroadcasts(t *testing.T) {
	const now int64 = 10000
	g := testBrawlRoom(now)
	a, d := g.Players[0], g.Players[1]
	b := &brawlFighter{ID: 3, Slot: 2, Connected: true, Lives: 3}
	b.spawn(now - 2000)
	g.Players = append(g.Players, b)
	a.X, d.X, b.X, b.Facing, d.Facing = 455, 480, 544, -1, 1
	a.buttons(brawlInput{Wave: true}, now)
	b.buttons(brawlInput{Attack: true}, now)
	d.buttons(brawlInput{Guard: true}, now)
	g.tick(now)
	g.tick(now + 33) // the only packet a 15 Hz observer gets
	v := g.view(now + 33)
	if len(v.Waves) != 0 || len(v.Impacts) != 2 || d.HP != 92 || a.HP != 100 || b.HP != 88 {
		t.Fatal("both contacts must survive even though the projectile never appeared in a snapshot", v)
	}
	for _, h := range v.Impacts {
		if !h.Blocked || h.Target != d.ID || h.At != now || (h.Kind == "wave" && h.Dir != 1) || (h.Kind == "punch" && h.Dir != -1) {
			t.Fatal("both sides must light independently", h)
		}
	}
	g.start(now + 100)
	if len(g.Impacts) != 0 {
		t.Fatal("new round replayed last round's feedback")
	}
}
